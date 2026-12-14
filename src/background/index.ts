import { loadAiLanguage, loadInstructions } from '../shared/aiprefs';
import { sendToTab } from '../shared/inject';
import { syncAutoOpenScripts } from '../shared/autoopen';
import { onSettingsChanged } from '../shared/settings';
import { loadTranslateTo, type ExplainEvent, type ExplainRequest } from '../shared/explain';
import { getProvider } from './providers';
import { activeConfig, builtInState, handleSetupPort } from './aisetup';
import { elevenLabsVoices, handleOffscreenEvent, handleTtsPort, synth } from './tts';
import { markActive, watchActiveTabs } from './activeicon';

watchActiveTabs();

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (tab?.id === undefined) return;
  const req = command === 'toggle-ruler' ? { type: 'lucid:ruler' as const } : command === 'toggle-reader' ? { type: 'lucid:toggle' as const } : null;
  if (!req) return;
  const res = await sendToTab(tab.id, req);
  if (!res.ok) console.warn('[Lucid]', res.error);
});

// Keep auto-open registrations in line with site rules and granted permissions.
chrome.runtime.onInstalled.addListener(() => void syncAutoOpenScripts());
chrome.runtime.onStartup.addListener(() => void syncAutoOpenScripts());
chrome.permissions.onRemoved.addListener(() => void syncAutoOpenScripts());
onSettingsChanged(() => void syncAutoOpenScripts());

// ---------- Explain selection ----------

const fromExtensionPage = (sender: chrome.runtime.MessageSender) => !!sender.url?.startsWith(chrome.runtime.getURL(''));

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Lucid started on this tab: the green dot on the icon.
  if (msg?.type === 'lucid:active' && sender.tab?.id !== undefined) {
    void markActive(sender.tab.id, true);
    return;
  }
  if (msg?.type === 'lucid:ttsEvent' && fromExtensionPage(sender)) {
    handleOffscreenEvent(msg);
    return;
  }
  // Options page: preview a premium voice, list ElevenLabs voices.
  if (msg?.type === 'lucid:ttsSynth' && fromExtensionPage(sender)) {
    synth(msg.voice, msg.text).then((a) => sendResponse({ ok: true, ...a }), (err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (msg?.type === 'lucid:ttsVoices' && fromExtensionPage(sender)) {
    elevenLabsVoices().then((voices) => sendResponse({ ok: true, voices }), (err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  // Settings: what the built-in AI can do where answers actually run (here).
  if (msg?.type === 'lucid:builtInState' && fromExtensionPage(sender)) {
    builtInState().then((state) => sendResponse({ state }), () => sendResponse({ state: 'error' }));
    return true;
  }
  // Settings opened from the dock: the content script gets a one-time token for
  // the framed settings page, so a website can't frame it on its own.
  if (msg?.type === 'lucid:settingsToken' && sender.tab) {
    const token = crypto.randomUUID();
    chrome.storage.session.get('settingsTokens').then(({ settingsTokens }) => {
      const list = [...((settingsTokens as string[] | undefined) ?? []), token].slice(-10);
      return chrome.storage.session.set({ settingsTokens: list });
    }).then(() => sendResponse({ token }), () => sendResponse({}));
    return true;
  }
  if (msg?.type === 'lucid:checkSettingsToken' && fromExtensionPage(sender)) {
    chrome.storage.session.get('settingsTokens').then(({ settingsTokens }) => {
      sendResponse({ ok: ((settingsTokens as string[] | undefined) ?? []).includes(msg.token) });
    });
    return true;
  }
  // The page started the built-in model itself (Chrome wanted the click there).
  if (msg?.type === 'lucid:openOptions') {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
  }
  // Only the options page (an extension page, no tab URL from a site) may test keys.
  if (msg?.type === 'lucid:testKey' && sender.url?.startsWith(chrome.runtime.getURL(''))) {
    const provider = getProvider(msg.cfg.provider);
    provider.test(msg.cfg).then(
      () => sendResponse({ ok: true }),
      (err) => sendResponse({ ok: false, ...provider.describeError(err) }),
    );
    return true;
  }
});

// One port per explanation; the content script disconnects to cancel.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'lucid-tts') { handleTtsPort(port); return; }
  if (port.name === 'lucid-ai-setup') { handleSetupPort(port); return; }
  if (port.name !== 'lucid-explain') return;
  const abort = new AbortController();
  let closed = false;
  port.onDisconnect.addListener(() => { closed = true; abort.abort(); });
  const send = (e: ExplainEvent) => { if (!closed) port.postMessage(e); };

  port.onMessage.addListener(async (req: ExplainRequest) => {
    const cfg = await activeConfig();
    if (!cfg) {
      send({ type: 'error', error: 'Choose an AI in Lucid Settings to use Explain, Simplify, Ask, Translate and Summary.', needsKey: true });
      return;
    }
    // Settings → AI instructions and answer language. Never taken from the page.
    const [instr, aiLang] = await Promise.all([loadInstructions(), loadAiLanguage()]);
    req.prefs = { instruction: instr[req.action], language: aiLang || undefined };
    if (req.action === 'translate') req.language = typeof req.language === 'string' && req.language.trim() ? req.language.trim().slice(0, 60) : await loadTranslateTo();
    const provider = getProvider(cfg.provider);
    try {
      await provider.explain(cfg, req, (text) => send({ type: 'text', text }), abort.signal);
      send({ type: 'done' });
    } catch (err) {
      if (abort.signal.aborted) return;
      send({ type: 'error', ...provider.describeError(err) });
    }
  });
});
