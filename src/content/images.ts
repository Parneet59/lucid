// Keeps the article's own images (photos, diagrams, figures and their captions)
// in reading view, and leaves out ads, avatars, logos, icons and tracking pixels.
//
// Readability already keeps many images, but it drops some that matter: lazy
// images it can't resolve, <picture> sources, and image blocks it judges
// "shady" (few words, a class like "media"). So before it runs we fix sources
// from what the live page actually loaded, drop the junk, and wrap real
// images in <figure>; afterwards we put back any real image it still dropped,
// next to the paragraph it sat beside on the page.

const BLOCK = 'p, li, blockquote, h2, h3, h4, h5, h6, pre, dd';
const SKIP = 'nav, header, footer, aside, [role="navigation"], [role="complementary"]';
const JUNK_IMG = /avatar|gravatar|profile-?(pic|photo|img)|author|byline|logo|icon|sprite|badge|emoji|spinner|loader|pixel|tracking|beacon|1x1|spacer|blank\.gif|doubleclick|googlesyndication|adservice|adserver|\bads?\b|advert|sponsor|promo|share|social|newsletter|outbrain|taboola/i;
const JUNK_AREA = /\bads?\b|advert|sponsor|promo|share|social|newsletter|related|recommend|outbrain|taboola|comment|author|byline|avatar/i;
const LAZY_SRC = ['data-src', 'data-lazy-src', 'data-original', 'data-url', 'data-hi-res-src', 'data-full-src', 'data-lazy'];
const LAZY_SRCSET = ['data-srcset', 'data-lazy-srcset'];
const MARK = 'data-lucid-img';

interface Keep {
  id: string;
  src: string;
  alt: string;
  caption: string;
  prev: string | null; // start of the paragraph before it on the page
  next: string | null; // start of the paragraph after it
  lead: boolean;       // before the article text (a lead image)
}

const textOf = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const snip = (el: Element) => textOf(el).slice(0, 60);
const usable = (src: string | null | undefined) => !!src && !/^data:image\/(gif|png);base64,.{0,200}$/.test(src) && !/^about:|^javascript:/i.test(src);

function lazySrc(img: Element): string | null {
  for (const a of LAZY_SRC) {
    const v = img.getAttribute(a);
    if (v && /^(https?:|\/|\.\.?\/|[\w-]+\/)/.test(v.trim())) return v.trim();
  }
  for (const a of LAZY_SRCSET) {
    const v = img.getAttribute(a);
    if (v) return v.split(',')[0].trim().split(/\s+/)[0];
  }
  const source = img.parentElement?.tagName === 'PICTURE' ? img.parentElement.querySelector('source[srcset], source[data-srcset]') : null;
  const set = source?.getAttribute('srcset') ?? source?.getAttribute('data-srcset');
  return set ? set.split(',')[0].trim().split(/\s+/)[0] : null;
}

function junkArea(img: Element): boolean {
  let el: Element | null = img.parentElement;
  for (let depth = 0; el && depth < 5; depth++, el = el.parentElement) {
    if (el.tagName === 'ARTICLE' || el.tagName === 'MAIN' || el.tagName === 'BODY') break;
    if (JUNK_AREA.test(`${el.getAttribute('class') ?? ''} ${el.id}`)) return true;
  }
  return !!img.closest(SKIP);
}

function classify(live: HTMLImageElement): 'junk' | 'keep' | 'unsure' {
  const names = `${live.getAttribute('class') ?? ''} ${live.id} ${live.alt} ${live.getAttribute('src') ?? ''}`;
  if (JUNK_IMG.test(names) || junkArea(live)) return 'junk';
  const r = live.getBoundingClientRect();
  const loaded = live.complete && live.naturalWidth > 0;
  const w = Math.max(r.width, loaded ? live.naturalWidth : 0, Number(live.getAttribute('width')) || 0);
  const h = Math.max(r.height, loaded ? live.naturalHeight : 0, Number(live.getAttribute('height')) || 0);
  if (loaded && (live.naturalWidth <= 2 || live.naturalHeight <= 2)) return 'junk'; // tracking pixel
  if (w && h && w < 64 && h < 64) return 'junk'; // icon
  if (w >= 140 && h >= 80) return 'keep';
  if (!loaded && lazySrc(live)) return 'keep'; // lazy image not loaded yet: assume content
  return 'unsure';
}

// Fixes the clone in place before Readability runs; returns the images to
// put back if Readability drops them anyway.
export function prepareImages(live: Document, clone: Document): Keep[] {
  const liveImgs = [...live.querySelectorAll('img')];
  const cloneImgs = [...clone.querySelectorAll('img')];
  if (liveImgs.length !== cloneImgs.length) return [];
  const blocks = [...live.querySelectorAll<HTMLElement>(BLOCK)].filter((b) => !b.closest(SKIP) && textOf(b).length >= 30 && !b.querySelector(BLOCK));
  const h1 = live.querySelector('h1');
  const keep: Keep[] = [];

  liveImgs.forEach((img, i) => {
    const c = cloneImgs[i];
    const kind = classify(img);
    if (kind === 'junk') {
      const pic = c.parentElement?.tagName === 'PICTURE' ? c.parentElement : null;
      (pic ?? c).remove();
      return;
    }
    // Use the image the page actually loaded (resolves lazy and <picture>).
    const current = img.currentSrc || img.src;
    const src = img.complete && img.naturalWidth > 2 && usable(current) ? current : (lazySrc(img) ?? (usable(c.getAttribute('src')) ? c.getAttribute('src') : null));
    if (!src) return;
    c.setAttribute('src', src);
    c.removeAttribute('srcset');
    c.removeAttribute('sizes');
    c.removeAttribute('loading');
    const pic = c.parentElement?.tagName === 'PICTURE' ? c.parentElement : null;
    if (pic) pic.replaceWith(c);
    if (kind !== 'keep') return;

    const id = String(i);
    c.setAttribute(MARK, id);
    // A figure keeps Readability from judging the image block as clutter.
    if (!c.closest('figure')) {
      const link = c.parentElement?.tagName === 'A' && c.parentElement.children.length === 1 ? c.parentElement : null;
      const outer = link ?? c;
      const fig = clone.createElement('figure');
      outer.replaceWith(fig);
      fig.append(outer);
    }
    // "media" in a class name counts against a block in Readability's scoring.
    for (let el = c.parentElement, d = 0; el && d < 4; el = el.parentElement, d++) {
      if (/media/i.test(el.getAttribute('class') ?? '')) el.removeAttribute('class');
    }

    const fig = img.closest('figure');
    const caption = fig?.querySelector('figcaption') ? textOf(fig.querySelector('figcaption')!) : '';
    let prev: HTMLElement | null = null;
    let next: HTMLElement | null = null;
    for (const b of blocks) {
      if (b.contains(img)) continue;
      if (b.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING) prev = b;
      else { next = b; break; }
    }
    const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    // Before any article text, or between the headline and the first paragraph.
    const lead = !prev || (!!h1 && follows(prev, h1) && follows(h1, img));
    keep.push({ id, src, alt: img.alt, caption, prev: prev ? snip(prev) : null, next: next ? snip(next) : null, lead });
  });
  return keep;
}

// Puts back real images Readability dropped, then tidies up.
export function restoreImages(html: string, keep: Keep[]): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const body = doc.body;
  const present = new Set([...body.querySelectorAll(`[${MARK}]`)].map((el) => el.getAttribute(MARK)));
  const outBlocks = () => [...body.querySelectorAll<HTMLElement>(BLOCK)].filter((b) => !b.querySelector(BLOCK));
  const find = (t: string | null) => (t ? outBlocks().find((b) => snip(b) === t) ?? null : null);

  const lastAfter = new Map<Element, Element>(); // keeps several images after one paragraph in order
  for (const k of keep) {
    if (present.has(k.id)) continue;
    const fig = doc.createElement('figure');
    const img = doc.createElement('img');
    img.setAttribute('src', k.src);
    img.setAttribute('alt', k.alt);
    fig.append(img);
    if (k.caption) fig.append(Object.assign(doc.createElement('figcaption'), { textContent: k.caption }));
    const after = find(k.prev);
    const before = find(k.next);
    if (after && before) {
      // Sits between two paragraphs of the article.
      const anchor = after.closest('ul, ol, blockquote') ?? after;
      (lastAfter.get(anchor) ?? anchor).after(fig);
      lastAfter.set(anchor, fig);
    } else if (k.lead && before && outBlocks().indexOf(before) <= 2) {
      (before.closest('ul, ol, blockquote') ?? before).before(fig);
    }
  }

  for (const img of body.querySelectorAll('img')) {
    img.removeAttribute(MARK);
    if (!usable(img.getAttribute('src'))) {
      const fig = img.closest('figure');
      if (fig && fig.querySelectorAll('img').length === 1) fig.remove();
      else img.remove();
      continue;
    }
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
  }
  // Same image twice in a row (e.g. a <noscript> copy).
  let last = '';
  for (const img of body.querySelectorAll('img')) {
    const s = img.getAttribute('src') ?? '';
    if (s === last) (img.closest('figure') ?? img).remove();
    last = s;
  }
  // Figures emptied by the cleanup above.
  for (const fig of body.querySelectorAll('figure')) {
    if (!fig.querySelector('img, svg, video, picture, iframe, table, pre') && !textOf(fig)) fig.remove();
  }
  return body.innerHTML;
}
