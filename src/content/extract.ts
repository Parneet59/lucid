import { Readability, isProbablyReaderable } from '@mozilla/readability';
import { prepareImages, restoreImages } from './images';

export interface Article {
  title: string;
  byline: string | null;
  siteName: string | null;
  contentHtml: string;
  length: number;
  published: Date | null;
  words: number;
  lang: string | null;
}

// Runs Readability on a clone so the live page is never modified.
export function extractArticle(doc: Document = document): Article | null {
  const clone = doc.cloneNode(true) as Document;
  const keep = prepareImages(doc, clone);
  const parsed = new Readability(clone, { keepClasses: false }).parse();
  if (!parsed || !parsed.content || (parsed.textContent ?? '').trim().length < 200) return null;
  const text = parsed.textContent ?? '';
  return {
    title: cleanTitle(parsed.title || doc.title, doc),
    byline: cleanByline(parsed.byline),
    siteName: parsed.siteName ?? null,
    contentHtml: restoreImages(parsed.content, keep),
    length: parsed.length ?? 0,
    published: publishedDate(parsed.publishedTime, doc),
    words: (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length,
    lang: parsed.lang ?? doc.documentElement.lang ?? null,
  };
}

export function looksReadable(doc: Document = document): boolean {
  return isProbablyReaderable(doc);
}

function cleanByline(b: string | null | undefined): string | null {
  const t = (b ?? '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 100) return null;
  return t.replace(/^by\s+/i, '');
}

function publishedDate(fromReadability: string | null | undefined, doc: Document): Date | null {
  const candidates = [
    fromReadability,
    doc.querySelector('meta[property="article:published_time"]')?.getAttribute('content'),
    doc.querySelector('meta[itemprop="datePublished"]')?.getAttribute('content'),
    doc.querySelector('meta[name="date"], meta[name="pubdate"], meta[name="publish-date"], meta[name="dc.date"]')?.getAttribute('content'),
    doc.querySelector('[itemprop="datePublished"]')?.getAttribute('datetime'),
    doc.querySelector('article time[datetime], main time[datetime]')?.getAttribute('datetime'),
  ];
  for (const c of candidates) {
    if (!c) continue;
    const d = new Date(c);
    if (!isNaN(d.getTime()) && d.getFullYear() > 1990 && d.getTime() < Date.now() + 864e5) return d;
  }
  return null;
}

// Page titles often carry a site suffix ("Story | Site"). Prefer the page's own
// <h1> when the title contains it.
function cleanTitle(title: string, doc: Document): string {
  for (const h1 of doc.querySelectorAll('h1')) {
    const text = (h1.textContent ?? '').trim().replace(/\s+/g, ' ');
    if (text.length >= 8 && title.includes(text)) return text;
  }
  return title;
}
