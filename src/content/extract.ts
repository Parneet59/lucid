import { Readability, isProbablyReaderable } from '@mozilla/readability';
import { prepareImages, restoreImages } from './images';
import { prepareBlocks } from './blocks';
import { KEEP_EMBEDS, prepareEmbeds } from './embeds';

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
  prepareBlocks(doc, clone); // first: it pairs every element of the page with its copy
  const keep = prepareImages(doc, clone);
  prepareEmbeds(doc, clone); // after prepareImages: it pairs page and clone images by position
  // Wikipedia's (MediaWiki's) "[edit]" links beside headings aren't part of the article (user, 2026-12-22).
  clone.querySelectorAll('.mw-editsection, .editsection').forEach((x) => x.remove());
  const parsed = new Readability(clone, { keepClasses: false, allowedVideoRegex: KEEP_EMBEDS }).parse();
  if (!parsed || !parsed.content || (parsed.textContent ?? '').trim().length < 200) return null;
  const text = parsed.textContent ?? '';
  return {
    title: cleanTitle(parsed.title || doc.title, doc),
    byline: cleanByline(parsed.byline),
    siteName: parsed.siteName ?? null,
    contentHtml: dropEmptyLists(restoreImages(parsed.content, keep), doc.location?.href ?? ''),
    length: parsed.length ?? 0,
    published: publishedDate(parsed.publishedTime, doc),
    words: (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length,
    lang: parsed.lang ?? doc.documentElement.lang ?? null,
  };
}

// Some pages have a list with no words in it: a tick-mark table of contents
// down the margin, icon-only share links, decorative dots. In reading view these
// came out as an empty numbered list (1. 2. 3. ...). Lists of in-page section
// links are dropped too: reading view has its own Outline.
const MEDIA = 'img, picture, video, svg, iframe, canvas, math, figure';
function dropEmptyLists(html: string, pageUrl: string): string {
  const page = pageUrl.split('#')[0];
  // Readability makes links absolute, so an in-page link is "#x" or this page's URL + "#x".
  const inPage = (href: string) => href.startsWith('#') || (!!page && href.includes('#') && href.split('#')[0] === page);
  const doc = new DOMParser().parseFromString(`<div id="lucid-x">${html}</div>`, 'text/html');
  const root = doc.getElementById('lucid-x')!;
  const text = (el: Element) => (el.textContent ?? '').replace(/[\s\u00a0\u200b]+/g, '');
  let changed = false;
  for (const nav of [...root.querySelectorAll('nav')]) { nav.remove(); changed = true; }
  // A control's label whose control was dropped (scripts don't run here) is just a stray word.
  for (const label of [...root.querySelectorAll('label')]) {
    if (!label.querySelector('input, select, textarea, button, meter, progress')) { label.remove(); changed = true; }
  }
  // Embeds keep the shape they had on the page (an iframe otherwise shrinks to 150px tall).
  for (const f of [...root.querySelectorAll<HTMLElement>('iframe, embed, object')]) {
    const w = Number(f.getAttribute('width')), hh = Number(f.getAttribute('height'));
    const ratio = f.getAttribute('data-lucid-ratio') ?? (w && hh ? `${w} / ${hh}` : '16 / 9');
    f.setAttribute('style', `aspect-ratio: ${ratio}; width: 100%; height: auto; border: 0;`);
    f.setAttribute('loading', 'lazy');
    changed = true;
  }
  // Innermost lists first, so an outer list left empty is caught too.
  for (const list of [...root.querySelectorAll('ul, ol')].reverse()) {
    if (!list.isConnected) continue;
    for (const li of [...list.children]) {
      if (li.tagName === 'LI' && !text(li) && !li.querySelector(MEDIA)) { li.remove(); changed = true; }
    }
    const items = [...list.children].filter((c) => c.tagName === 'LI');
    const toc = items.length >= 3 && items.every((li) => {
      const links = [...li.querySelectorAll('a')];
      return links.length > 0 && links.every((a) => inPage(a.getAttribute('href') ?? ''))
        && text(li) === links.map(text).join('');
    });
    if (!items.length || toc) { list.remove(); changed = true; }
  }
  return changed ? root.innerHTML : html;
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
export function cleanTitle(title: string, doc: Document): string {
  for (const h1 of doc.querySelectorAll('h1')) {
    const text = (h1.textContent ?? '').trim().replace(/\s+/g, ' ');
    if (text.length >= 8 && title.includes(text)) return text;
  }
  return title;
}
