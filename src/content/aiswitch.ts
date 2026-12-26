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
