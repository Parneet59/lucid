import { initVoices } from './voices';
import { initGeneral } from './general';
import { LANGUAGES, PROVIDERS, loadExplainConfig, loadTranslateTo, saveTranslateTo, providerInfo, saveExplainConfig, type ExplainConfig, type ProviderId } from '../shared/explain';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const providerSel = $<HTMLSelectElement>('provider');
const keyInput = $<HTMLInputElement>('key');
const modelSel = $<HTMLSelectElement>('model');
const keyLink = $<HTMLAnchorElement>('key-link');
const statusEl = $<HTMLDivElement>('status');

function status(text: string, ok = true): void {
  statusEl.textContent = text;
  statusEl.className = ok ? 'ok' : 'err';
}

function fillModels(provider: ProviderId, selected?: string): void {
  const info = providerInfo(provider);
  modelSel.replaceChildren(...info.models.map((m) => new Option(m.label, m.id)));
  modelSel.value = selected && info.models.some((m) => m.id === selected) ? selected : info.defaultModel;
  keyInput.placeholder = info.keyHint;
  keyLink.href = info.keyUrl;
}

function current(): ExplainConfig {
  return { provider: providerSel.value as ProviderId, apiKey: keyInput.value.trim(), model: modelSel.value };
}

async function init(): Promise<void> {
  providerSel.replaceChildren(...PROVIDERS.map((p) => new Option(p.label, p.id)));
  const cfg = await loadExplainConfig();
  providerSel.value = cfg?.provider ?? PROVIDERS[0].id;
  fillModels(providerSel.value as ProviderId, cfg?.model);
  keyInput.value = cfg?.apiKey ?? '';
  if (!cfg) status('No key saved yet.', false);
}

providerSel.addEventListener('change', () => fillModels(providerSel.value as ProviderId));

$('save').addEventListener('click', async () => {
  const cfg = current();
  if (!cfg.apiKey) return status('Enter an API key first.', false);
  await saveExplainConfig(cfg);
  status('Saved.');
});

$('test').addEventListener('click', async () => {
  const cfg = current();
  if (!cfg.apiKey) return status('Enter an API key first.', false);
  status('Testing…');
  const res = await chrome.runtime.sendMessage({ type: 'lucid:testKey', cfg });
  if (res?.ok) status('Key works with this model.');
  else status(res?.error ?? 'Test failed.', false);
});

$('clear').addEventListener('click', async () => {
  await saveExplainConfig(null);
  keyInput.value = '';
  status('Key removed.');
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
}

void main();
