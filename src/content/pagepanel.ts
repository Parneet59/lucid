// "Outline & notes" on the original page, without reading view.
// It docks on the left and pushes the page over (the page's own width
// shrinks and its text reflows), so it doesn't cover anything. Some sites
// don't reflow well (fixed-width layouts, fixed headers); for those the
// panel can float over the page instead, remembered per site.
// Highlights are painted with the CSS Custom Highlight API, so the page's
// own HTML is never changed.
import { h } from './dom';
import { MOTION_CSS, scrollBehavior, watchMotion } from './motion';
import { highlightList, HL_LIST_CSS } from './hllist';
import { articleRoot, pageHighlights, type PageHighlights } from './pagehl';
import { ICONS } from './icons';
import { uiChanged } from './events';
import { KeyPoints } from './keypoints';
import { aiOn, onAiChange } from './aiswitch';
import { READER_CSS } from './styles';

const HOST_ID = 'lucid-page-panel-host';
const WIDTH = 300;
const PUSH = WIDTH + 12;
const MODE_KEY = 'pagePanelMode'; // { [hostname]: 'push' | 'overlay' }
type Mode = 'push' | 'overlay';
type Tab = 'summary' | 'contents' | 'highlights';

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.panel {
  --ui-font: 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif;
  --ui-surface: #ffffff; --ui-fg: #1e293b; --ui-muted: #5d6573; --ui-border: #d1d5db; --ui-outline: #7f8793;
  --ui-hover: #eef2ff; --ui-soft: #f3f4f6; --accent: #4f46e5; --accent-soft: #e0e7ff;
  position: fixed; top: 12px; left: 12px; bottom: 12px; width: ${WIDTH}px; max-width: calc(100vw - 24px); pointer-events: auto;
  display: flex; flex-direction: column; overflow: hidden; border-radius: 8px;
  background: var(--ui-surface); color: var(--ui-fg); border: 1px solid var(--ui-border);
  box-shadow: 0 4px 8px -1px rgba(0,0,0,.10), 0 2px 4px -2px rgba(0,0,0,.10); font: 13px/1.4 var(--ui-font);
  animation: in .22s cubic-bezier(.22,.61,.36,1);
}
@keyframes in { from { opacity: 0; transform: translateX(-3px); } to { opacity: 1; transform: none; } }
@media (prefers-color-scheme: dark) {
  .panel { --ui-surface: #1e293b; --ui-fg: #e2e8f0; --ui-muted: #9ca3af; --ui-border: #4b5563; --ui-outline: #77818f;
    --ui-hover: #334155; --ui-soft: #0f172a; --accent: #818cf8; --accent-soft: #334155; --accent-strong: #e2e8f0; --accent-fg: #0f172a; }
}
.head { display: flex; align-items: center; gap: 4px; padding: 12px 8px 10px 12px; }
.tabs { display: flex; gap: 2px; flex: 1; padding: 3px; border-radius: 8px; background: var(--ui-soft); }
.tabs button { all: unset; flex: 1; text-align: center; cursor: pointer; padding: 6px 8px; border-radius: 6px; color: var(--ui-muted); font-weight: 500; }
.tabs button.on { background: var(--ui-surface); color: var(--accent); font-weight: 600; box-shadow: 0 0 0 1px var(--ui-outline); }
.icon { all: unset; width: 30px; height: 30px; border-radius: 6px; display: grid; place-items: center; cursor: pointer; color: var(--ui-muted); flex: none; }
.icon:hover { background: var(--ui-hover); color: var(--ui-fg); }
.icon svg { width: 16px; height: 16px; }
.content { flex: 1; overflow-y: auto; padding: 4px 0 14px; scrollbar-gutter: stable both-edges; scrollbar-width: thin; scrollbar-color: #c4c9d2 transparent; }
.outline { list-style: none; margin: 0; padding: 0; }
.outline button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: 7px 10px; border-radius: 6px; cursor: pointer; }
.outline button:hover { background: var(--ui-hover); }
.outline li.on > button { background: var(--accent-soft); color: var(--accent-strong, var(--accent)); font-weight: 600; box-shadow: inset 3px 0 0 var(--accent); }
.tabs button:focus-visible, .icon:focus-visible, .outline button:focus-visible, .foot button:focus-visible, .panel button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.outline .l3 button { padding-left: 22px; }
.outline .l4 button { padding-left: 34px; font-size: 12px; }
.lucid-note, .empty { color: var(--ui-muted); padding: 8px 4px; margin: 0; }
.foot { padding: 8px 14px 12px; color: var(--ui-muted); font-size: 12px; border-top: 1px solid var(--ui-border); }
.foot button { all: unset; cursor: pointer; color: var(--accent); font-weight: 600; }
${HL_LIST_CSS}
/* Summary: the reader's Summary block, inside the panel (no card of its own). */
.sum.lucid-scroller { position: static; inset: auto; overflow: visible; background: none; color: var(--ui-fg); padding: 0 6px; }
.sum .lucid-keypoints { margin: 0; padding: 4px 8px 0; border: 0; box-shadow: none; background: none; font: 14px/1.5 var(--ui-font); }
.sum .lucid-kp-head { display: none; }
@media (prefers-color-scheme: dark) { .sum.lucid-scroller { --ui-surface: #1e293b; --ui-fg: #e2e8f0; --ui-muted: #9ca3af; --ui-border: #4b5563; --accent: #818cf8; } }
`;

let host: HTMLElement | null = null;
let content: HTMLElement;
let tabsEl: HTMLElement;
let footEl: HTMLElement;
let tab: Tab = 'contents';
let mode: Mode = 'push';
let saved: { margin: string; width: string; transition: string } | null = null;
let headings: HTMLElement[] = [];
let store: PageHighlights | null = null;
let offStore: (() => void) | null = null;
let raf = 0;
let summary: KeyPoints | null = null;
let offAi: (() => void) | null = null;

// Summary of the page's article, made once per panel (and saved per article, like reading view's).
function summaryEl(): HTMLElement {
  if (!summary) {
    summary = new KeyPoints(document.documentElement, articleRoot(), document.title, (el) => go(el.getBoundingClientRect()));
    summary.toggle(true);
  }
  return h('div', { class: 'sum lucid-scroller' }, summary.el);
}

export function isPagePanelOpen(): boolean {
  return !!host?.isConnected;
}

// The popup's Summary / Outline / Highlights: open the panel on that tab.
export async function openPagePanel(t: Tab): Promise<void> {
  tab = t;
  if (isPagePanelOpen()) { render(); return; }
  await togglePagePanel(true);
}

export async function togglePagePanel(force?: boolean): Promise<void> {
  const open = force ?? !isPagePanelOpen();
  if (!open) { closePagePanel(); return; }
  if (isPagePanelOpen()) return;
  mode = ((await chrome.storage.local.get(MODE_KEY))[MODE_KEY] as Record<string, Mode> | undefined)?.[location.hostname] ?? 'push';
  // Narrow window (or zoomed in): pushing the page over would squeeze it, so float.
  if (window.innerWidth < 800) mode = 'overlay';
  host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483646; pointer-events: none;';
  const root = host.attachShadow({ mode: 'open' });
  watchMotion(host);
  root.append(Object.assign(document.createElement('style'), { textContent: READER_CSS + CSS + MOTION_CSS }));
  tabsEl = h('div', { class: 'tabs', role: 'tablist' });
  content = h('div', { class: 'content' });
  footEl = h('div', { class: 'foot' });
  const close = h('button', { type: 'button', class: 'icon', 'aria-label': 'Close', title: 'Close' });
  close.innerHTML = ICONS.close;
  close.addEventListener('click', () => closePagePanel());
  root.append(h('aside', { class: 'panel', 'aria-label': 'Summary, outline and highlights' }, h('div', { class: 'head' }, tabsEl, close), content, footEl));
  for (const type of ['keydown', 'keyup', 'mousedown', 'mouseup', 'click']) host.addEventListener(type, (e) => e.stopPropagation());
  document.documentElement.appendChild(host);

  headings = findHeadings();
  store = await pageHighlights();
  offStore = store.subscribe(() => render());
  offAi = onAiChange(() => render());
  applyMode();
  render();
  window.addEventListener('scroll', onScroll, { passive: true });
  uiChanged();
}

export function closePagePanel(): void {
  if (!host) return;
  summary?.destroy();
  summary = null;
  host.remove();
  host = null;
  unpush();
  offStore?.();
  offStore = null;
  offAi?.();
  offAi = null;
  window.removeEventListener('scroll', onScroll);
  uiChanged();
}

// ---------- push the page over, or float ----------

function applyMode(): void {
  if (mode === 'push') push(); else unpush();
  footEl.replaceChildren(
    mode === 'push' ? 'The page moves over to make room. ' : 'Floating over the page. ',
    h('button', { type: 'button', 'data-act': 'mode', onclick: () => void setMode(mode === 'push' ? 'overlay' : 'push') },
      mode === 'push' ? 'Float over it instead' : 'Move the page over'),
  );
}

async function setMode(m: Mode): Promise<void> {
  mode = m;
  const all = ((await chrome.storage.local.get(MODE_KEY))[MODE_KEY] as Record<string, Mode> | undefined) ?? {};
  all[location.hostname] = m;
  await chrome.storage.local.set({ [MODE_KEY]: all });
  applyMode();
}

function push(): void {
  const el = document.documentElement;
  if (!saved) saved = { margin: el.style.marginLeft, width: el.style.width, transition: el.style.transition };
  el.style.transition = 'margin-left .22s cubic-bezier(.22,.61,.36,1)';
  el.style.setProperty('margin-left', `${PUSH}px`, 'important');
  el.style.setProperty('width', `calc(100% - ${PUSH}px)`, 'important');
}

function unpush(): void {
  if (!saved) return;
  const el = document.documentElement;
  el.style.marginLeft = saved.margin;
  el.style.width = saved.width;
  el.style.transition = saved.transition;
  saved = null;
}

// ---------- outline ----------

function findHeadings(): HTMLElement[] {
  return [...articleRoot().querySelectorAll<HTMLElement>('h1, h2, h3, h4')].filter((el) =>
    (el.textContent ?? '').trim() && el.getClientRects().length > 0 && !el.closest('nav, aside, footer, #lucid-dock-host'));
}

function outline(): HTMLElement {
  if (!headings.length) return h('p', { class: 'empty' }, 'No sections found on this page.');
  return h('ol', { class: 'outline' }, ...headings.map((hd, i) => h('li', { class: `l${Math.max(2, Number(hd.tagName[1]))}`, 'data-i': String(i) },
    h('button', { type: 'button', onclick: () => go(hd.getBoundingClientRect()) }, (hd.textContent ?? '').trim().replace(/\s+/g, ' ')))));
}

function go(r: DOMRect): void {
  window.scrollTo({ top: window.scrollY + r.top - 80, behavior: scrollBehavior() });
}

function onScroll(): void {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    if (tab !== 'contents') return;
    const line = window.innerHeight / 3;
    let cur = -1;
    headings.forEach((hd, i) => { if (hd.getBoundingClientRect().top <= line) cur = i; });
    content.querySelectorAll('.outline li').forEach((li, i) => li.classList.toggle('on', i === cur));
  });
}

// ---------- highlights: the page's shared store (pagehl.ts) ----------

function jumpTo(id: string): void {
  const r = store?.ranges.get(id);
  if (!r) return;
  go(r.getBoundingClientRect());
}

// ---------- render ----------

function render(): void {
  if (!host || !store) return;
  const n = store.count();
  const tabBtn = (id: Tab, label: string) => h('button', {
    type: 'button', role: 'tab', 'data-tab': id, class: tab === id ? 'on' : '', 'aria-selected': String(tab === id),
    onclick: () => { tab = id; render(); },
  }, label);
  // AI tools off: no Summary tab (an open one falls back to Outline).
  if (!aiOn() && tab === 'summary') { tab = 'contents'; summary?.destroy(); summary = null; }
  tabsEl.replaceChildren(...(aiOn() ? [tabBtn('summary', 'Summary')] : []), tabBtn('contents', 'Outline'), tabBtn('highlights', n ? `Highlights (${n})` : 'Highlights'));
  content.replaceChildren(tab === 'summary' ? summaryEl() : tab === 'contents'
    ? outline()
    : highlightList(store, jumpTo, 'No highlights yet. Select text on the page (or in reading view) and press Highlight.'));
  if (tab === 'contents') onScroll();
}
