// Which AI answers, shown in the card as a small status block: a bold line with
// an icon, at most one muted line, and a link to change it in Settings. There's
// no setup step: the browser's built-in AI is used on its own when it's ready,
// and anything that needs a choice (a download, a key) happens in Settings.
import type { BuiltInState, SetupEvent, SetupRequest } from '../background/aisetup';
import { browserName, builtInAiName } from '../shared/explain';
import { h } from './dom';

export interface AiStatus { ready: boolean; builtIn: BuiltInState; using?: string; onDevice?: boolean }

// Is an AI ready (the one chosen in Settings, or the browser's built-in AI)?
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

const ICON = {
  ok: '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="currentColor"/><path d="M6 10.4l2.6 2.6L14 7.6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  download: '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="currentColor"/><path d="M10 5.5v7M6.8 9.6L10 12.8l3.2-3.2M6.5 14.5h7" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  busy: '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" class="lucid-spin"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2.5"/><path d="M10 2.5a7.5 7.5 0 0 1 7.5 7.5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>',
  info: '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="currentColor"/><path d="M10 9v5M10 6.2v.1" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>',
};

type Tone = keyof typeof ICON;

function block(state: string, tone: Tone, title: string, sub: string | null, link: string): HTMLElement {
  const icon = h('span', { class: 'lucid-ai-icon' });
  icon.innerHTML = ICON[tone]; // fixed markup above, never page text
  return h('div', { class: `lucid-ai-status lucid-ai-${tone}`, 'data-state': state, role: 'status' },
    h('p', { class: 'lucid-ai-title' }, icon, h('strong', {}, title)),
    ...(sub ? [h('p', { class: 'lucid-ai-sub' }, sub)] : []),
    h('button', { type: 'button', class: 'lucid-ai-link', onclick: openSettings }, link));
}

// An AI is answering: which one.
export function aiVia(name: string, onDevice?: boolean): HTMLElement {
  return block('in-use', 'ok', `Using ${name}`,
    onDevice ? 'Runs on your device · No API key needed' : 'Uses your API key',
    'Change provider in Settings');
}

// No AI is ready. One block per case; onReady runs if a download in progress finishes.
export function aiSetup(builtIn: BuiltInState, onReady: (label: string) => void): HTMLElement {
  const name = builtInAiName();
  switch (builtIn) {
    case 'available': // (only shown if it stopped working after the check)
      return block('available', 'ok', `${name} is ready`, null, 'Change provider in Settings');
    case 'downloadable':
      return block('downloadable', 'download', `${name} needs a one-time download`,
        "It's free and runs on your device.", 'Download it in Settings');
    case 'downloading': {
      const el = block('downloading', 'busy', `${name} is getting ready`, 'One-time download in progress. Your answer will appear here.', 'Change provider in Settings');
      const sub = el.querySelector('.lucid-ai-sub')!;
      watchDownload((pct) => { sub.textContent = `One-time download in progress · ${pct}%. Your answer will appear here.`; }, onReady);
      return el;
    }
    case 'unavailable':
      return block('unavailable', 'info', `${name} can't run on this device`,
        'Choose a provider with your own API key.', 'Change provider in Settings');
    case 'error':
      return block('error', 'info', `Couldn't check ${browserName()}'s built-in AI`,
        'Choose a provider with your own API key.', 'Change provider in Settings');
    default: // 'missing'
      return block('missing', 'info', 'This browser has no built-in AI',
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
