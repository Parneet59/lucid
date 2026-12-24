import { loadSettings, onSettingsChanged, type Settings } from '../shared/settings';
import { isMac, keysOf } from '../shared/readerkeys';

// Keyboard shortcuts, grouped by what you're doing (user's reference, 2026-12-24). It lists the keys that really work
// here: Chrome lets the reader change or clear the two for any page, AI tools can be off, and so can the single letters.
interface Shortcut {
  does: string;
  keys?: string[];
  letter?: string;   // a single letter that does it (on its own, or as well as keys)
  command?: string;  // set by Chrome: works on any page
  ai?: boolean;
}
const mod = isMac ? '⌘' : 'Ctrl';
const GROUPS: { name: string; letters?: boolean; list: Shortcut[] }[] = [
  { name: 'Open and close', list: [
    { does: 'Open or close Reader View', command: 'toggle-reader' },
    { does: "Close what's open, then Reader View", keys: ['Esc'] },
    { does: 'Show keyboard shortcuts', keys: keysOf('help') },
  ] },
  { name: 'Read', list: [
    { does: 'Outline', keys: keysOf('outline'), letter: 'M' },
    { does: 'Highlights and notes', keys: keysOf('highlights') },
    { does: 'Appearance', keys: keysOf('appearance') },
    { does: 'Reading guide on or off', command: 'toggle-ruler' },
    { does: 'Reading settings', keys: keysOf('settings') },
    { does: 'Remove distractions', keys: keysOf('remove') },
    { does: 'Full screen', keys: keysOf('fullscreen') },
    { does: 'Print or save as PDF', keys: [mod, 'P'] },
  ] },
  { name: 'Listen', list: [
    { does: 'Read aloud, pause or resume', keys: keysOf('listen') },
    { does: 'Next paragraph', keys: keysOf('next') },
    { does: 'Previous paragraph', keys: keysOf('previous') },
  ] },
  { name: 'With text selected', letters: true, list: [
    { does: 'Highlight', letter: 'H' },
    { does: 'Add or edit a note on a highlight', letter: 'N' },
    { does: 'Read aloud from here', letter: 'L' },
    { does: 'Explain, or define a single word', letter: 'E', ai: true },
    { does: 'Simplify', letter: 'S', ai: true },
    { does: 'Summarize a long selection', letter: 'U', ai: true },
    { does: 'Ask a question', letter: 'A', ai: true },
    { does: 'Translate', letter: 'T', ai: true },
  ] },
  { name: 'Write a note', list: [{ does: 'Save the note', keys: [mod, 'Enter'] }] },
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

export async function initShortcuts(): Promise<void> {
  const list = document.getElementById('keys-list')!, none = document.getElementById('keys-none')!;
  const find = document.getElementById('keys-find') as HTMLInputElement;
  document.getElementById('shortcut-edit')!.addEventListener('click', () => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));
  let settings = await loadSettings();
  let commands = await assigned();

  const render = () => {
    const words = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    list.replaceChildren(...GROUPS.flatMap((g) => {
      const rows = g.list.filter((s) => settings.aiTools || !s.ai).map((s) => ({ s, keys: s.command ? commands.get(s.command) ?? [] : s.keys ?? [] }))
        .filter(({ s, keys }) => { const text = [g.name, s.does, ...keys, s.letter ?? ''].join(' ').toLowerCase(); return words.every((w) => text.includes(w)); });
      if (!rows.length) return [];
      shown += rows.length;
      const dl = el('dl', { className: 'keys' }, ...rows.map(({ s, keys }) => row(s, keys, settings)));
      return [el('h3', { className: 'group' }, g.name), ...(g.letters ? [lettersNote(settings)] : []), dl];
    }));
    const text = shown ? '' : `No shortcuts match “${find.value.trim()}”.`;
    if (none.textContent !== text) none.textContent = text;
  };
  find.addEventListener('input', render);
  // Esc clears the search first; the next one closes Settings.
  find.addEventListener('keydown', (e) => { if (e.key === 'Escape' && find.value) { e.preventDefault(); find.value = ''; render(); } });
  onSettingsChanged((s) => { settings = s; render(); });
  // Back from Chrome's shortcuts page.
  window.addEventListener('focus', () => void assigned().then((c) => { if (JSON.stringify([...c]) !== JSON.stringify([...commands])) { commands = c; render(); } }));
  render();
}

function row(s: Shortcut, keys: string[], settings: Settings): HTMLElement {
  const caps = (ks: string[]) => ks.map((k) => el('kbd', {}, k));
  const letter = s.letter ? el('span', { className: settings.letterKeys ? '' : 'off' }, ...caps([s.letter])) : null;
  const both = keys.length && letter ? [el('span', { className: 'or' }, 'or')] : [];
  return el('div', {},
    el('dt', {}, s.does, ...(s.command ? [el('span', { className: 'any' }, 'Any page')] : [])),
    el('dd', {}, ...(s.command && !keys.length ? ['Not set'] : caps(keys)), ...both, ...(letter ? [letter] : [])));
}

function lettersNote(settings: Settings): HTMLElement {
  const go = el('button', { type: 'button', className: 'link' }, settings.letterKeys ? 'Turn them off in Accessibility' : 'Turn them on in Accessibility');
  go.addEventListener('click', () => { document.getElementById('t-a11y')!.click(); document.getElementById('a-letters')!.focus(); });
  return el('p', { className: 'note' }, settings.letterKeys ? "Also on the original page, while Lucid's toolbar is over the text. " : 'Single-letter shortcuts are off. ', go);
}

// "Alt+Shift+V", or "⌥⇧V" on a Mac.
async function assigned(): Promise<Map<string, string[]>> {
  const all = await chrome.commands.getAll();
  return new Map(all.map((c) => [c.name ?? '', !c.shortcut ? [] : c.shortcut.includes('+') ? c.shortcut.split('+') : c.shortcut.match(/[⌃⌥⇧⌘]|[^⌃⌥⇧⌘]+/g) ?? []]));
}
