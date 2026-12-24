import { loadSettings, onSettingsChanged, type Settings } from '../shared/settings';

// Keyboard shortcuts: shows the keys that really work here. Chrome lets the reader change
// or clear the two extension shortcuts, AI tools can be off, and so can the single letters.
export async function initShortcuts(): Promise<void> {
  document.getElementById('shortcut-edit')!.addEventListener('click', () => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));
  document.getElementById('letters-go')!.addEventListener('click', () => {
    document.getElementById('t-a11y')!.click();
    document.getElementById('a-letters')!.focus();
  });
  const pane = document.getElementById('pane-shortcuts')!;
  const render = (s: Settings) => {
    pane.classList.toggle('letters-off', !s.letterKeys);
    document.getElementById('letters-state')!.textContent = `Single-letter shortcuts are ${s.letterKeys ? 'on' : 'off'}.`;
    for (const row of pane.querySelectorAll<HTMLElement>('[data-ai]')) row.hidden = !s.aiTools;
  };
  onSettingsChanged(render);
  render(await loadSettings());
  await showCommands();
  // Back from Chrome's shortcuts page.
  window.addEventListener('focus', () => void showCommands());
}

async function showCommands(): Promise<void> {
  for (const c of await chrome.commands.getAll()) {
    const cell = document.querySelector<HTMLElement>(`[data-command="${c.name}"]`);
    if (!cell) continue;
    // "Alt+Shift+R", or "\u2325\u21e7R" on a Mac.
    const keys = !c.shortcut ? [] : c.shortcut.includes('+') ? c.shortcut.split('+') : c.shortcut.match(/[\u2303\u2325\u21e7\u2318]|[^\u2303\u2325\u21e7\u2318]+/g) ?? [];
    cell.replaceChildren(...(keys.length ? keys.flatMap((k, i) => [...(i ? [' '] : []), Object.assign(document.createElement('kbd'), { textContent: k })]) : ['Not set']));
  }
}
