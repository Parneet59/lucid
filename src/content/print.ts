// Print or save as PDF from Reader View. While it's open, printing (its button, or Ctrl+P) gives the
// whole article laid out for paper: dark text on white whatever the reading theme, the reader's own
// font and spacing, highlights kept, and none of Lucid's controls or the page underneath.

// The page's side: only Reader View prints. An adopted sheet, so the page's own CSP can't refuse it.
const PAGE_CSS = `
@page { margin: 18mm 16mm; }
@media print {
  html { display: block !important; overflow: visible !important; height: auto !important; min-height: 0 !important; width: auto !important; margin: 0 !important; padding: 0 !important; background: #fff !important; transform: none !important; }
  html > :not(#lucid-reader-host) { display: none !important; }
  #lucid-reader-host { display: block !important; position: static !important; }
}`;

// Reader View's side (in its shadow root).
export const PRINT_CSS = `
@media print {
  .lucid-scroller {
    --bg: #fff !important; --fg: #111 !important; --muted: #555 !important; --line: #ccc !important; --link: #1a3fa8 !important; --code: #f4f4f5 !important; --accent: #4f46e5 !important;
    position: static !important; overflow: visible !important; height: auto !important; background: none !important; color-scheme: light !important;
  }
  .lucid-scroller > :not(.lucid-main), .lucid-article > :not(.lucid-title, .lucid-info, .lucid-body), .lucid-meta > .lucid-stats, .lucid-meta > .lucid-sep:has(+ .lucid-stats) { display: none !important; }
  .lucid-scroller .lucid-main { margin: 0 !important; transform: none !important; }
  /* Sizes read larger on paper than on a screen: the standard 20px prints as 12pt, and the rest in step. */
  .lucid-scroller .lucid-article { max-width: none !important; padding: 0 !important; font-size: calc(var(--lucid-size, 20px) * .8); }
  .lucid-title, .lucid-body :is(h1, h2, h3, h4, h5, h6) { break-after: avoid; }
  .lucid-body :is(img, svg, figure, tr) { break-inside: avoid; }
  .lucid-body :is(img, svg, video) { max-height: 220mm; object-fit: contain; filter: none !important; }
  .lucid-body p, .lucid-body li { orphans: 3; widows: 3; }
  .lucid-body pre { white-space: pre-wrap; overflow-wrap: anywhere; overflow: visible; }
  .lucid-body table { display: table; overflow: visible; }
  .lucid-body thead { display: table-header-group; }
  .lucid-scroller mark.lucid-hl { background: rgba(var(--hl), .55) !important; box-shadow: none !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
}
`;

let sheet: CSSStyleSheet | null = null;

export function readyToPrint(on: boolean): void {
  if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync(PAGE_CSS); }
  const rest = [...document.adoptedStyleSheets].filter((s) => s !== sheet);
  document.adoptedStyleSheets = on ? [...rest, sheet] : rest;
}

// Pictures further down may not have loaded yet: give them a moment, so they're on the paper too.
export async function printArticle(body: HTMLElement | null | undefined): Promise<void> {
  const waiting = [...(body?.querySelectorAll('img') ?? [])].filter((i) => { i.loading = 'eager'; return !i.complete; });
  if (waiting.length) {
    await Promise.race([
      Promise.all(waiting.map((i) => new Promise<void>((done) => { for (const t of ['load', 'error']) i.addEventListener(t, () => done(), { once: true }); }))),
      new Promise((done) => window.setTimeout(done, 4000)),
    ]);
  }
  window.print();
}
