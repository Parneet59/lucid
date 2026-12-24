// Tiny in-script pub-sub so the dock hears about reading view / ruler changes
// made elsewhere (shortcuts, popup, Esc) without the page seeing anything.
type Listener = () => void;
const listeners = new Set<Listener>();

export function onUiChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function uiChanged(): void {
  for (const fn of listeners) fn();
}

// A place in the article is about to be scrolled to (a highlight, a footnote): if it was taken out, it comes back first (remove.ts).
let show: ((el: Element) => void) | null = null;
export function onBeforeShow(fn: ((el: Element) => void) | null): void { show = fn; }
export function beforeShow(el: Element): void { show?.(el); }

// Only one popup open at a time: whoever opens one says so, and the others
// (the dock's menus and panels, the full text panel, selection cards) close.
export type PopupOwner = 'dock' | 'text' | 'card' | 'reading';
const popupListeners = new Set<(who: PopupOwner) => void>();

export function onPopupOpened(fn: (who: PopupOwner) => void): () => void {
  popupListeners.add(fn);
  return () => popupListeners.delete(fn);
}

export function popupOpened(who: PopupOwner): void {
  for (const fn of popupListeners) fn(who);
}
