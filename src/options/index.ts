import { initVoices } from './voices';
import { initGeneral } from './general';
import { initDockTools } from './docktools';
import { LANGUAGES, PROVIDERS, baseUrlOf, loadExplainConfig, loadTranslateTo, originPattern, saveTranslateTo, providerInfo, saveExplainConfig, type ExplainConfig, type ProviderId } from '../shared/explain';
import { requestOrigins } from './permissions';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const providerSel = $<HTMLSelectElement>('provider');
const keyInput = $<HTMLInputElement>('key');
const modelSel = $<HTMLSelectElement>('model');
const modelName = $<HTMLInputElement>('model-name');
const baseInput = $<HTMLInputElement>('base-url');
const keyLink = $<HTMLAnchorElement>('key-link');
const statusEl = $<HTMLDivElement>('status');
const OTHER = '__other';

function status(text: string, ok = true): void {
  statusEl.textContent = text;
  statusEl.className = ok ? 'ok' : 'err';
}

// Shows the fields this provider needs: a key (or not), a base URL (custom),
// and a model list with "Other model…" for any name the provider offers.
function fillProvider(provider: ProviderId, cfg?: ExplainConfig | null): void {
  const info = providerInfo(provider);
  $('provider-note').textContent = info.note;
  $('base-row').hidden = provider !== 'custom';
  $('key-row').hidden = info.key === 'none';
  $('key-get').hidden = !info.keyUrl;
  keyInput.placeholder = info.keyHint;
  keyLink.href = info.keyUrl;
  const listed = info.models.map((m) => new Option(m.label, m.id));
  if (info.models.length && provider !== 'chrome') listed.push(new Option('Other model…', OTHER));
  modelSel.replaceChildren(...listed);
  modelSel.hidden = !info.models.length;
  const want = cfg?.provider === provider ? cfg.model : undefined;
  if (want && !info.models.some((m) => m.id === want) && info.models.length) { modelSel.value = OTHER; modelName.value = want; }
  else { modelSel.value = want ?? info.defaultModel; modelName.value = provider === 'custom' ? want ?? '' : ''; }
  modelName.hidden = !(provider === 'custom' || modelSel.value === OTHER);
  baseInput.value = cfg?.provider === provider ? cfg.baseUrl ?? '' : baseInput.value;
  $('test').textContent = info.key === 'none' ? 'Check it works' : 'Test';
}

function current(): ExplainConfig {
  const provider = providerSel.value as ProviderId;
  const model = modelSel.hidden || modelSel.value === OTHER ? modelName.value.trim() : modelSel.value;
  const cfg: ExplainConfig = { provider, apiKey: providerInfo(provider).key === 'none' ? '' : keyInput.value.trim(), model };
  if (provider === 'custom') cfg.baseUrl = baseInput.value.trim();
  return cfg;
}

// What's missing before this can be saved or tested, if anything.
function missing(cfg: ExplainConfig): string | null {
  const info = providerInfo(cfg.provider);
  if (cfg.provider === 'custom' && !originPattern(cfg.baseUrl ?? '')) return 'Enter the service\'s base URL first (starting with https:// or http://).';
  if (info.key === 'required' && !cfg.apiKey) return 'Enter an API key first.';
  if (!cfg.model) return 'Enter the model name first.';
  return null;
}

// Cloud providers need Chrome's OK to reach their address (asked once).
async function allow(cfg: ExplainConfig): Promise<boolean> {
  if (cfg.provider === 'anthropic' || cfg.provider === 'chrome') return true;
  const origin = originPattern(baseUrlOf(cfg));
  if (!origin) return false;
  const ok = await requestOrigins([origin]);
  if (ok === true) return true;
  status(ok === 'unsupported'
    ? 'Chrome needs your OK for Lucid to reach this service. Open settings in a tab (the arrow at the top) and save there.'
    : 'Lucid needs permission to reach this service to use it.', false);
  return false;
}

async function init(): Promise<void> {
  providerSel.replaceChildren(...PROVIDERS.map((p) => new Option(p.label, p.id)));
  // A service started from the AI card that needs Chrome's OK arrives here filled in.
  const draft = (await chrome.storage.session.get('aiDraft').catch(() => ({})) as { aiDraft?: ExplainConfig }).aiDraft;
  if (draft) await chrome.storage.session.remove('aiDraft').catch(() => {});
  const cfg = draft ?? await loadExplainConfig();
  providerSel.value = cfg?.provider ?? PROVIDERS[0].id;
  fillProvider(providerSel.value as ProviderId, cfg);
  keyInput.value = cfg?.apiKey ?? '';
  if (draft) {
    status('Almost done. Click Save, then let Chrome allow Lucid to reach this address.');
    providerSel.scrollIntoView({ block: 'center' });
  } else if (!cfg) status('No AI provider set up yet.', false);
}

providerSel.addEventListener('change', () => { keyInput.value = ''; fillProvider(providerSel.value as ProviderId); status(''); });
modelSel.addEventListener('change', () => { modelName.hidden = modelSel.value !== OTHER; if (!modelName.hidden) modelName.focus(); });

$('save').addEventListener('click', async () => {
  const cfg = current();
  const why = missing(cfg);
  if (why) return status(why, false);
  if (!(await allow(cfg))) return;
  await saveExplainConfig(cfg);
  status('Saved.');
});

$('test').addEventListener('click', async () => {
  const cfg = current();
  const why = missing(cfg);
  if (why) return status(why, false);
  if (!(await allow(cfg))) return;
  status(cfg.provider === 'chrome' ? 'Checking (the first time, Chrome may download its model)…' : 'Testing…');
  const res = await chrome.runtime.sendMessage({ type: 'lucid:testKey', cfg });
  if (res?.ok) status(cfg.provider === 'chrome' ? "Chrome's built-in AI is ready." : 'It works with this model.');
  else status(res?.error ?? 'Test failed.', false);
});

$('clear').addEventListener('click', async () => {
  await saveExplainConfig(null);
  keyInput.value = '';
  status('AI settings removed.');
});

async function initLang(): Promise<void> {
  const sel = $<HTMLSelectElement>('lang');
  const cur = await loadTranslateTo();
  const list = LANGUAGES.includes(cur) ? LANGUAGES : [cur, ...LANGUAGES];
  sel.replaceChildren(...list.map((l) => new Option(l, l)));
  sel.value = cur;
  sel.addEventListener('change', () => void saveTranslateTo(sel.value));
}

// All sections on one page, one below the other. The side nav jumps to a
// section and marks the one you're reading as you scroll.
function initNav(): void {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('nav.side [data-pane]')];
  const paneOf = (id: string) => document.getElementById(`pane-${id}`);
  const mark = (id: string) => {
    for (const b of buttons) { const on = b.dataset.pane === id; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'location' : 'false'); }
  };
  let jumping = 0;
  const jump = (id: string, smooth = true) => {
    const p = paneOf(id);
    if (!p) return;
    mark(id);
    // Don't let the scroll spy flicker through the sections on the way.
    window.clearTimeout(jumping);
    jumping = window.setTimeout(() => { jumping = 0; }, 700);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    p.scrollIntoView({ block: 'start', behavior: smooth && !reduce ? 'smooth' : 'auto' });
  };
  for (const b of buttons) b.addEventListener('click', () => jump(b.dataset.pane!));
  const spy = () => {
    if (jumping) return;
    const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    let current = buttons[0]?.dataset.pane ?? '';
    for (const b of buttons) {
      const p = paneOf(b.dataset.pane!);
      if (p && p.getBoundingClientRect().top <= 80) current = b.dataset.pane!;
    }
    if (atEnd && window.scrollY > 0) current = buttons[buttons.length - 1].dataset.pane!;
    mark(current);
  };
  window.addEventListener('scroll', spy, { passive: true });
  const start = new URLSearchParams(location.search).get('pane');
  if (start && buttons.some((b) => b.dataset.pane === start)) jump(start, false); else spy();
  const v = document.getElementById('version');
  if (v) v.textContent = chrome.runtime.getManifest().version;
}

// Embedded in the dock (options.html?embed=1#token): only when Lucid opened it.
async function main(): Promise<void> {
  if (new URLSearchParams(location.search).has('embed')) {
    document.documentElement.classList.add('embed');
    const token = location.hash.slice(1);
    const res = token ? await chrome.runtime.sendMessage({ type: 'lucid:checkSettingsToken', token }) : null;
    if (!res?.ok) {
      document.body.replaceChildren(Object.assign(document.createElement('p'), { textContent: 'Open Lucid settings from the Lucid dock or the extension menu.' }));
      return;
    }
  }
  initNav();
  void init();
  void initLang();
  void initVoices();
  void initGeneral();
  void initDockTools();
}

void main();
