// A short message with a type: icon, text, and an optional action (Retry, Open Settings).
import { DEFAULT_ICON, TONE_ICONS, type Tone, type ToneIcon } from '../shared/tone';
import { h } from './dom';

export function toneIcon(name: ToneIcon): HTMLElement {
  const el = h('span', { class: 'lucid-ico' });
  el.innerHTML = TONE_ICONS[name]; // fixed markup, never page text
  return el;
}

export function msg(tone: Tone, text: string, ...actions: Node[]): HTMLElement {
  return h('div', { class: `lucid-msg lucid-tone-${tone}`, 'data-tone': tone, role: tone === 'err' ? 'alert' : 'status' },
    toneIcon(DEFAULT_ICON[tone]), h('span', { class: 'lucid-msg-text' }, text),
    ...(actions.length ? [h('span', { class: 'lucid-msg-actions' }, ...actions)] : []));
}

// The one "AI is working" look (user, 2026-12-15): three bouncing dots, then the label
// with a light band sweeping across it. Used for every AI generating state.
export function thinking(label = 'Thinking'): HTMLElement {
  return h('span', { class: 'lucid-loading', role: 'status' },
    h('span', { class: 'lucid-dots', 'aria-hidden': 'true' }, h('i', {}), h('i', {}), h('i', {})),
    h('span', { class: 'lucid-shimmer' }, label));
}
