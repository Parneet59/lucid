// The first time someone uses an AI feature with no AI set up, this shows in
// the card instead of an error: use the browser's built-in AI (no setup, when
// the browser has it), or connect your own key right here. Either way, the
// answer they asked for comes straight after.
import type { BuiltInState, SetupEvent, SetupRequest } from '../background/aisetup';
import { providerInfo } from '../shared/explain';
import { h } from './dom';

type KeyProvider = 'anthropic' | 'openai' | 'gemini' | 'custom';
// Every service you can connect with a key. (The browser's own AI is the option above.)
const KEY_PROVIDERS: { id: KeyProvider; name: string; option: string; company?: string }[] = [
  { id: 'anthropic', name: 'Claude', option: 'Claude (Anthropic)', company: 'Anthropic' },
  { id: 'openai', name: 'ChatGPT', option: 'ChatGPT (OpenAI)', company: 'OpenAI' },
  { id: 'gemini', name: 'Gemini', option: 'Gemini (Google)', company: 'Google' },
  { id: 'custom', name: 'your service', option: 'Other (OpenRouter, Groq, Ollama…)' },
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
  const field = (label: string, input: HTMLElement, ...after: Node[]) =>
    h('label', { class: 'lucid-setup-field' }, h('span', { class: 'lucid-setup-label' }, label), input, ...after);
  const select = h('select', { class: 'lucid-input lucid-setup-input', 'data-setup': 'provider' }) as HTMLSelectElement;
  select.append(...KEY_PROVIDERS.map((p) => new Option(p.option, p.id)));
  const baseUrl = h('input', { type: 'url', class: 'lucid-input lucid-setup-input', 'data-setup': 'base-url', autocomplete: 'off', spellcheck: 'false', placeholder: 'https://openrouter.ai/api/v1' }) as HTMLInputElement;
  const model = h('input', { type: 'text', class: 'lucid-input lucid-setup-input', 'data-setup': 'model', autocomplete: 'off', spellcheck: 'false', placeholder: 'e.g. llama3.2' }) as HTMLInputElement;
  const customFields = h('div', { class: 'lucid-setup-custom', hidden: true },
    h('p', { class: 'lucid-muted lucid-setup-small' }, 'Any service that works with the OpenAI API, including a model running on your computer.'),
    field('Server address', baseUrl),
    field('Model name', model));
  const input = h('input', { type: 'password', class: 'lucid-input lucid-setup-input', 'data-setup': 'key', autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
  const keyLabel = h('span', { class: 'lucid-setup-label' });
  const link = h('a', { class: 'lucid-setup-link', target: '_blank', rel: 'noopener noreferrer' });
  const help = h('p', { class: 'lucid-muted lucid-setup-small' });
  const err = h('p', { class: 'lucid-error lucid-setup-err', role: 'alert', hidden: true });
  const connect = h('button', { type: 'submit', class: 'lucid-setup-primary lucid-setup-wide', 'data-setup': 'connect' }, 'Connect and test') as HTMLButtonElement;
  const pick = (id: KeyProvider) => {
    provider = id;
    const info = providerInfo(id);
    const p = KEY_PROVIDERS.find((x) => x.id === id)!;
    const custom = id === 'custom';
    customFields.hidden = !custom;
    keyLabel.textContent = custom ? 'API key (if the service needs one)' : 'API key';
    input.placeholder = custom ? 'Paste your key' : `Paste your key (${info.keyHint})`;
    help.replaceChildren(...(info.keyUrl && p.company
      ? ["Don't have one? ", Object.assign(link, { href: info.keyUrl, textContent: `Get a key from ${p.company} ↗` })]
      : ["Find it in your service's account or developer settings."]));
    err.hidden = true;
  };
  select.addEventListener('change', () => { pick(select.value as KeyProvider); input.value = ''; });
  const form = h('form', { class: 'lucid-setup-form' },
    field('AI service', select),
    customFields,
    h('label', { class: 'lucid-setup-field' }, keyLabel, input),
    help,
    err,
    connect,
    h('p', { class: 'lucid-muted lucid-setup-small' }, 'Your key is saved only in this browser. Usage and billing are handled by your AI service.'),
  ) as HTMLFormElement;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void connectKey({ type: 'connect', provider, apiKey: input.value, baseUrl: baseUrl.value, model: model.value }, connect, err, onReady);
  });
  pick('anthropic');

  const keyBody = h('div', { class: 'lucid-setup-keybody', hidden: hasBuiltIn }, form);
  const reveal = h('button', { type: 'button', class: 'lucid-setup-secondary', 'data-setup': 'reveal', 'aria-expanded': String(!hasBuiltIn) }, 'Connect a key') as HTMLButtonElement;
  reveal.addEventListener('click', () => {
    keyBody.hidden = !keyBody.hidden;
    reveal.setAttribute('aria-expanded', String(!keyBody.hidden));
    if (!keyBody.hidden) select.focus();
  });
  const keyOpt = h('div', { class: 'lucid-setup-opt' },
    h('div', { class: 'lucid-setup-title' }, h('strong', {}, hasBuiltIn ? 'Or connect your own AI account' : 'Connect your AI account')),
    h('p', {}, 'Use Claude, ChatGPT, Gemini or another AI service with your own API key. Answers are often more detailed.'),
    ...(hasBuiltIn ? [reveal] : []),
    keyBody,
  );

  el.append(
    h('h4', { class: 'lucid-ai-h' }, 'Choose how Lucid answers'),
    h('p', { class: 'lucid-muted' }, hasBuiltIn
      ? 'Pick one to get your answer. You can change it later in Settings.'
      : "Connect an AI service to get answers. This browser doesn't include one."),
    ...(builtInOpt ? [builtInOpt] : []),
    keyOpt,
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

async function connectKey(req: Extract<SetupRequest, { type: 'connect' }>, btn: HTMLButtonElement, err: HTMLElement, onReady: (label: string) => void): Promise<void> {
  const show = (msg: string, settings = false) => {
    err.replaceChildren(msg, ...(settings ? [' ', h('button', { type: 'button', class: 'lucid-link', onclick: () => chrome.runtime.sendMessage({ type: 'lucid:openOptions' }) }, 'Finish in Settings')] : []));
    err.hidden = false;
  };
  btn.disabled = true;
  btn.textContent = 'Testing…';
  err.hidden = true;
  const port = chrome.runtime.connect({ name: 'lucid-ai-setup' });
  port.onMessage.addListener((e: SetupEvent) => {
    if (e.type === 'connected') { port.disconnect(); onReady(e.label); }
    else if (e.type === 'error') {
      port.disconnect();
      btn.disabled = false;
      btn.textContent = 'Connect and test';
      show(e.error, e.permission);
    }
  });
  port.postMessage(req);
}
