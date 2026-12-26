import { loadSettings, type Settings } from './settings';

const SCRIPT_ID = 'lucid-auto-open';

export function originPattern(host: string): string {
  return `*://${host}/*`;
}

// A site and its www. twin count as one: people type nytimes.com, and its articles are on www.nytimes.com.
// Other subdomains (en.wikipedia.org) stand on their own.
export function siteHosts(host: string): string[] {
  if (host.startsWith('www.')) return [host, host.slice(4)];
  const parts = host.split('.');
  const site = parts.length === 2 || (parts.length === 3 && parts[2].length === 2 && /^(ac|co|com|edu|gov|net|org)$/.test(parts[1])); // bbc.com, bbc.co.uk
  return site && !/^[\d.]+$/.test(host) ? [host, `www.${host}`] : [host];
}

/** The listed site this address belongs to, if it opens in Reader View by itself. "*.substack.com" takes in every blog there. */
export function autoOpenRule(rules: Settings['siteRules'], host: string): string | undefined {
  const parts = host.split('.');
  const wider = parts.slice(0, -1).map((_, i) => `*.${parts.slice(i).join('.')}`);
  return [...siteHosts(host), ...wider].find((h) => rules[h]?.autoOpen);
}

// Home pages list articles rather than being one, so they never open by themselves (user, 2026-12-24):
// "/", "/index.html", "/en" or "/en-us/". An old blog's "/?p=123" is an article.
export function isHomePage(loc: { pathname: string; search: string }): boolean {
  if (/[?&](p|page_id|id|article|story)=/i.test(loc.search)) return false;
  return /^\/?([a-z]{2}([-_][a-z]{2})?\/?)?((index|home|default)(\.\w+)?\/?)?$/i.test(loc.pathname);
}

// A section's front page (bbc.com/news, medium.com/tag/writing) is a list too, though it can look readable.
// Pages that call themselves an article always count as one. On a wiki, only its articles do: not talk, user or
// special pages, an edit view or the main page.
export function isListPage(doc: Document, loc: { pathname: string; search: string }): boolean {
  if (isHomePage(loc)) return true;
  if (doc.body.classList.contains('mediawiki')) {
    const main = doc.querySelector<HTMLAnchorElement>('a.mw-logo, #p-logo a');
    return !doc.body.matches('.ns-0.action-view') || (!!main && main.pathname === loc.pathname);
  }
  const type = doc.querySelector('meta[property="og:type"]')?.getAttribute('content')?.toLowerCase();
  if (type === 'article') return false;
  if (type === 'profile') return true;
  const parts = loc.pathname.split('/').filter(Boolean);
  const isName = (p: string) => /^[a-z]+(-[a-z]+){0,2}$/i.test(p); // "world", "us-news"; not a headline or a number
  return parts.every(isName) && ((parts.length === 1 && !parts[0].includes('-'))
    || /^(archive|author|authors|categories|category|latest|news|search|section|sections|sport|tag|tags|topic|topics)$/i.test(parts[0]));
}

// May Lucid still run there? Chrome's own settings can take it back at any time.
export async function mayRunOn(host: string): Promise<boolean> {
  for (const h of siteHosts(host)) if (await chrome.permissions.contains({ origins: [originPattern(h)] })) return true;
  return false;
}

// Registers content.js (which auto-opens per the site rule) for every site with auto-open on whose permission we hold.
export async function syncAutoOpenScripts(): Promise<void> {
  const settings = await loadSettings();
  const wanted: string[] = [];
  for (const [host, rule] of Object.entries(settings.siteRules)) {
    if (!rule.autoOpen) continue;
    for (const pattern of siteHosts(host).map(originPattern)) {
      if (!wanted.includes(pattern) && await chrome.permissions.contains({ origins: [pattern] })) wanted.push(pattern);
    }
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
