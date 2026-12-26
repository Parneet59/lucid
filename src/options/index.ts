import { initVoiceInput } from './voiceinput';
import { reveal } from './reveal';
import { initVoices } from './voices';
import { initReading } from './reading';
import { initGuide } from './guide';
import { initInstructions } from './instructions';
import { initSites } from './sites';
import { initPrivacy, initForgetKeys } from './privacy';
import { initAiTools } from './aitools';
import { initShortcuts } from './shortcuts';
import { enhanceSelect } from './listbox';
import { LANGUAGES, PROVIDERS, baseUrlOf, insecureUrl, builtInAiName, loadExplainConfig, loadTranslateTo, originPattern, saveTranslateTo, providerInfo, saveExplainConfig, type ExplainConfig, type ProviderId } from '../shared/explain';
import { maskKey } from '../shared/secrets';
import { requestOrigins } from './permissions';
import { setStatus, setStatusParts, setStatusUndo } from './status';
import { ph } from '../shared/hugeicons';
import type { Tone } from '../shared/tone';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const providerSel = $<HTMLSelectElement>('provider');
enhanceSelect(providerSel);
enhanceSelect($<HTMLSelectElement>('voice-provider'));
const keyInput = $<HTMLInputElement>('key');
const modelSel = $<HTMLSelectElement>('model');
const modelName = $<HTMLInputElement>('model-name');
const baseInput = $<HTMLInputElement>('base-url');
const keyLink = $<HTMLAnchorElement>('key-link');
const statusEl = $<HTMLDivElement>('status');
const OTHER = '__other';

function status(text: string, ok: boolean | Tone = true): void {
  setStatus(statusEl, text, ok);
}

// Shows the fields this provider needs: a key (or not), a base URL (custom),
// and a model list with "Other model…" for any name the provider offers.
function fillProvider(provider: ProviderId, cfg?: ExplainConfig | null): void {
  const info = providerInfo(provider);
  $('provider-note').textContent = info.note;
  reveal($('base-row'), provider === 'custom');
  reveal($('key-row'), info.key !== 'none');
  $('key-get').hidden = !info.keyUrl;
  keyInput.placeholder = info.keyHint;
  // A saved key is never put back in the field: only its last four characters show.
  if (cfg?.provider === provider && cfg.apiKey) keyInput.placeholder = `Saved key ${maskKey(cfg.apiKey)}`;
  keyLink.href = info.keyUrl;
  keyLink.textContent = info.keyUrl.replace(/^https?:\/\//, '');
  const listed = info.models.map((m) => new Option(m.label, m.id));
  if (info.models.length && provider !== 'chrome') listed.push(new Option('Other model…', OTHER));
  modelSel.replaceChildren(...listed);
  modelSel.hidden = !info.models.length || provider === 'chrome';
  $('model-label').hidden = modelSel.hidden && provider !== 'custom';
  const want = cfg?.provider === provider ? cfg.model : undefined;
  if (want && !info.models.some((m) => m.id === want) && info.models.length) { modelSel.value = OTHER; modelName.value = want; }
  else { modelSel.value = want ?? info.defaultModel; modelName.value = provider === 'custom' ? want ?? '' : ''; }
  modelName.hidden = !(provider === 'custom' || modelSel.value === OTHER);
  baseInput.value = cfg?.provider === provider ? cfg.baseUrl ?? '' : baseInput.value;
  $('test').textContent = info.key === 'none' ? 'Check it works' : 'Test connection';
  // The built-in AI's one-time download starts here, when the reader asks for it.
  if (provider === 'chrome') void builtInState().then((st) => {
    if (providerSel.value !== 'chrome') return;
    if (st === 'downloadable') $('test').textContent = 'Download (one time)';
    else if (st === 'downloading') $('test').textContent = 'Downloading…';
  });
}

function current(): ExplainConfig {
  const provider = providerSel.value as ProviderId;
  const model = provider === 'chrome' ? providerInfo('chrome').defaultModel
    : modelSel.hidden || modelSel.value === OTHER ? modelName.value.trim() : modelSel.value;
  const cfg: ExplainConfig = { provider, apiKey: providerInfo(provider).key === 'none' ? '' : keyInput.value.trim(), model };
  if (provider === 'custom') cfg.baseUrl = baseInput.value.trim();
  return cfg;
}

// The form's choice, with the saved key when the field was left empty for the same provider.
async function currentWithKey(): Promise<ExplainConfig> {
  const cfg = current();
  if (!cfg.apiKey && providerInfo(cfg.provider).key !== 'none') {
    const saved = await loadExplainConfig();
    if (saved?.provider === cfg.provider) cfg.apiKey = saved.apiKey;
  }
  return cfg;
}

// What's missing before this can be saved or tested, if anything.
// With the field it's about.
function missing(cfg: ExplainConfig): [text: string, field: string] | null {
  const info = providerInfo(cfg.provider);
  if (cfg.provider === 'custom' && insecureUrl(cfg.baseUrl ?? '')) return ['Use an https:// address. Plain http:// only works for a model on this computer (localhost or 127.0.0.1).', 'base-url'];
  if (cfg.provider === 'custom' && !originPattern(cfg.baseUrl ?? '')) return ['Enter the service\'s server address first (starting with https://).', 'base-url'];
  if (info.key === 'required' && !cfg.apiKey) return ['Enter an API key first.', 'key'];
  if (!cfg.model) return ['Enter the model name first.', modelName.hidden ? 'model' : 'model-name'];
  return null;
}

// Says what's missing, marks that field and puts the cursor in it. Typing there clears the mark.
function flag([text, field]: [string, string]): void {
  status(text, false);
  const el = document.getElementById(field);
  if (!el) return;
  el.setAttribute('aria-invalid', 'true');
  const by = (el.getAttribute('aria-describedby') ?? '').split(' ').filter((x) => x && x !== 'status');
  el.setAttribute('aria-describedby', [...by, 'status'].join(' '));
  el.addEventListener('input', () => el.removeAttribute('aria-invalid'), { once: true });
  el.addEventListener('change', () => el.removeAttribute('aria-invalid'), { once: true });
  el.focus();
}

// Cloud providers need Chrome's OK to reach their address (asked once).
async function allow(cfg: ExplainConfig): Promise<boolean> {
  if (cfg.provider === 'anthropic' || cfg.provider === 'chrome') return true;
  const origin = originPattern(baseUrlOf(cfg));
  if (!origin) return false;
  const ok = await requestOrigins([origin]);
  if (ok === true) return true;
  if (ok === 'unsupported') void chrome.tabs.create({ url: chrome.runtime.getURL('options.html?pane=ai') });
  status(ok === 'unsupported'
    ? 'Chrome asks for this permission only in a full tab, so Lucid opened Settings there. Save the key there.'
    : 'Lucid needs permission to reach this service to use it.', false);
  return false;
}

type Lm = { availability(): Promise<string>; create(o?: { monitor?: (m: EventTarget) => void }): Promise<{ destroy(): void }> };
const lm = () => (globalThis as unknown as { LanguageModel?: Lm }).LanguageModel;
// The built-in AI's state where answers actually run (Lucid's background), so this
// page always agrees with the AI cards. 'missing': this browser has no built-in AI.
const builtInState = async (): Promise<string> => {
  try { return (await chrome.runtime.sendMessage({ type: 'lucid:builtInState' }))?.state ?? 'error'; } catch { return 'error'; }
};
const builtInUsable = (st: string) => st === 'available' || st === 'downloadable' || st === 'downloading';

// The built-in AI's one-time download. It runs here, in the page, because Chrome
// only starts it after a click. Also used to follow a download already under way.
let downloading = false;
async function downloadBuiltIn(): Promise<void> {
  const api = lm();
  if (downloading) return;
  // Settings inside a webpage's window may not be allowed to start it: finish in a tab.
  if (!api) {
    status('Opening Settings in a tab to start the download…', 'info');
    void chrome.tabs.create({ url: chrome.runtime.getURL('options.html?pane=ai') });
    return;
  }
  downloading = true;
  $<HTMLButtonElement>('test').disabled = true;
  $('test').textContent = 'Downloading…';
  // The line at the top follows the download too.
  setStatusParts($('ai-current'), 'info', 'progress', [Object.assign(document.createElement('b'), { textContent: builtInAiName() }), ' is getting ready (one-time download in progress).']);
  status('Downloading… This can take a few minutes. You can leave this page; the download carries on.', 'info');
  try {
    const s = await api.create({ monitor: (m) => m.addEventListener('downloadprogress', (e) => {
      status(`Downloading… ${Math.round(((e as unknown as { loaded: number }).loaded ?? 0) * 100)}%. You can leave this page; the download carries on.`, 'info');
    }) });
    s.destroy();
    await saveExplainConfig({ provider: 'chrome', apiKey: '', model: 'gemini-nano' });
    status(`${builtInAiName()} is ready. Explain will use it.`);
  } catch {
    status("The download didn't start. Check your connection and free disk space, then try again.", false);
  } finally {
    downloading = false;
    $<HTMLButtonElement>('test').disabled = false;
    fillProvider(providerSel.value as ProviderId, await loadExplainConfig());
    void showCurrent();
  }
}

// "Using Chrome built-in AI · Free, on this device": which AI answers right now.
async function showCurrent(): Promise<void> {
  const el = $('ai-current');
  const cfg = await loadExplainConfig();
  const state = await builtInState();
  const b = (t: string) => Object.assign(document.createElement('b'), { textContent: t });
  if (cfg && cfg.provider !== 'chrome') {
    const info = providerInfo(cfg.provider);
    const name = info.label.replace(/ · .*$/, '');
    const model = info.models.find((m) => m.id === cfg.model)?.label.replace(/ \(.*\)$/, '') ?? cfg.model;
    setStatusParts(el, 'ok', 'check', ['Using ', b(name), ` · model: ${model}`]);
  } else if (state === 'available') setStatusParts(el, 'ok', 'check', ['Using ', b(builtInAiName()), ' · Free, runs on this computer']);
  else if (state === 'downloading') setStatusParts(el, 'info', 'progress', [b(builtInAiName()), ' is getting ready (one-time download in progress).']);
  else if (state === 'downloadable') setStatusParts(el, 'warn', 'download', [b(builtInAiName()), ' needs a one-time download. Click ', b('Download (one time)'), ' below.']);
  else if (cfg?.provider === 'chrome') setStatusParts(el, 'err', 'cross', [b(builtInAiName()), " isn't available in this browser. Choose another AI below."]);
  else setStatusParts(el, 'warn', 'alert', ['No AI set up yet. Choose one below to use Explain.']);
}

async function init(): Promise<void> {
  // Every AI in one list. The built-in one is always listed; when this browser
  // can't run it, it says so and can't be picked.
  const state = await builtInState();
  const usable = builtInUsable(state);
  const cfg = await loadExplainConfig();
  providerSel.replaceChildren(...PROVIDERS.map((p) => {
    if (p.id !== 'chrome' || usable) { const o = new Option(p.label, p.id); if (p.tag) o.dataset.tag = p.tag; return o; }
    const o = new Option(builtInAiName(), p.id);
    o.dataset.tag = 'Not available';
    o.dataset.tone = 'muted';
    o.disabled = cfg?.provider !== 'chrome';
    return o;
  }));
  // Show the AI that's really answering: the saved one, else the built-in AI when it can run.
  providerSel.value = cfg?.provider ?? (usable ? 'chrome' : PROVIDERS.find((p) => p.id !== 'chrome')!.id);
  keyInput.value = '';
  fillProvider(providerSel.value as ProviderId, cfg);
  await showCurrent();
  // A download already under way (started here earlier, or by Chrome): show its progress.
  if (providerSel.value === 'chrome' && state === 'downloading' && lm()) void downloadBuiltIn();
}

providerSel.addEventListener('change', () => { keyInput.value = ''; fillProvider(providerSel.value as ProviderId); status(''); });
modelSel.addEventListener('change', () => { modelName.hidden = modelSel.value !== OTHER; if (!modelName.hidden) modelName.focus(); });

$('save').addEventListener('click', async () => {
  const cfg = await currentWithKey();
  const why = missing(cfg);
  if (why) return flag(why);
  if (!(await allow(cfg))) return;
  await saveExplainConfig(cfg);
  keyInput.value = '';
  fillProvider(cfg.provider, cfg);
  status('Saved.');
  void showCurrent();
});

$('test').addEventListener('click', async () => {
  const cfg = await currentWithKey();
  const why = missing(cfg);
  if (why) return flag(why);
  if (!(await allow(cfg))) return;
  if (cfg.provider === 'chrome') {
    const st = await builtInState();
    if (st === 'downloadable' || st === 'downloading') return void downloadBuiltIn();
    if (st !== 'available') return status(`${builtInAiName()} isn't available in this browser. Choose another AI.`, false);
  }
  status('Testing…');
  const res = await chrome.runtime.sendMessage({ type: 'lucid:testKey', cfg });
  if (res?.ok) { status(cfg.provider === 'chrome' ? `${builtInAiName()} is ready.` : 'It works with this model.'); void showCurrent(); }
  else if (res?.needsKey && providerInfo(cfg.provider).key !== 'none') flag([`${String(res.error).replace(' Check it in Lucid Settings.', '')} Check the key and save again.`, 'key']);
  else status(res?.error ?? "Couldn't reach the AI. Try again.", false);
});

$('clear').addEventListener('click', async () => {
  const byKey = $('clear').matches(':focus-visible');
  const was = await loadExplainConfig();
  await saveExplainConfig(null);
  keyInput.value = '';
  await init();
  if (!was) return status('AI settings removed.');
  setStatusUndo(statusEl, 'AI settings removed.', async () => {
    await saveExplainConfig(was);
    await init();
    status('AI settings restored.');
    if (byKey) $('clear').focus();
  }, byKey);
});

async function initLang(): Promise<void> {
  const sel = $<HTMLSelectElement>('lang');
  const cur = await loadTranslateTo();
  const list = LANGUAGES.includes(cur) ? LANGUAGES : [cur, ...LANGUAGES];
  sel.replaceChildren(...list.map((l) => new Option(l, l)));
  sel.value = cur;
  sel.addEventListener('change', () => void saveTranslateTo(sel.value));
}

const TAB_ICONS: Record<string, string> = { ai: 'sparkle', voice: 'speaker-high', a11y: 'person-arms-spread', sites: 'globe', privacy: 'shield-check', shortcuts: 'keyboard', about: 'info' };

// The tabs: one shows at a time. Up and Down move between them, as Tab goes on into the chosen one.
function initTabs(): void {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('nav.side [data-pane]')];
  const thumb = document.querySelector<HTMLElement>('.tabs .thumb')!;
  const place = () => {
    const on = buttons.find((b) => b.classList.contains('on'));
    if (on) thumb.style.transform = `translateY(${on.offsetTop}px)`;
  };
  const choose = (id: string) => {
    for (const b of buttons) {
      const on = b.dataset.pane === id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      document.getElementById(`pane-${b.dataset.pane}`)!.hidden = !on;
    }
    place();
  };
  for (const b of buttons) {
    b.insertAdjacentHTML('afterbegin', ph(TAB_ICONS[b.dataset.pane!], 20)); // fixed markup
    b.addEventListener('click', () => choose(b.dataset.pane!));
    b.addEventListener('keydown', (e) => {
      const seen = buttons.filter((x) => !x.hidden), i = seen.indexOf(b);
      const to = { ArrowDown: seen[(i + 1) % seen.length], ArrowUp: seen[(i - 1 + seen.length) % seen.length], Home: seen[0], End: seen[seen.length - 1] }[e.key];
      if (!to) return;
      e.preventDefault();
      to.focus();
      choose(to.dataset.pane!);
    });
  }
  new ResizeObserver(place).observe(thumb.parentElement!);
  const v = document.getElementById('version');
  if (v) v.textContent = chrome.runtime.getManifest().version;
  // Reader View's first-time tips (content/tour.ts).
  document.getElementById('tips-again')?.addEventListener('click', () => {
    void chrome.storage.local.set({ tourSeen: false }).then(() => {
      document.getElementById('tips-state')!.textContent = "They'll show in Reader View once Settings is closed.";
    });
  });
  const start = new URLSearchParams(location.search).get('pane');
  choose(buttons.some((b) => b.dataset.pane === start) ? start! : 'ai');
}

// Embedded in the dock (options.html?embed=1#token): only when Lucid opened it.
async function main(): Promise<void> {
  // Inside any frame, Settings opens only with a one-time token Lucid made for this
  // tab, so a website can't put it in a frame of its own (clickjacking).
  const framed = window.top !== window;
  if (framed || new URLSearchParams(location.search).has('embed')) {
    document.documentElement.classList.add('embed');
    // Esc closes Lucid's settings window, as it does every other panel.
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) parent.postMessage('lucid:close-settings', '*'); });
    if (framed && !(await frameAllowed())) {
      document.body.replaceChildren(Object.assign(document.createElement('p'), { textContent: "Open Lucid settings from Lucid's floating toolbar or the extension menu." }));
      return;
    }
  }
  initTabs();
  initPrivacy();
  void initShortcuts();
  initForgetKeys();
  void initVoiceInput();
  // (Voices can be slow to load: don't hold the page for more than a moment.)
  await Promise.race([Promise.allSettled([init(), initAiTools(), initLang(), initVoices(), initReading(), initGuide(), initInstructions(), initSites()]), new Promise((r) => setTimeout(r, 1200))]);
  if (document.documentElement.classList.contains('embed')) watchTyped();
}

// The token is used up on first load. (To refresh, the dock loads a new token.)
async function frameAllowed(): Promise<boolean> {
  const token = location.hash.slice(1);
  if (token) history.replaceState(null, '', location.pathname + location.search); // out of the address
  const res = token ? await chrome.runtime.sendMessage({ type: 'lucid:checkSettingsToken', token }).catch(() => null) : null;
  return !!res?.ok;
}

// In Lucid's settings window: tell the dock when a key, address or model name has been
// typed but not saved, so a click outside the window doesn't throw it away.
function watchTyped(): void {
  const fields = () => [...document.querySelectorAll<HTMLInputElement>('#key, #base-url, #model-name, #key-elevenlabs, #key-openai')];
  let saved = new Map(fields().map((f) => [f, f.value]));
  let last = false;
  const report = () => {
    const dirty = fields().some((f) => f.value.trim() !== '' && f.value !== saved.get(f));
    if (dirty !== last) { last = dirty; parent.postMessage({ type: 'lucid:settings-dirty', dirty }, '*'); }
  };
  document.addEventListener('input', report, true);
  document.addEventListener('change', report, true);
  // Saving, removing or switching provider sets a new baseline.
  document.addEventListener('click', (e) => {
    if (!(e.target as Element).closest?.('#save, #clear, .tts-save, .tts-remove')) return;
    window.setTimeout(() => { saved = new Map(fields().map((f) => [f, f.value])); report(); }, 600);
  }, true);
  $('provider').addEventListener('change', () => window.setTimeout(() => { saved = new Map(fields().map((f) => [f, f.value])); report(); }, 0));
}

void main();
