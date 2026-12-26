import { ICONS } from './icons';
// "Pick up where you left off?" A slim bar in the article's flow, just above
// the headline, in reading view and on the page itself. It covers nothing and
// scrolls away with the page. Leaving early is normal, so it says nothing about
// progress or time: it only offers the spot. "Jump to it" goes there; × means
// "start from the top" and forgets the spot. Scrolling past it removes it
// (keeping the spot) without moving the text you're reading.
import { h, iconNode } from './dom';

export const RESUME_BAR_CSS = `
.lucid-resume {
  display: flex; align-items: center; gap: 10px; box-sizing: border-box; max-width: 100%;
  margin: 0 0 20px; padding: 6px 6px 6px 14px; border-radius: 16px; corner-shape: squircle; border: 0;
  /* A light tint of the accent (user, 2026-12-13), mixed with transparency so it sits on any theme's background. */
  font: 13px/1.4 var(--ui-font); color: var(--fg); background: color-mix(in srgb, var(--accent) 10%, transparent);
}
.lucid-resume-txt { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lucid-resume-q { color: var(--muted); margin-left: 6px; }
.lucid-resume button {
  flex: none; font: inherit; cursor: pointer; border: 0; background: transparent; border-radius: 13px; corner-shape: squircle;
}
.lucid-resume .lucid-resume-go { color: var(--accent); font-weight: 600; padding: 4px 8px; }
.lucid-resume .lucid-resume-go:hover { background: color-mix(in srgb, var(--accent) 14%, transparent); }
.lucid-resume .lucid-resume-x { width: 26px; height: 26px; color: var(--muted); font-size: 17px; line-height: 1; padding: 0; }
.lucid-resume .lucid-resume-x:hover { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--fg); }
.lucid-resume .lucid-resume-x { display: inline-grid; place-items: center; }
.lucid-resume .lucid-resume-x svg { width: 16px; height: 16px; }
`;

// The first ~8 words of the saved paragraph, as a reminder of where it is.
export function firstWords(text: string, n = 8): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  return `“${words.slice(0, n).join(' ')}${words.length > n ? '…' : ''}”`;
}

export function resumeBar(text: string, onJump: () => void, onDismiss: () => void): HTMLElement {
  const quote = firstWords(text);
  const bar = h('div', { class: 'lucid-resume', role: 'region', 'aria-label': 'Pick up where you left off' },
    h('span', { class: 'lucid-resume-txt' },
      'Pick up where you left off?',
      ...(quote ? [h('span', { class: 'lucid-resume-q' }, quote)] : []),
    ),
    h('button', { type: 'button', class: 'lucid-resume-go', onclick: onJump }, 'Jump to it'),
    h('button', { type: 'button', class: 'lucid-resume-x', 'aria-label': 'Dismiss', title: 'Dismiss', onclick: onDismiss }, iconNode(ICONS.close)),
  );
  return bar;
}

// Removes `el` once it has scrolled out of view above `topOf()`, and takes its
// height off the scroll position so the text under the reader doesn't jump.
// Returns a function that stops watching.
export function removeWhenScrolledPast(
  el: HTMLElement,
  target: HTMLElement | Window,
  topOf: () => number,
  scrollBy: (dy: number) => void,
  onRemoved: () => void,
): () => void {
  const onScroll = () => {
    if (!el.isConnected) return stop();
    const r = el.getBoundingClientRect();
    if (r.bottom >= topOf()) return;
    const cs = getComputedStyle(el);
    const height = r.height + parseFloat(cs.marginTop || '0') + parseFloat(cs.marginBottom || '0');
    el.remove();
    scrollBy(-height);
    stop();
    onRemoved();
  };
  const stop = () => target.removeEventListener('scroll', onScroll);
  target.addEventListener('scroll', onScroll, { passive: true });
  return stop;
}
