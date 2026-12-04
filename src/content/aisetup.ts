// The first time someone uses an AI feature with no AI set up, this shows in
// the card instead of an error: use the browser's built-in AI (no setup, when
// the browser has it), or connect your own key right here. Either way, the
// answer they asked for comes straight after.
import type { BuiltInState, SetupEvent, SetupRequest } from '../background/aisetup';
import { providerInfo } from '../shared/explain';
import { h } from './dom';

type KeyProvider = 'anthropic' | 'openai' | 'gemini';
const KEY_PROVIDERS: { id: KeyProvider; name: string; note?: string }[] = [
  { id: 'anthropic', name: 'Claude' },
  { id: 'openai', name: 'ChatGPT' },
  { id: 'gemini', name: 'Gemini', note: 'Gemini has a free tier.' },
];

// Is an AI ready? If not, what can the browser offer?
export function aiStatus(): Promise<{ ready: boolean; builtIn: BuiltInState }> {
  return new Promise((resolve) => {
    const port = chrome.runtime.connect({ name: 'lucid-ai-setup' });
    port.onMessage.addListener((e: SetupEvent) => {
      if (e.type === 'status') { port.disconnect(); resolve({ ready: e.ready, builtIn: e.builtIn }); }
    });
    port.postMessage({ type: 'status' } satisfies SetupRequest);
  });
}

// The setup panel. onReady runs once an AI is connected; the caller then asks again.
export function aiSetup(builtIn: BuiltInState, onReady: (label: string) => void): HTMLElement {
  const hasBuiltIn = builtIn !== 'unavailable';
  const el = h('div', { class: 'lucid-setup', 'data-builtin': builtIn });

  // --- Option 1: the browser's own AI (only when this browser has it) ---
  const builtInOpt = (() => {
    if (!hasBuiltIn) return null;
    const needsDownload = builtIn !== 'available';
    const status = h('p', { class: 'lucid-setup-status', role: 'status' });
    const btn = h('button', { type: 'button', class: 'lucid-setup-primary', 'data-setup': 'builtin' }, needsDownload ? 'Download and use' : 'Use built-in AI') as HTMLButtonElement;
    btn.addEventListener('click', () => void useBuiltIn(btn, status, onReady));
    return h('div', { class: 'lucid-setup-opt lucid-setup-main' },
      h('div', { class: 'lucid-setup-title' }, h('strong', {}, "Use your browser's built-in AI"), h('span', { class: 'lucid-badge' }, 'Free')),
      h('p', {}, 'Runs on this computer, so your text stays private. No key needed.'),
      ...(needsDownload ? [h('p', { class: 'lucid-muted' }, 'Chrome downloads it the first time, which can take a few minutes.')] : []),
      btn, status);
  })();

  // --- Option 2: your own key, pasted right here ---
  let provider: KeyProvider = 'anthropic';
  const seg = h('div', { class: 'lucid-setup-seg', role: 'radiogroup', 'aria-label': 'AI service' });
  const link = h('a', { class: 'lucid-setup-link', target: '_blank', rel: 'noopener noreferrer' });
  const note = h('p', { class: 'lucid-muted lucid-setup-note' });
  const input = h('input', { type: 'password', class: 'lucid-ask-input', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'API key' }) as HTMLInputElement;
  const err = h('p', { class: 'lucid-error lucid-setup-err', role: 'alert', hidden: true });
  const connect = h('button', { type: 'submit', class: 'lucid-setup-primary', 'data-setup': 'connect' }, 'Connect') as HTMLButtonElement;
  const pick = (id: KeyProvider) => {
    provider = id;
    const info = providerInfo(id);
    const p = KEY_PROVIDERS.find((x) => x.id === id)!;
    for (const b of seg.querySelectorAll('button')) {
      const on = b.dataset.provider === id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
    link.href = info.keyUrl;
    link.textContent = `Get a ${p.name} key ↗`;
    note.textContent = `Create a key, copy it, then paste it here.${p.note ? ` ${p.note}` : ''}`;
    input.placeholder = `Paste your key (${info.keyHint})`;
    err.hidden = true;
  };
  seg.append(...KEY_PROVIDERS.map((p) => h('button', { type: 'button', role: 'radio', 'data-provider': p.id, onclick: () => pick(p.id) }, p.name)));
  const form = h('form', { class: 'lucid-setup-form' },
    seg, h('div', { class: 'lucid-setup-row' }, link), note,
    h('div', { class: 'lucid-ask-form' }, input, connect),
    err,
    h('p', { class: 'lucid-muted lucid-setup-small' }, 'Your key is saved only in this browser.'),
  ) as HTMLFormElement;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void connectKey(provider, input.value, connect, err, onReady);
  });
  pick('anthropic');

  const keyBody = h('div', { class: 'lucid-setup-keybody', hidden: hasBuiltIn }, form);
  const reveal = h('button', { type: 'button', class: 'lucid-setup-secondary', 'data-setup': 'key', 'aria-expanded': String(!hasBuiltIn) }, 'Connect a key') as HTMLButtonElement;
  reveal.addEventListener('click', () => {
    keyBody.hidden = !keyBody.hidden;
    reveal.setAttribute('aria-expanded', String(!keyBody.hidden));
    if (!keyBody.hidden) input.focus();
  });
  const keyOpt = h('div', { class: 'lucid-setup-opt' },
    h('div', { class: 'lucid-setup-title' }, h('strong', {}, hasBuiltIn ? 'Or use your own AI account' : 'Connect your AI account')),
    h('p', {}, 'Claude, ChatGPT or Gemini, with your own API key. Often more detailed answers. The service charges you for what you use.'),
    ...(hasBuiltIn ? [reveal] : []),
    keyBody,
  );

  const settings = h('button', { type: 'button', class: 'lucid-link', onclick: () => chrome.runtime.sendMessage({ type: 'lucid:openOptions' }) }, 'Settings');
  el.append(
    h('h4', { class: 'lucid-ai-h' }, 'Choose how Lucid answers'),
    h('p', { class: 'lucid-muted' }, hasBuiltIn
      ? 'Pick one to get your answer. You can change it later in Settings.'
      : "Connect an AI service to get answers. This browser doesn't include one."),
    ...(builtInOpt ? [builtInOpt] : []),
    keyOpt,
    h('p', { class: 'lucid-muted lucid-setup-small' }, 'Another service or a model on your computer? Set it up in ', settings, '.'),
  );
  return el;
}

async function useBuiltIn(btn: HTMLButtonElement, status: HTMLElement, onReady: (label: string) => void): Promise<void> {
  btn.disabled = true;
  status.classList.remove('lucid-error');
  status.textContent = 'Getting it ready…';
  const fail = (msg: string) => { btn.disabled = false; status.classList.add('lucid-error'); status.textContent = msg; };
  // Chrome may only start the download from a click in the page, so try here first.
  const pageLm = (globalThis as unknown as { LanguageModel?: { create(o?: { monitor?: (m: EventTarget) => void }): Promise<{ destroy(): void }> } }).LanguageModel;
  if (pageLm) {
    try {
      const s = await pageLm.create({ monitor: (m) => m.addEventListener('downloadprogress', (e) => {
        status.textContent = `Downloading… ${Math.round(((e as unknown as { loaded: number }).loaded ?? 0) * 100)}%`;
      }) });
      s.destroy();
      const r = await chrome.runtime.sendMessage({ type: 'lucid:useBuiltInAi' }) as { ok?: boolean } | undefined;
      if (r?.ok) { onReady("your browser's built-in AI"); return; }
    } catch { /* fall back to the extension doing it */ }
  }
  const port = chrome.runtime.connect({ name: 'lucid-ai-setup' });
  port.onMessage.addListener((e: SetupEvent) => {
    if (e.type === 'progress') status.textContent = `Downloading… ${e.pct}%`;
    else if (e.type === 'connected') { port.disconnect(); onReady(e.label); }
    else if (e.type === 'error') {
      port.disconnect();
      fail(e.gesture ? "Chrome didn't allow the download from here. Try again, or connect your own key instead." : e.error);
    }
  });
  port.postMessage({ type: 'useBuiltIn' } satisfies SetupRequest);
}

async function connectKey(provider: KeyProvider, key: string, btn: HTMLButtonElement, err: HTMLElement, onReady: (label: string) => void): Promise<void> {
  if (!key.trim()) { err.textContent = 'Paste your key first.'; err.hidden = false; return; }
  btn.disabled = true;
  btn.textContent = 'Checking…';
  err.hidden = true;
  const port = chrome.runtime.connect({ name: 'lucid-ai-setup' });
  port.onMessage.addListener((e: SetupEvent) => {
    if (e.type === 'connected') { port.disconnect(); onReady(e.label); }
    else if (e.type === 'error') {
      port.disconnect();
      btn.disabled = false;
      btn.textContent = 'Connect';
      err.textContent = e.error;
      err.hidden = false;
    }
  });
  port.postMessage({ type: 'connect', provider, apiKey: key } satisfies SetupRequest);
}
