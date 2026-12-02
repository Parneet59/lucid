import { loadSettings } from './settings';

const SCRIPT_ID = 'lucid-auto-open';

export function originPattern(host: string): string {
  return `*://${host}/*`;
}

// Registers content.js (which auto-opens per the site rule) for every site with auto-open on whose permission we hold.
export async function syncAutoOpenScripts(): Promise<void> {
  const settings = await loadSettings();
  const wanted: string[] = [];
  for (const [host, rule] of Object.entries(settings.siteRules)) {
    if (!rule.autoOpen) continue;
    const pattern = originPattern(host);
    if (await chrome.permissions.contains({ origins: [pattern] })) wanted.push(pattern);
  }
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] }).catch(() => {});
  if (wanted.length) {
    const script = { id: SCRIPT_ID, matches: wanted, js: ['content.js'], runAt: 'document_idle' as const };
    // Another page may have registered it a moment ago: then update it instead.
    try { await chrome.scripting.registerContentScripts([script]); } catch { await chrome.scripting.updateContentScripts([script]).catch(() => {}); }
  }
}

// "Show the dock on every site": runs content.js everywhere (needs all-sites permission).
const DOCK_ID = 'lucid-dock-everywhere';
export const ALL_SITES = '*://*/*';

export async function isDockEverywhere(): Promise<boolean> {
  return (await chrome.scripting.getRegisteredContentScripts({ ids: [DOCK_ID] })).length > 0;
}

export async function setDockEverywhere(on: boolean): Promise<void> {
  if ((await isDockEverywhere()) === on) return;
  if (on) {
    await chrome.scripting.registerContentScripts([
      { id: DOCK_ID, matches: [ALL_SITES], js: ['content.js'], runAt: 'document_idle', allFrames: false },
    ]);
  } else {
    await chrome.scripting.unregisterContentScripts({ ids: [DOCK_ID] });
  }
}
