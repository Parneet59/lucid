// "Outline & notes" on the original page, without reading view.
// It docks on the left and pushes the page over (the page's own width
// shrinks and its text reflows), so it doesn't cover anything. Some sites
// don't reflow well (fixed-width layouts, fixed headers); for those the
// panel can float over the page instead, remembered per site.
// Highlights are painted with the CSS Custom Highlight API, so the page's
// own HTML is never changed.
import { h, headingText, iconNode } from './dom';
import { EASE, GLIDE, glideList, leave, MOTION_CSS, reducedMotion, scrollBehavior, watchMotion } from './motion';
import { highlightList, HL_LIST_CSS } from './hllist';
import { articleRoot, pageHighlights, type PageHighlights } from './pagehl';
import { cleanTitle } from './extract';
import { ICONS } from './icons';
import { uiChanged } from './events';
import { READER_CSS } from './styles';

const HOST_ID = 'lucid-page-panel-host';
const WIDTH = 300;
const PUSH = WIDTH;
const MODE_KEY = 'pagePanelMode'; // { [hostname]: 'push' | 'overlay' }
type Mode = 'push' | 'overlay';
// Outline and Highlights, the same tabs as Reader View's side panel. Summary was taken off the
// original page (user, 2026-12-16); it stays under the headline in Reader View.
type Tab = 'contents' | 'highlights';

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
/* Full height, flush with the window's top, bottom and left edge. White in light mode (user, 2026-12-22), a clear line and a soft, low shadow on the page side set it apart from the page. */
.panel {
  --ui-font: 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif;
  --ui-surface: #ffffff; --ui-fg: #1e293b; --ui-muted: #5d6573; --ui-border: #d1d5db; --ui-outline: #7f8793;
  --ui-hover: #e7e9ee; --ui-soft: #e7e9ee; --accent: #4f46e5; --accent-soft: #e0e7ff;
  position: fixed; top: 0; left: 0; bottom: 0; width: ${WIDTH}px; max-width: 100vw; pointer-events: auto;
  display: flex; flex-direction: column; overflow: hidden; border-radius: 0;
  background: var(--ui-surface); color: var(--ui-fg); border: 0; border-right: 1px solid var(--ui-border);
  box-shadow: 4px 0 12px -4px rgba(15,23,42,.12), 1px 0 3px rgba(15,23,42,.05); font: 14px/1.5 var(--ui-font); -webkit-font-smoothing: antialiased;
  animation: in .32s cubic-bezier(.32,.72,0,1);
}
@keyframes in { from { transform: translateX(calc(-100% - 16px)); } }
:host([data-reduce-motion]) .panel { opacity: 1; transition: opacity .15s ease; }
@starting-style { :host([data-reduce-motion]) .panel { opacity: 0; } }
@media (prefers-color-scheme: dark) {
  .panel { --ui-surface: #1e293b; --ui-fg: #e2e8f0; --ui-muted: #9ca3af; --ui-border: #475569; --ui-outline: #77818f;
    --ui-hover: #273449; --ui-soft: #0f172a; --accent: #818cf8; --accent-soft: #334155; --accent-strong: #e2e8f0; --accent-fg: #0f172a; }
}
/* Compact header (user's reference, 2026-12-21): small capitals with an icon, a 2px underline on the open tab. */
.head { display: flex; align-items: stretch; gap: 2px; height: 44px; padding: 0 6px 0 16px; border-bottom: 1px solid var(--ui-border); flex: none; }
.tabs { position: relative; display: flex; flex: 1; }
.tab-btns { display: flex; gap: 14px; }
.tab-btns svg { width: 14px; height: 14px; flex: none; }
.tabs .ind { position: absolute; left: 0; bottom: -1px; height: 2px; width: 0; background: var(--accent); opacity: 0; pointer-events: none; }
.tabs .ind.glide { transition: transform .26s cubic-bezier(.22,.61,.36,1), width .26s cubic-bezier(.22,.61,.36,1); }
.tabs button { all: unset; position: relative; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; white-space: nowrap;
  color: var(--ui-muted); font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; transition: color .18s cubic-bezier(.22,.61,.36,1); }
.tabs button:hover { color: var(--ui-fg); }
.tabs button.on { color: var(--ui-fg); }
.tabs .n { font-size: 11px; font-weight: 500; color: var(--ui-muted); font-variant-numeric: tabular-nums; }
.icon { all: unset; align-self: center; width: 28px; height: 28px; border-radius: 13px; corner-shape: squircle; display: grid; place-items: center; cursor: pointer; color: var(--ui-muted); flex: none; }
.icon:hover { background: var(--ui-hover); color: var(--ui-fg); }
.icon svg { width: 16px; height: 16px; }
.content { flex: 1; overflow-y: auto; padding: 12px 16px 20px; scrollbar-width: thin; scrollbar-color: #c4c9d2 transparent; }
/* Outline: small, close rows, indented by level; the section you're in gets the accent and a square bar. */
.outline { list-style: none; margin: 0 -16px; padding: 0; }
.outline button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: 5px 16px; cursor: pointer; font-size: 12.5px; line-height: 1.4; color: var(--ui-fg);
  box-shadow: inset 2px 0 0 transparent; transition: background-color .18s cubic-bezier(.22,.61,.36,1), color .18s cubic-bezier(.22,.61,.36,1); }
.outline button:hover { background: var(--ui-hover); }
.outline li.on > button { color: var(--accent-strong, var(--accent)); font-weight: 500; box-shadow: inset 2px 0 0 var(--accent); }
.outline .l3 button { padding-left: 28px; }
.outline .l4 button { padding-left: 38px; }
.tabs button:focus-visible, .icon:focus-visible, .outline button:focus-visible, .panel button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.lucid-note, .empty { color: var(--ui-muted); padding: 0; margin: 0; font-size: 13.5px; }
.icon[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); }
${HL_LIST_CSS}
`;

let host: HTMLElement | null = null;
let content: HTMLElement;
let tabsEl: HTMLElement;
let tabBtns: HTMLElement;
let tabInd: HTMLElement;
let shownTab: Tab | null = null;
let floatBtn: HTMLButtonElement;
let tab: Tab = 'contents';
let mode: Mode = 'push';
let saved: { margin: string; width: string; transition: string } | null = null;
let headings: HTMLElement[] = [];
let store: PageHighlights | null = null;
let offStore: (() => void) | null = null;
let raf = 0;

export function pagePanelTab(): Tab | null {
  return isPagePanelOpen() ? tab : null;
}

export function isPagePanelOpen(): boolean {
  return !!host?.isConnected;
}

// The popup's Outline (or Highlights): open the panel on that tab.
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
  // Highlight markers match the page's own highlights: the same tint (pagehl.ts, 50%) over the page's color.
  host.style.setProperty('--hl-a', '.5');
  host.style.setProperty('--hl-bg', pageBg());
  const root = host.attachShadow({ mode: 'open' });
  watchMotion(host);
  root.append(Object.assign(document.createElement('style'), { textContent: READER_CSS + CSS + MOTION_CSS }));
  tabBtns = h('div', { class: 'tab-btns' });
  new ResizeObserver(() => placeInd(false)).observe(tabBtns); // the font may arrive after the first paint
  tabInd = h('span', { class: 'ind', 'aria-hidden': 'true' });
  tabsEl = h('div', { class: 'tabs', role: 'tablist' }, tabBtns, tabInd);
  shownTab = null;
  content = h('div', { class: 'content' });
  // Push the page over (default) or float over it: one icon toggle, same label in both states.
  floatBtn = h('button', { type: 'button', class: 'icon', 'data-act': 'mode', 'aria-label': 'Float over the page', title: 'Float over the page', 'aria-pressed': 'false' }) as HTMLButtonElement;
  floatBtn.innerHTML = ICONS.sidebar;
  floatBtn.addEventListener('click', () => void setMode(mode === 'push' ? 'overlay' : 'push'));
  const close = h('button', { type: 'button', class: 'icon', 'data-act': 'close', 'aria-label': 'Close', title: 'Close' });
  close.innerHTML = ICONS.close;
  close.addEventListener('click', () => closePagePanel());
  root.append(h('aside', { class: 'panel', 'aria-label': 'Outline and highlights' }, h('div', { class: 'head' }, tabsEl, floatBtn, close), content));
  for (const type of ['keydown', 'keyup', 'mousedown', 'mouseup', 'click']) host.addEventListener(type, (e) => e.stopPropagation());
  document.documentElement.appendChild(host);

  headings = findHeadings();
  store = await pageHighlights();
  offStore = store.subscribe(() => render());
  applyMode();
  render();
  window.addEventListener('scroll', onScroll, { passive: true });
  uiChanged();
}

function pageBg(): string {
  for (const el of [document.body, document.documentElement]) {
    const c = el ? getComputedStyle(el).backgroundColor : '';
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return '#ffffff';
}

export function closePagePanel(): void {
  if (!host) return;
  // It slides back out (or fades, with reduced motion) while the page returns to its place.
  const gone = host;
  host = null;
  const box = gone.shadowRoot?.querySelector<HTMLElement>('.panel');
  if (box && !reducedMotion() && document.visibilityState === 'visible') {
    gone.removeAttribute('id');
    gone.inert = true;
    box.animate([{ transform: 'none' }, { transform: 'translateX(calc(-100% - 16px))' }], { duration: 240, easing: GLIDE, fill: 'forwards' });
    window.setTimeout(() => gone.remove(), 240);
  } else leave(gone);
  unpush();
  offStore?.();
  offStore = null;
  window.removeEventListener('scroll', onScroll);
  uiChanged();
}

// ---------- push the page over, or float ----------

function applyMode(): void {
  if (mode === 'push') push(); else unpush();
  floatBtn.setAttribute('aria-pressed', String(mode === 'overlay'));
}

async function setMode(m: Mode): Promise<void> {
  mode = m;
  const all = ((await chrome.storage.local.get(MODE_KEY))[MODE_KEY] as Record<string, Mode> | undefined) ?? {};
  all[location.hostname] = m;
  await chrome.storage.local.set({ [MODE_KEY]: all });
  applyMode();
}

let settling = 0;
function push(): void {
  const el = document.documentElement;
  if (!saved) saved = { margin: el.style.marginLeft, width: el.style.width, transition: el.style.transition };
  window.clearTimeout(settling);
  el.style.transition = reducedMotion() ? 'none' : `margin-left .32s ${GLIDE}`;
  el.style.setProperty('margin-left', `${PUSH}px`, 'important');
  el.style.setProperty('width', `calc(100% - ${PUSH}px)`, 'important');
}

function unpush(): void {
  if (!saved) return;
  const el = document.documentElement;
  // Back to its own width and margin, gliding; its own transition returns once it's there.
  const was = saved;
  el.style.transition = reducedMotion() ? 'none' : `margin-left .24s ${GLIDE}`;
  el.style.marginLeft = was.margin;
  el.style.width = was.width;
  window.clearTimeout(settling);
  settling = window.setTimeout(() => { el.style.transition = was.transition; saved = null; }, 260);
}

// ---------- outline ----------

function findHeadings(): HTMLElement[] {
  return [...articleRoot().querySelectorAll<HTMLElement>('h1, h2, h3, h4')].filter((el) =>
    (el.textContent ?? '').trim() && el.getClientRects().length > 0 && !el.closest('nav, aside, footer, #lucid-dock-host'));
}

function outline(): HTMLElement {
  if (!headings.length) return h('p', { class: 'empty' }, 'No sections found on this page.');
  return h('ol', { class: 'outline' }, ...headings.map((hd, i) => h('li', { class: `l${Math.max(2, Number(hd.tagName[1]))}`, 'data-i': String(i) },
    h('button', { type: 'button', onclick: () => go(hd.getBoundingClientRect()) }, headingText(hd)))));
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

function placeInd(animate: boolean): void {
  const b = tabBtns.querySelector<HTMLElement>('button.on');
  if (!b) { tabInd.style.opacity = '0'; return; }
  tabInd.classList.toggle('glide', animate && !reducedMotion());
  tabInd.style.opacity = '1';
  tabInd.style.transform = `translateX(${b.offsetLeft}px)`;
  tabInd.style.width = `${b.offsetWidth}px`;
}

function render(): void {
  if (!host || !store) return;
  const n = store.count();
  const tabBtn = (id: Tab, label: string, count = 0) => h('button', {
    type: 'button', role: 'tab', 'data-tab': id, class: tab === id ? 'on' : '', 'aria-selected': String(tab === id),
    onclick: () => { tab = id; render(); },
  }, iconNode(id === 'contents' ? ICONS.outline : ICONS.highlighter), label, ...(count ? [h('span', { class: 'n' }, String(count))] : []));
  const order: Tab[] = ['contents', 'highlights'];
  tabBtns.replaceChildren(tabBtn('contents', 'Outline'), tabBtn('highlights', 'Highlights', n));
  // Switching tabs: the underline slides to the new tab and the content pushes in
  // from the side the tab is on (fade only with reduced motion).
  const from = shownTab;
  shownTab = tab;
  requestAnimationFrame(() => placeInd(from !== null));
  if (from !== null && from !== tab) {
    const dir = order.indexOf(tab) > order.indexOf(from) ? 1 : -1;
    const moves = !reducedMotion();
    content.animate(moves
      ? [{ opacity: 0, transform: `translateX(${dir * 24}px)` }, { opacity: 1, transform: 'none' }]
      : [{ opacity: 0 }, { opacity: 1 }], { duration: moves ? 280 : 150, easing: moves ? GLIDE : EASE });
    content.scrollTop = 0;
  }
  const fill = () => content.replaceChildren(tab === 'contents'
    ? outline()
    : highlightList(store!, jumpTo, 'No highlights yet. Select text on the page (or in Reader View) and press Highlight.', () => cleanTitle(document.title, document)));
  if (from === 'highlights' && tab === 'highlights') glideList(() => [...content.querySelectorAll<HTMLElement>('[data-hl-item]')], (el) => el.dataset.hlItem, fill);
  else fill();
  if (tab === 'contents') onScroll();
}
