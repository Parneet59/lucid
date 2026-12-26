import { handleDictateEvent, handleDictatePort, openVoiceSetup, voiceReady } from './dictate';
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
import { ensureMigrated, getSecret } from '../shared/secrets';
import { cacheKey, cachedAnswer, forgetAnswers, rememberAnswer, warmUp } from './speed';
import { loadExplainChoice, providerInfo } from '../shared/explain';

// Keys never go to content scripts: session storage stays for Lucid's own pages and
// this worker only (Chrome's default, set here so it can't drift), and keys saved by
// earlier versions in storage.local move to the extension-only store.
void chrome.storage.session.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});
void ensureMigrated().catch((err) => console.warn('[Lucid] key migration failed', err));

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
chrome.permissions.onAdded.addListener(() => void syncAutoOpenScripts());
onSettingsChanged(() => void syncAutoOpenScripts());

// ---------- Explain selection ----------

interface SettingsToken { token: string; tab: number; exp: number }
const TOKEN_TTL = 60_000;

const fromExtensionPage = (sender: chrome.runtime.MessageSender) => !!sender.url?.startsWith(chrome.runtime.getURL(''));

// A different AI or new instructions: earlier answers no longer apply.
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && (c.explain || c.aiInstructions || c.aiLanguage)) void forgetAnswers(); });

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
    synth(msg.voice, msg.text).then((a) => sendResponse({ ok: true, ...a }), (err) => sendResponse({ ok: false, error: err.detail ? `${err.message} (${err.detail})` : err.message, needsKey: !!err.needsKey }));
    return true;
  }
  // The selection toolbar is showing: get ready for a likely question.
  if (msg?.type === 'lucid:warm' && sender.tab) {
    void warmUp().catch(() => {});
    return;
  }
  // Pages may know which voice keys are set, never the keys themselves.
  if (msg?.type === 'lucid:ttsKeysSet') {
    Promise.all([getSecret('tts:openai'), getSecret('tts:elevenlabs')]).then(
      ([o, e]) => sendResponse({ set: { openai: !!o, elevenlabs: !!e } }),
      () => sendResponse({ set: { openai: false, elevenlabs: false } }),
    );
    return true;
  }
  // Voice names only (the key stays here); the reader's voice list asks for them too.
  if (msg?.type === 'lucid:ttsVoices' && (fromExtensionPage(sender) || sender.tab)) {
    elevenLabsVoices().then((voices) => sendResponse({ ok: true, voices }), (err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  // Settings: what the built-in AI can do where answers actually run (here).
  // Popup: is an AI ready to answer now? (A chosen built-in AI still has to be downloaded.)
  if (msg?.type === 'lucid:aiReady' && fromExtensionPage(sender)) {
    (async () => {
      const state = await builtInState();
      const cfg = await activeConfig(state);
      return !!cfg && (cfg.provider !== 'chrome' || state === 'available');
    })().then((ready) => sendResponse({ ready }), () => sendResponse({ ready: false }));
    return true;
  }
  if (msg?.type === 'lucid:builtInState' && fromExtensionPage(sender)) {
    builtInState().then((state) => sendResponse({ state }), () => sendResponse({ state: 'error' }));
    return true;
  }
  // Settings opened from the dock: the content script gets a one-time token for
  // the framed settings page, so a website can't frame it on its own.
  // Each token works once, within a minute, and only in the tab it was made for.
  if (msg?.type === 'lucid:settingsToken' && sender.tab?.id !== undefined) {
    const token = crypto.randomUUID();
    const tab = sender.tab.id;
    chrome.storage.session.get('settingsTokens').then(({ settingsTokens }) => {
      const now = Date.now();
      const list = ((settingsTokens as SettingsToken[] | undefined) ?? []).filter((t) => typeof t === 'object' && t.exp > now);
      return chrome.storage.session.set({ settingsTokens: [...list, { token, tab, exp: now + TOKEN_TTL }].slice(-10) });
    }).then(() => sendResponse({ token }), () => sendResponse({}));
    return true;
  }
  if (msg?.type === 'lucid:checkSettingsToken' && fromExtensionPage(sender)) {
    chrome.storage.session.get('settingsTokens').then(async ({ settingsTokens }) => {
      const now = Date.now();
      const list = ((settingsTokens as SettingsToken[] | undefined) ?? []).filter((t) => typeof t === 'object' && t.exp > now);
      const hit = list.find((t) => t.token === msg.token && t.tab === sender.tab?.id);
      await chrome.storage.session.set({ settingsTokens: list.filter((t) => t !== hit) }); // used up
      sendResponse({ ok: !!hit });
    }, () => sendResponse({ ok: false }));
    return true;
  }
  // The page started the built-in model itself (Chrome wanted the click there).
  if (msg?.type === 'lucid:dictateEvent' && fromExtensionPage(sender)) handleDictateEvent(msg);
  if (msg?.type === 'lucid:voiceReady' && fromExtensionPage(sender)) voiceReady();
  if (msg?.type === 'lucid:voiceSetup' && fromExtensionPage(sender)) void openVoiceSetup();
  if (msg?.type === 'lucid:openOptions') {
    // A pane (voice, ai) opens Settings there.
    if (typeof msg.pane === 'string' && /^[a-z]+$/.test(msg.pane)) void chrome.tabs.create({ url: chrome.runtime.getURL(`options.html?pane=${msg.pane}`) });
    else chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
  }
  // Only the options page (an extension page, no tab URL from a site) may test keys.
  // An empty key field means "the key already saved" (Settings never holds it).
  if (msg?.type === 'lucid:testKey' && fromExtensionPage(sender)) {
    const provider = getProvider(msg.cfg.provider);
    (async () => {
      const cfg = { ...msg.cfg };
      const saved = await loadExplainChoice();
      if (!cfg.apiKey && providerInfo(cfg.provider).key !== 'none' && saved?.provider === cfg.provider) cfg.apiKey = await getSecret('ai');
      await provider.test(cfg);
    })().then(
      () => sendResponse({ ok: true }),
      (err) => { const d = provider.describeError(err); sendResponse({ ok: false, error: d.detail ? `${d.error} (${d.detail})` : d.error, needsKey: !!d.needsKey }); },
    );
    return true;
  }
});

// One port per explanation; the content script disconnects to cancel.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'lucid-tts') { handleTtsPort(port); return; }
  if (port.name === 'lucid-dictate') { handleDictatePort(port); return; }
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
    // Offline: say so at once rather than wait for the request to fail (built-in and local AI still work).
    const local = cfg.provider === 'chrome' || /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(cfg.baseUrl ?? '');
    if (!navigator.onLine && !local) { send({ type: 'error', error: "You're offline. Connect to the internet and try again." }); return; }
    // The same question about the same text, asked again: answer at once.
    const key = cacheKey(cfg, req);
    const hit = req.fresh ? null : await cachedAnswer(key).catch(() => null);
    if (hit !== null) { send({ type: 'text', text: hit }); send({ type: 'done' }); return; }
    let full = '';
    try {
      await provider.explain(cfg, req, (text) => { full += text; send({ type: 'text', text }); }, abort.signal);
      void rememberAnswer(key, full).catch(() => {});
      send({ type: 'done' });
    } catch (err) {
      if (abort.signal.aborted) return;
      // Friendly words only: the service's own error text stays out of the page.
      const { error, needsKey } = provider.describeError(err);
      send({ type: 'error', error, needsKey });
    }
  });
});
