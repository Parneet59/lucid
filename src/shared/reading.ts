// What reading view shows besides the text (Reading settings → Content).
// The outline's own open/closed state lives with the side panel ('sideOpen').

export interface ReadingContent { images: boolean; videos: boolean; links: boolean }
export const DEFAULT_CONTENT: ReadingContent = { images: true, videos: true, links: true };

const KEY = 'readingContent';

export async function loadContent(): Promise<ReadingContent> {
  const got = (await chrome.storage.local.get(KEY))[KEY] as Partial<ReadingContent> | undefined;
  return normalizeContent(got);
}

function normalizeContent(c: Partial<ReadingContent> | undefined): ReadingContent {
  return { images: c?.images !== false, videos: c?.videos !== false, links: c?.links !== false };
}

export async function saveContent(patch: Partial<ReadingContent>): Promise<ReadingContent> {
  const next = { ...(await loadContent()), ...patch };
  await chrome.storage.local.set({ [KEY]: next });
  return next;
}

export function onContentChanged(fn: (c: ReadingContent) => void): () => void {
  const l = (c: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && c[KEY]) fn(normalizeContent(c[KEY].newValue as Partial<ReadingContent>));
  };
  chrome.storage.onChanged.addListener(l);
  return () => chrome.storage.onChanged.removeListener(l);
}
