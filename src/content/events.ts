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
