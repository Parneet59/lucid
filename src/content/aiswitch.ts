import { loadSettings, onSettingsChanged } from '../shared/settings';

// The "AI tools" switch (popup and Settings). Off hides every AI action in the page:
// Explain/Define, Simplify/Summarize, Ask, Translate and the article Summary.
let on = true;
const subs = new Set<(on: boolean) => void>();

void loadSettings().then((s) => set(s.aiTools));
onSettingsChanged((s) => set(s.aiTools));

function set(v: boolean): void {
  if (v === on) return;
  on = v;
  for (const cb of subs) cb(on);
}

export function aiOn(): boolean { return on; }

// Called with the new value whenever the switch changes. Returns an unsubscribe.
export function onAiChange(cb: (on: boolean) => void): () => void {
  subs.add(cb);
  return () => subs.delete(cb);
}

// The one-time hint in reading view, "Select any text to explain, simplify or translate".
// Gone for good once dismissed or once the selection toolbar has appeared.
const HINT_KEY = 'aiHintSeen';
let hintSeen: boolean | null = null;
const hintSubs = new Set<() => void>();

export async function aiHintSeen(): Promise<boolean> {
  if (hintSeen === null) hintSeen = (await chrome.storage.local.get(HINT_KEY))[HINT_KEY] === true;
  return hintSeen;
}

export function markAiHintSeen(): void {
  if (hintSeen) return;
  hintSeen = true;
  void chrome.storage.local.set({ [HINT_KEY]: true });
  for (const cb of hintSubs) cb();
}

export function onAiHintSeen(cb: () => void): () => void {
  hintSubs.add(cb);
  return () => hintSubs.delete(cb);
}
