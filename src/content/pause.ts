// "Where you paused" on the page itself, outside reading view.
// While Lucid runs on a page that looks like an article, it remembers the
// paragraph at the top of the screen (same store as reading view). When you
// come back, a small prompt offers to take you there and tints that paragraph.
import { looksReadable } from './extract';
import { MOTION_CSS, scrollBehavior, watchMotion } from './motion';
import { findBySnippet, flash, loadPosition, savePosition, snippet, worthResuming, type Position } from './nav';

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

function showPrompt(pos: Position, el: HTMLElement | null): void {
  hidePausePrompt();
  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all: initial; position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); z-index: 2147483646;';
  const root = host.attachShadow({ mode: 'open' });
  watchMotion(host);
  const quote = pos.text ? `“${pos.text.length >= 80 ? pos.text.replace(/\s+\S*$/, '') + '…' : pos.text}”` : '';
  root.innerHTML = `
    <style>
      :host { --bg: #ffffff; --fg: #1f2328; --muted: #6b7280; --border: rgba(15,23,42,.1); --accent: #4f46e5; --hover: rgba(15,23,42,.06); }
      @media (prefers-color-scheme: dark) {
        :host { --bg: #23242a; --fg: #ececf1; --muted: #a1a1aa; --border: rgba(255,255,255,.1); --accent: #818cf8; --hover: rgba(255,255,255,.08); }
      }
      .box { display: flex; align-items: center; gap: 12px; max-width: min(560px, calc(100vw - 32px)); box-sizing: border-box;
        padding: 10px 10px 10px 14px; border-radius: 14px; background: var(--bg); color: var(--fg); border: 1px solid var(--border);
        box-shadow: 0 12px 32px rgba(0,0,0,.18); font: 13px/1.35 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
        animation: in .2s ease; }
      @keyframes in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
      .mark { flex: none; width: 4px; align-self: stretch; border-radius: 2px; background: var(--accent); }
      .txt { min-width: 0; }
      strong { display: block; font-weight: 600; }
      .q { display: block; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 340px; }
      button { font: inherit; cursor: pointer; border-radius: 9px; border: 0; }
      .go { flex: none; padding: 8px 12px; background: var(--accent); color: #fff; font-weight: 600; }
      .go:hover { filter: brightness(1.08); }
      .x { flex: none; width: 28px; height: 28px; background: transparent; color: var(--muted); font-size: 18px; line-height: 1; }
      .x:hover { background: var(--hover); color: var(--fg); }
      ${MOTION_CSS}
    </style>
    <div class="box" role="status">
      <span class="mark"></span>
      <span class="txt"><strong></strong><span class="q"></span></span>
      <button type="button" class="go">Continue reading</button>
      <button type="button" class="x" aria-label="Dismiss">×</button>
    </div>`;
  root.querySelector('strong')!.textContent = `You paused here last time · ${pos.pct}% through`;
  root.querySelector('.q')!.textContent = quote;
  if (!quote) root.querySelector('.q')!.remove();
  root.querySelector('.go')!.addEventListener('click', () => { hidePausePrompt(); go(pos, el); });
  root.querySelector('.x')!.addEventListener('click', hidePausePrompt);
  document.documentElement.appendChild(host);
  promptHost = host;
  // Out of the way once you've started reading somewhere else, or after a while.
  const startY = window.scrollY;
  const onScroll = () => {
    if (Math.abs(window.scrollY - startY) > 600 && promptHost === host) hidePausePrompt();
    if (promptHost !== host) window.removeEventListener('scroll', onScroll);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.setTimeout(() => { if (promptHost === host) hidePausePrompt(); }, 30000);
}
