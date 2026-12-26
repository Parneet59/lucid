// Changing the reading theme: the new colors spread out in a circle from the theme that was picked,
// or fade in when the change came from elsewhere (the system's dark setting, another tab).
// It uses a view transition: the browser keeps a picture of the old look and uncovers the new one,
// so even a very long article is recolored once, not on every frame.
import { reducedMotion } from './motion';

export interface Spot { x: number; y: number }

interface Swap { ready: Promise<void>; finished: Promise<void> }
type WithSwap = Document & { startViewTransition?: (update: () => void) => Swap };

const CSS = `
:root { view-transition-name: root !important; }
:root * { view-transition-name: none !important; } /* the page's own named parts stay under Reader View */
::view-transition { pointer-events: none !important; }
::view-transition-group(root), ::view-transition-old(root), ::view-transition-new(root) { animation: none !important; }
::view-transition-old(root), ::view-transition-new(root) { mix-blend-mode: normal !important; }
`;

export function swapTheme(apply: () => void, from?: Spot | null): void {
  const doc = document as WithSwap;
  if (!doc.startViewTransition || document.visibilityState !== 'visible') { apply(); return; }

  const style = document.createElement('style');
  style.textContent = CSS;
  document.documentElement.append(style);
  let applied = false;
  const once = () => { if (!applied) { applied = true; apply(); } };
  let swap: Swap;
  try { swap = doc.startViewTransition(once); } catch { style.remove(); once(); return; }
  swap.ready.then(() => {
    const el = document.documentElement;
    const still = reducedMotion();
    if (!from || still) {
      el.animate({ opacity: [0, 1] }, { duration: still ? 150 : 280, easing: 'ease-out', pseudoElement: '::view-transition-new(root)' });
      return;
    }
    const far = Math.hypot(Math.max(from.x, window.innerWidth - from.x), Math.max(from.y, window.innerHeight - from.y));
    el.animate({ clipPath: [`circle(0px at ${from.x}px ${from.y}px)`, `circle(${Math.ceil(far)}px at ${from.x}px ${from.y}px)`] },
      { duration: 620, easing: 'cubic-bezier(.45,.05,.2,1)', pseudoElement: '::view-transition-new(root)' });
  }).catch(() => { /* skipped: another change came first; the colors are applied all the same */ });
  void swap.finished.catch(() => {}).then(() => { once(); style.remove(); });
}
