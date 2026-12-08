// A status line in Settings: icon + text, coloured by type (see shared/tone.ts).
import { DEFAULT_ICON, TONE_ICONS, toneOf, type Tone, type ToneIcon } from '../shared/tone';

export function setStatus(el: HTMLElement, text: string, ok: boolean | Tone = true, icon?: ToneIcon): void {
  if (!text) { el.replaceChildren(); el.removeAttribute('data-tone'); el.className = ''; return; }
  const tone = toneOf(text, ok);
  el.dataset.tone = tone;
  el.className = `msg tone-${tone}`;
  const ico = document.createElement('span');
  ico.className = 'ico';
  ico.innerHTML = TONE_ICONS[icon ?? (tone === 'info' && /…/.test(text) ? 'progress' : DEFAULT_ICON[tone])]; // fixed markup
  const t = document.createElement('span');
  t.textContent = text;
  el.replaceChildren(ico, t);
}

// Same look for a line built from parts (bold names and so on).
export function setStatusParts(el: HTMLElement, tone: Tone, icon: ToneIcon, parts: (string | Node)[]): void {
  el.dataset.tone = tone;
  el.className = `current msg tone-${tone}`;
  const ico = document.createElement('span');
  ico.className = 'ico';
  ico.innerHTML = TONE_ICONS[icon];
  const t = document.createElement('span');
  t.append(...parts);
  el.replaceChildren(ico, t);
}
