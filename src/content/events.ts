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
