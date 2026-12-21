// Content that Readability drops or mangles, fixed on the clone before it runs
// (user, 2026-12-15: charts, maths, interactive examples).
// - Canvas charts are drawn by script, which doesn't run in reading view: each one
//   becomes a picture of what it shows on the page.
// - Embedded charts and demos (Datawrapper, Flourish, CodePen, maps, ...) are iframes.
//   Readability keeps only video players; content-sized iframes that aren't ads are
//   marked so they're kept too, with their shape on the page.
// - MathJax and KaTeX draw maths with page CSS that reading view doesn't have; each
//   formula is swapped for the MathML they include, which the browser draws itself.

export const EMBED_MARK = 'lucid-embed';
const AD = /(^|[^a-z])(ads?|advert\w*|banner|sponsor\w*|promo\w*|doubleclick|googlesyndication|googletag|taboola|outbrain|adnxs|criteo|amazon-adsystem|recaptcha|captcha|disqus|comments?|newsletter|subscribe|tracking|pixel|analytics|consent|cookie)([^a-z]|$)/i;

export function prepareEmbeds(live: Document, clone: Document): void {
  canvases(live, clone);
  iframes(live, clone);
  maths(clone);
}

function pairs<T extends Element>(live: Document, clone: Document, sel: string): [T, T][] {
  const a = [...live.querySelectorAll<T>(sel)], b = [...clone.querySelectorAll<T>(sel)];
  return a.length === b.length ? a.map((x, i) => [x, b[i]]) : [];
}

function canvases(live: Document, clone: Document): void {
  for (const [c, copy] of pairs<HTMLCanvasElement>(live, clone, 'canvas')) {
    const r = c.getBoundingClientRect();
    if (r.width < 120 || r.height < 80 || AD.test(`${c.id} ${c.className}`)) continue;
    let url = '';
    try { if (!blank(c)) url = c.toDataURL('image/png'); } catch { /* drawn from another site: can't copy */ }
    if (!url) continue;
    const img = clone.createElement('img');
    img.src = url;
    img.alt = c.getAttribute('aria-label') || (c.textContent ?? '').trim() || 'Chart';
    img.width = Math.round(r.width);
    img.height = Math.round(r.height);
    copy.replaceWith(img);
  }
}

// A canvas with nothing drawn (or a WebGL one that can't be read back) isn't worth a picture.
function blank(c: HTMLCanvasElement): boolean {
  const t = document.createElement('canvas');
  t.width = 24; t.height = 24;
  const g = t.getContext('2d');
  if (!g) return true;
  g.drawImage(c, 0, 0, 24, 24);
  const d = g.getImageData(0, 0, 24, 24).data;
  for (let i = 3; i < d.length; i += 4) if (d[i]) return false;
  return true;
}

function iframes(live: Document, clone: Document): void {
  for (const [f, copy] of pairs<HTMLIFrameElement>(live, clone, 'iframe')) {
    const src = f.getAttribute('src') ?? '';
    const r = f.getBoundingClientRect();
    if (!/^https?:|^\/\/|^\/|^[\w.-]+\.html?/i.test(src) || r.width < 200 || r.height < 120) continue;
    if (AD.test(`${src} ${f.id} ${f.className} ${f.name} ${f.title}`)) continue;
    copy.setAttribute('data-lucid-keep', EMBED_MARK);
    copy.setAttribute('data-lucid-ratio', `${Math.round(r.width)} / ${Math.round(r.height)}`);
    copy.setAttribute('data-lucid-h', String(Math.round(r.height)));
  }
}

function maths(clone: Document): void {
  // MathJax 3 (mjx-container), MathJax 2 (.MathJax / .MathJax_Display), KaTeX (.katex).
  for (const box of [...clone.querySelectorAll('mjx-container, .MathJax_Display, .MathJax, .katex-display, .katex')]) {
    if (!box.isConnected) continue;
    const m = box.querySelector('math');
    if (!m) continue;
    const block = box.matches('.MathJax_Display, .katex-display') || box.getAttribute('display') === 'true' || m.getAttribute('display') === 'block';
    const copy = m.cloneNode(true) as Element;
    copy.querySelectorAll('annotation, annotation-xml').forEach((a) => a.remove());
    if (block) copy.setAttribute('display', 'block');
    box.replaceWith(copy);
  }
  // MathJax 2 keeps the TeX source in a script next to the drawn formula.
  clone.querySelectorAll('script[type^="math/"]').forEach((s) => s.remove());
}

// Readability's own list of video players, plus the iframes marked above.
export const KEEP_EMBEDS = new RegExp(`\\/\\/(www\\.)?((dailymotion|youtube|youtube-nocookie|player\\.vimeo|v\\.qq)\\.com|(archive|upload\\.wikimedia)\\.org|player\\.twitch\\.tv)|${EMBED_MARK}`, 'i');
