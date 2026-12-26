// Every link to Settings on a page opens it as a window over that page, never a new tab (user, 2026-12-26).
// If the window can't open there, Settings opens in a tab, so the link always leads somewhere.
import { isSettingsOpen, openSettingsWindow } from './dock';

export function openSettings(pane: 'ai' | 'voice', back?: HTMLElement | null): void {
  void openSettingsWindow(pane, back).catch(() => {}).then(() => {
    if (!isSettingsOpen()) void chrome.runtime.sendMessage({ type: 'lucid:openOptions', pane });
  });
}
