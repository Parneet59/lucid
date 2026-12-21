// A status line in Settings: icon + text, colored by type (see shared/tone.ts).
import { DEFAULT_ICON, TONE_ICONS, toneOf, type Tone, type ToneIcon } from '../shared/tone';

export function setStatus(el: HTMLElement, text: string, ok: boolean | Tone = true, icon?: ToneIcon): void {
  if (!text) { el.replaceChildren(); el.removeAttribute('data-tone'); el.className = ''; return; }
  const tone = toneOf(text, ok);
  el.dataset.tone = tone;
  el.className = `msg tone-${tone}`;
  const ico = document.createElement('span');
  ico.className = 'ico';
  const t = document.createElement('span');
  // Work in progress ("Testing…", "Downloading…"): the same bouncing dots and shimmer
  // as the AI card's "Thinking" (user, 2026-12-15).
  if (!icon && tone === 'info' && /…/.test(text)) {
    ico.classList.add('lucid-dots');
    ico.setAttribute('aria-hidden', 'true');
    ico.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));
    t.className = 'lucid-shimmer';
    t.textContent = text.replace(/…$/, '');
  } else {
    ico.innerHTML = TONE_ICONS[icon ?? DEFAULT_ICON[tone]]; // fixed markup
    t.textContent = text;
  }
  el.replaceChildren(ico, t);
}

// Something was just removed: say so, with a way back. Gone once another message shows.
export function setStatusUndo(el: HTMLElement, text: string, undo: () => void | Promise<void>, focus = false): void {
  setStatus(el, text, 'ok');
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'link undo';
  b.textContent = 'Undo';
  b.setAttribute('aria-label', `Undo: ${text}`);
  b.addEventListener('click', () => { b.disabled = true; void undo(); });
  el.append(b);
  if (focus) b.focus();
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
