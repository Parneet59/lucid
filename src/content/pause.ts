// "Where you paused" on the page itself, outside reading view.
// While Lucid runs on a page that looks like an article, it remembers the
// paragraph at the top of the screen (same store as reading view). When you
// come back, a slim bar above the headline offers to take you there.
import { looksReadable } from './extract';
import { MOTION_CSS, scrollBehavior, watchMotion } from './motion';
import { findBySnippet, flash, forgetPosition, loadPosition, savePosition, snippet, worthResuming, type Position } from './nav';
import { removeWhenScrolledPast, RESUME_BAR_CSS, resumeBar } from './resumebar';

const PAGE_BLOCKS = 'p, li, blockquote, h2, h3, h4, pre';
const SKIP = 'nav, header, footer, aside, [role="navigation"], #lucid-reader-host, #lucid-dock-host, #lucid-pause-host';
const HOST_ID = 'lucid-pause-host';
const TOP_LINE = 80;

let started = false;
let ignoreUntil = 0;
let timer = 0;
let promptHost: HTMLElement | null = null;

const readerOpen = () => !!document.getElementById('lucid-reader-host');

// Closing reading view puts the page back where it was; that isn't a new
// reading position, so don't save it over the one reading view just saved.
export function readerClosed(): void {
  ignoreUntil = Date.now() + 1500;
}

export function hidePausePrompt(): void {
  promptHost?.remove();
  promptHost = null;
}

function pageBlocks(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(PAGE_BLOCKS)].filter((el) =>
    !el.closest(SKIP) && !el.querySelector(PAGE_BLOCKS) && (el.textContent ?? '').trim().length >= 40);
}

function pagePct(): number {
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  return Math.max(0, Math.min(100, Math.round((window.scrollY / max) * 100)));
}

async function save(): Promise<void> {
  if (readerOpen() || Date.now() < ignoreUntil) return;
  const el = pageBlocks().find((b) => {
    const r = b.getBoundingClientRect();
    return r.bottom > TOP_LINE && r.height > 0;
  });
  if (!el) return;
  const r = el.getBoundingClientRect();
  const offset = r.height ? Math.max(0, Math.min(1, (TOP_LINE - r.top) / r.height)) : 0;
  await savePosition({ block: -1, offset, pct: pagePct(), at: Date.now(), text: snippet(el) });
}

function scheduleSave(): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void save(), 800);
}

export function startPageResume(): void {
  if (started) return;
  started = true;
  if (!looksReadable()) return;
  window.addEventListener('scroll', scheduleSave, { passive: true });
  window.addEventListener('pagehide', () => { window.clearTimeout(timer); void save(); });
  // Give an auto-open (or a reading-view click) a moment to happen first.
  window.setTimeout(() => void offerResume(), 700);
}

async function offerResume(): Promise<void> {
  // Already reading somewhere (or the browser restored the scroll): don't interrupt.
  if (readerOpen() || window.scrollY > 300) return;
  const pos = await loadPosition();
  if (!worthResuming(pos) || readerOpen()) return;
  const el = findBySnippet(pageBlocks(), pos.text);
  if (!el && pos.block >= 0 && !pos.text) return;
  showPrompt(pos, el);
}

function go(pos: Position, el: HTMLElement | null): void {
  if (el) {
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + r.top + r.height * pos.offset - TOP_LINE, behavior: scrollBehavior() });
    window.setTimeout(() => flash(el), 450);
  } else {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo({ top: (max * pos.pct) / 100, behavior: scrollBehavior() });
  }
}

// The article's headline: the first visible <h1> outside site chrome that
// sits above the first paragraph. Falls back to that first paragraph.
function anchorForBar(): HTMLElement | null {
  const blocks = pageBlocks();
  const first = blocks[0];
  const h1 = [...document.querySelectorAll<HTMLElement>('h1')].find((el) =>
    !el.closest(SKIP) && (el.textContent ?? '').trim() && el.getBoundingClientRect().height > 0 &&
    (!first || !!(el.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)));
  return h1 ?? first ?? null;
}

function showPrompt(pos: Position, el: HTMLElement | null): void {
  hidePausePrompt();
  const anchor = anchorForBar();
  if (!anchor?.parentElement) return;
  const host = document.createElement('div');
  host.id = HOST_ID;
  // In the page's flow, above the headline: it covers nothing and scrolls away.
  host.style.cssText = 'all: initial; display: block; box-sizing: border-box; max-width: 100%; margin: 0;';
  const root = host.attachShadow({ mode: 'open' });
  watchMotion(host);
  const cs = getComputedStyle(anchor);
  root.innerHTML = `
    <style>
      :host { --fg: ${cs.color || '#1f2328'}; --muted: #6b7280; --line: rgba(127,127,127,.28); --accent: #4f46e5; --accent-soft: rgba(79,70,229,.12);
        --ui-font: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
      @media (prefers-color-scheme: dark) { :host { --muted: #a1a1aa; --accent: #818cf8; --accent-soft: rgba(129,140,248,.16); } }
      .lucid-resume { margin: 0 0 16px; }
      ${RESUME_BAR_CSS}
      ${MOTION_CSS}
    </style>`;
  let stop = () => {};
  const bar = resumeBar(pos.text ?? '',
    () => { stop(); hidePausePrompt(); go(pos, el); },
    () => { stop(); hidePausePrompt(); void forgetPosition(); },
  );
  root.append(bar);
  anchor.before(host);
  promptHost = host;
  // Once you scroll past it, it's gone (the spot stays saved).
  stop = removeWhenScrolledPast(host, window, () => 0,
    (dy) => window.scrollTo({ top: window.scrollY + dy, behavior: 'instant' as ScrollBehavior }),
    () => { if (promptHost === host) promptHost = null; });
}
