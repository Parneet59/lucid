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
