// Single-letter shortcuts (M, and E, S, H and the rest on selected text) can be turned off in
// Settings > Accessibility, for people who speak to their computer: a word can land as a letter.
import { loadSettings, onSettingsChanged } from '../shared/settings';

let on = true;
void loadSettings().then((s) => { on = s.letterKeys; }).catch(() => {});
onSettingsChanged((s) => { on = s.letterKeys; });

export function letterKeysOn(): boolean { return on; }
