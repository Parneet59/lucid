// What reading view shows besides the text (Reading settings → Content).
// The outline's own open/closed state lives with the side panel ('sideOpen').

export interface ReadingContent { images: boolean; videos: boolean; links: boolean }
export const DEFAULT_CONTENT: ReadingContent = { images: true, videos: true, links: true };

// Links, as one choice (user, 2026-12-24). Kept as the two values it replaced, `links` here and
// `underlineLinks` in Settings, so what a reader had chosen still holds.
export type LinkStyle = 'hidden' | 'color' | 'underline';
export const LINK_STYLES: [LinkStyle, string][] = [['hidden', 'Hidden'], ['color', 'Color only'], ['underline', 'Underlined']];
export const linkStyle = (links: boolean, underline: boolean): LinkStyle => (!links ? 'hidden' : underline ? 'underline' : 'color');

const KEY = 'readingContent';

export async function loadContent(): Promise<ReadingContent> {
  const got = (await chrome.storage.local.get(KEY))[KEY] as Partial<ReadingContent> | undefined;
  return normalizeContent(got);
}

function normalizeContent(c: Partial<ReadingContent> | undefined): ReadingContent {
  return { images: c?.images !== false, videos: c?.videos !== false, links: c?.links !== false };
}

// One save at a time: two switches flipped together would each save over the other's choice.
let saving: Promise<unknown> = Promise.resolve();
export function saveContent(patch: Partial<ReadingContent>): Promise<ReadingContent> {
  const run = saving.then(async () => {
    const next = { ...(await loadContent()), ...patch };
    await chrome.storage.local.set({ [KEY]: next });
    return next;
  });
  saving = run.catch(() => undefined);
  return run;
}

export function onContentChanged(fn: (c: ReadingContent) => void): () => void {
  const l = (c: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && c[KEY]) fn(normalizeContent(c[KEY].newValue as Partial<ReadingContent>));
  };
  chrome.storage.onChanged.addListener(l);
  return () => chrome.storage.onChanged.removeListener(l);
}
