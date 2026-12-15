// The selection toolbar on the original page (outside reading view): the same
// actions as in reading view. Its UI lives in a shadow host of its own, so the
// page's styles can't reach it; highlights are painted (see pagehl.ts), so the
// page's HTML isn't changed.
import { h } from './dom';
import { MOTION_CSS, scrollBehavior, watchMotion } from './motion';
import { READER_CSS } from './styles';
import { isOpen } from './overlay';
import { SelectionTools } from './selection';
import { articleRoot, pageHighlights, type PageHighlights } from './pagehl';

const HOST_ID = 'lucid-page-tools-host';

const PAGE_CSS = `
.lucid-page-ui { position: fixed; inset: 0; overflow: visible; background: none; pointer-events: none; }
.lucid-page-ui > * { pointer-events: auto; }
.lucid-page-ui .lucid-explain-card, .lucid-page-ui .lucid-selbar { z-index: 1; }
`;

let tools: SelectionTools<PageHighlights> | null = null;
let starting = false;

export function pageTools(): SelectionTools<PageHighlights> | null {
  return tools;
}

const editable = (el: Element | null | undefined) =>
  !!el?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');

export async function startPageTools(): Promise<void> {
  if (tools || starting || !document.body) return;
  starting = true;
  const store = await pageHighlights();
  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483646; pointer-events: none;';
  const root = host.attachShadow({ mode: 'open' });
  root.append(Object.assign(document.createElement('style'), { textContent: READER_CSS + PAGE_CSS + MOTION_CSS }));
  watchMotion(host);
  const ui = h('div', { class: 'lucid-scroller lucid-page-ui' });
  const dark = window.matchMedia?.('(prefers-color-scheme: dark)');
  const theme = () => { ui.dataset.theme = dark?.matches ? 'dark' : 'light'; };
  theme();
  dark?.addEventListener?.('change', theme);
  root.append(ui);
  document.documentElement.appendChild(host);
  // Keep the page from reacting to clicks and keys in the toolbar and cards.
  for (const type of ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'click', 'pointerdown', 'pointerup']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  tools = new SelectionTools<PageHighlights>({
    selRoot: document, ui, events: document, body: document.body,
    title: document.title, highlights: store,
    // Lucid's own UI, form fields and the reading view aren't page text.
    isOwnUi: (t) => {
      if (isOpen() || editable(t)) return true;
      const rn = t.getRootNode?.();
      return (rn instanceof ShadowRoot && rn.host.id.startsWith('lucid-')) || !!t.closest?.('[id^="lucid-"]');
    },
    active: () => !isOpen(),
    readRoot: () => articleRoot(),
    // The page's headline is often in a <header>, which Listen otherwise skips.
    headline: () => [...document.querySelectorAll<HTMLElement>('h1')].find((el) => el.getClientRects().length > 0 && !el.closest('nav, footer, aside, [aria-hidden="true"], [id^="lucid-"]')) ?? null,
    scrollTop: () => window.scrollY, scrollTarget: window,
  });

  // Shortcuts while text is selected (only then, so the site's own keys still work).
  window.addEventListener('keydown', (e) => {
    if (!tools || isOpen()) return;
    const target = e.composedPath()[0] as Element | undefined;
    if (editable(target) || (target && target.getRootNode() === root)) return;
    if (e.key === 'Escape') {
      if (tools.hasCard()) tools.closeCard(); // Esc is a deliberate close, like the card's ×
      else if (tools.dismissBar()) { /* toolbar put away */ }
      else if (tools.isSpeaking()) tools.stopReading();
      else return;
      e.stopPropagation();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || !tools.barShown()) return;
    if (tools.handleKey(e.key)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  starting = false;
}

// Listen on the original page: read the article aloud from where you are
// (or pause / resume if it's already reading).
export async function toggleListenOnPage(): Promise<void> {
  if (!tools) await startPageTools();
  if (!tools) return;
  if (tools.isSpeaking()) tools.togglePause();
  else tools.listen();
}

export function pageListenCtl(act: 'stop' | 'restart' | 'prev' | 'next'): void {
  if (!tools) return;
  if (act === 'stop') tools.stopReading();
  else if (act === 'restart') tools.restart();
  else tools.skipParagraph(act === 'next' ? 1 : -1);
}

export function pageListenState(): 'playing' | 'paused' | null {
  return tools?.playerState() ?? null;
}
