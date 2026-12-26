// Which AI answers, shown in the card as a small status block: a bold line with
// an icon, at most one muted line, and a link to change it in Settings. There's
// no setup step: the browser's built-in AI is used on its own when it's ready,
// and anything that needs a choice (a download, a key) happens in Settings.
import type { BuiltInState, SetupEvent, SetupRequest } from '../background/aisetup';
import { browserName, builtInAiName } from '../shared/explain';
import type { Tone, ToneIcon } from '../shared/tone';
import { h } from './dom';
import { openSettings } from './settingslink';
import { toneIcon } from './msg';

export interface AiStatus { ready: boolean; builtIn: BuiltInState; using?: string; onDevice?: boolean; aiKey?: string }

// Is an AI ready (the one chosen in Settings, or the browser's built-in AI)?
export function aiStatus(): Promise<AiStatus> {
  return new Promise((resolve) => {
    const port = chrome.runtime.connect({ name: 'lucid-ai-setup' });
    port.onMessage.addListener((e: SetupEvent) => {
      if (e.type === 'status') { port.disconnect(); resolve({ ready: e.ready, builtIn: e.builtIn, using: e.using, onDevice: e.onDevice, aiKey: e.aiKey }); }
    });
    port.postMessage({ type: 'status' } satisfies SetupRequest);
  });
}

// Settings from a link in a card: AI tools, over the page.
export const openAi = (e: Event) => openSettings('ai', e.currentTarget as HTMLElement);

// One status block: icon and bold title, at most one muted line, a Settings link.
function block(state: string, tone: Tone, icon: ToneIcon, title: string, sub: string | null, link: string): HTMLElement {
  return h('div', { class: `lucid-ai-status lucid-tone-${tone}`, 'data-state': state, 'data-tone': tone, role: 'status' },
    h('p', { class: 'lucid-ai-title' }, toneIcon(icon), h('strong', {}, title)),
    ...(sub ? [h('p', { class: 'lucid-ai-sub' }, sub)] : []),
    h('button', { type: 'button', class: 'lucid-ai-link', onclick: openAi }, link));
}

// Which AI answered, said once: after the first answer from an AI, and again
// only when the AI changes. A small line that fades away on its own.
const CONFIRMED = 'aiConfirmed';
const CONFIRM_MS = 5000;

export async function confirmAiOnce(card: HTMLElement, key: string | undefined, name: string | undefined, onDevice?: boolean): Promise<void> {
  if (!key || !name) return;
  const seen = (await chrome.storage.local.get(CONFIRMED))[CONFIRMED];
  if (seen === key) return;
  await chrome.storage.local.set({ [CONFIRMED]: key });
  card.querySelector(':scope > .lucid-ai-confirm')?.remove();
  const el = h('p', { class: 'lucid-ai-confirm lucid-tone-ok', 'data-tone': 'ok', role: 'status' },
    toneIcon('check'),
    h('span', {}, `Using ${name}${onDevice ? ' · on your device' : ''} · `),
    h('button', { type: 'button', class: 'lucid-ai-link', onclick: openAi }, 'Change'));
  card.append(el);
  window.setTimeout(() => {
    el.classList.add('lucid-gone');
    window.setTimeout(() => el.remove(), 400);
  }, CONFIRM_MS);
}

// No AI is ready. One block per case; onReady runs if a download in progress finishes.
export function aiSetup(builtIn: BuiltInState, onReady: (label: string) => void): HTMLElement {
  const name = builtInAiName();
  switch (builtIn) {
    case 'available': // (only shown if it stopped working after the check)
      return block('available', 'ok', 'check', `${name} is ready`, null, 'Change provider in Settings');
    case 'downloadable':
      return block('downloadable', 'warn', 'download', `${name} needs a one-time download`,
        "It's free and runs on your device.", 'Download it in Settings');
    case 'downloading': {
      const el = block('downloading', 'info', 'progress', `${name} is getting ready`, 'One-time download in progress. Your answer will appear here.', 'Change provider in Settings');
      const sub = el.querySelector('.lucid-ai-sub')!;
      watchDownload((pct) => { sub.textContent = `One-time download in progress · ${pct}%. Your answer will appear here.`; }, onReady);
      return el;
    }
    case 'unavailable':
      return block('unavailable', 'err', 'cross', `${name} can't run on this device`,
        'Choose a provider with your own API key.', 'Change provider in Settings');
    case 'error':
      return block('error', 'err', 'alert', `Couldn't check ${browserName()}'s built-in AI`,
        'Choose a provider with your own API key.', 'Change provider in Settings');
    default: // 'missing'
      return block('missing', 'err', 'cross', 'This browser has no built-in AI',
        'Choose a provider with your own API key.', 'Choose a provider in Settings');
  }
}

function watchDownload(onProgress: (pct: number) => void, onReady: (label: string) => void): void {
  const port = chrome.runtime.connect({ name: 'lucid-ai-setup' });
  port.onMessage.addListener((e: SetupEvent) => {
    if (e.type === 'progress') onProgress(e.pct);
    else if (e.type === 'connected') { port.disconnect(); onReady(e.label); }
    else if (e.type === 'error') port.disconnect();
  });
  port.postMessage({ type: 'watchDownload' } satisfies SetupRequest);
}
