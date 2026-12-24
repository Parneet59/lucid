// Reader View's own shortcuts (user, 2026-12-24): Alt+Shift and a letter, so they can't be typed by accident or
// said by voice control, and stay clear of screen readers' single letters. Chrome itself has Alt+Shift+A, B, I, N, P, R
// (its own reading mode) and T; Lucid's two shortcuts for any page are V and L (static/manifest.json). They only work while Reader View is open.
export type ReaderKey = 'help' | 'outline' | 'highlights' | 'appearance' | 'settings' | 'remove' | 'fullscreen' | 'listen' | 'next' | 'previous';
export const READER_KEYS: Record<ReaderKey, string> = {
  help: '/', outline: 'O', highlights: 'H', appearance: 'S', settings: 'G', remove: 'X', fullscreen: 'F', listen: 'E', next: 'J', previous: 'K',
};
export const isMac = /mac/i.test(navigator.platform);

/** The keys to press, for a list: ["Alt", "Shift", "O"], or the Mac's symbols. */
export const keysOf = (k: ReaderKey): string[] => [...(isMac ? ['⌥', '⇧'] : ['Alt', 'Shift']), READER_KEYS[k]];
/** The same as one word, for a tooltip. */
export const keyText = (k: ReaderKey): string => keysOf(k).join(isMac ? '' : '+');

export function readerKeyOf(e: KeyboardEvent): ReaderKey | null {
  if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.repeat) return null;
  // The letter as this keyboard has it. Option on a Mac, and Greek, Cyrillic and other keyboards, give another character: then by its place.
  const typed = e.key.toUpperCase();
  const key = /^[A-Z]$/.test(typed) ? typed : typed === '/' || typed === '?' || e.code === 'Slash' ? '/' : /^Key([A-Z])$/.exec(e.code)?.[1];
  return (Object.keys(READER_KEYS) as ReaderKey[]).find((k) => READER_KEYS[k] === key) ?? null;
}
