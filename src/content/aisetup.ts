// When no AI is ready yet. There's no setup screen: Chrome's built-in AI is
// used on its own when it's ready. If Chrome still has to download it, the card
// asks once, in a line or two; if this device can't run it, it points to Settings.
import type { BuiltInState, SetupEvent, SetupRequest } from '../background/aisetup';
import { browserName, builtInAiName } from '../shared/explain';
import { h } from './dom';

export interface AiStatus { ready: boolean; builtIn: BuiltInState; using?: string; onDevice?: boolean }

// Is an AI ready (the one chosen in Settings, or Chrome's built-in AI)?
export function aiStatus(): Promise<AiStatus> {
  return new Promise((resolve) => {
    const port = chrome.runtime.connect({ name: 'lucid-ai-setup' });
    port.onMessage.addListener((e: SetupEvent) => {
      if (e.type === 'status') { port.disconnect(); resolve({ ready: e.ready, builtIn: e.builtIn, using: e.using, onDevice: e.onDevice }); }
    });
    port.postMessage({ type: 'status' } satisfies SetupRequest);
  });
}

export const openSettings = () => void chrome.runtime.sendMessage({ type: 'lucid:openOptions' });

// "Using Chrome built-in AI · on your device · Change": a quiet line under an answer.
export function aiVia(name: string, onDevice?: boolean): HTMLElement {
  return h('p', { class: 'lucid-ai-via' },
    h('span', { class: 'lucid-ai-dot', 'aria-hidden': 'true' }),
    `Using ${name}${onDevice ? ' · on your device' : ''} · `,
    h('button', { type: 'button', class: 'lucid-link', onclick: openSettings }, 'Change'));
}

// The short inline notice. onReady runs once the built-in AI is downloaded.
export function aiSetup(builtIn: BuiltInState, onReady: (label: string) => void): HTMLElement {
  const settings = (label: string) => h('button', { type: 'button', class: 'lucid-link lucid-setup-alt', 'data-setup': 'settings', onclick: openSettings }, label);
  const el = h('div', { class: 'lucid-setup', 'data-builtin': builtIn });
  if (builtIn === 'unavailable') {
    el.append(
      h('p', {}, `${browserName()}'s built-in AI isn't available here. To use Explain, choose an AI in Settings.`),
      h('div', { class: 'lucid-setup-actions' }, settings('Open Settings')),
    );
    return el;
  }
  const status = h('p', { class: 'lucid-setup-status', role: 'status' });
  const btn = h('button', { type: 'button', class: 'lucid-setup-primary', 'data-setup': 'builtin' }, 'Download') as HTMLButtonElement;
  btn.addEventListener('click', () => void useBuiltIn(btn, status, onReady));
  el.append(
    h('p', {}, builtIn === 'downloading'
      ? `Lucid uses ${browserName()}'s free built-in AI. ${browserName()} is downloading it now. Your answer appears when it's done.`
      : `Lucid uses ${browserName()}'s free built-in AI. ${browserName()} needs to download it once, which can take a few minutes.`),
    h('div', { class: 'lucid-setup-actions' }, btn, settings('Use another AI')),
    status,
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
      if (r?.ok) { onReady(builtInAiName()); return; }
    } catch { /* fall back to the extension doing it */ }
  }
  const port = chrome.runtime.connect({ name: 'lucid-ai-setup' });
  port.onMessage.addListener((e: SetupEvent) => {
    if (e.type === 'progress') status.textContent = `Downloading… ${e.pct}%`;
    else if (e.type === 'connected') { port.disconnect(); onReady(e.label); }
    else if (e.type === 'error') {
      port.disconnect();
      fail(e.gesture ? `${browserName()} didn't start the download. Try again, or choose another AI in Settings.` : e.error);
    }
  });
  port.postMessage({ type: 'useBuiltIn' } satisfies SetupRequest);
}
