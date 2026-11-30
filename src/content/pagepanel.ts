// "Outline & notes" on the original page, without reading view.
// It docks on the left and pushes the page over (the page's own width
// shrinks and its text reflows), so it doesn't cover anything. Some sites
// don't reflow well (fixed-width layouts, fixed headers); for those the
// panel can float over the page instead, remembered per site.
// Highlights are painted with the CSS Custom Highlight API, so the page's
// own HTML is never changed.
import { h } from './dom';
import { articleKey } from './nav';
import { highlightList, HL_LIST_CSS } from './hllist';
import { loadHighlightsFor, saveHighlightsFor, saveHlColor, type HighlightStore, type SavedHighlight } from './highlights';
import { ICONS } from './icons';
import { uiChanged } from './events';
import { TINTS, type TintColor } from '../shared/settings';

const HOST_ID = 'lucid-page-panel-host';
const WIDTH = 300;
const PUSH = WIDTH + 12;
const MODE_KEY = 'pagePanelMode'; // { [hostname]: 'push' | 'overlay' }
type Mode = 'push' | 'overlay';
type Tab = 'contents' | 'highlights';

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.panel {
  --ui-font: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --ui-surface: #ffffff; --ui-fg: #1f2328; --ui-muted: #6b7280; --ui-border: rgba(15,23,42,.09);
  --ui-hover: rgba(15,23,42,.05); --ui-soft: #f4f4f6; --accent: #4f46e5; --accent-soft: rgba(79,70,229,.12);
  position: fixed; top: 12px; left: 12px; bottom: 12px; width: ${WIDTH}px; max-width: calc(100vw - 24px); pointer-events: auto;
  display: flex; flex-direction: column; overflow: hidden; border-radius: 18px;
  background: var(--ui-surface); color: var(--ui-fg); border: 1px solid var(--ui-border);
  box-shadow: 0 12px 40px rgba(15,23,42,.16); font: 13px/1.4 var(--ui-font);
  animation: in .2s cubic-bezier(.2,.8,.2,1);
}
@keyframes in { from { opacity: 0; transform: translateX(-16px); } to { opacity: 1; transform: none; } }
@media (prefers-color-scheme: dark) {
  .panel { --ui-surface: #222327; --ui-fg: #ececf1; --ui-muted: #9ca3af; --ui-border: rgba(255,255,255,.1);
    --ui-hover: rgba(255,255,255,.07); --ui-soft: #2a2b30; --accent: #a5b4fc; --accent-soft: rgba(165,180,252,.16); }
}
.head { display: flex; align-items: center; gap: 4px; padding: 12px 8px 10px 12px; }
.tabs { display: flex; gap: 2px; flex: 1; padding: 3px; border-radius: 10px; background: var(--ui-soft); }
.tabs button { all: unset; flex: 1; text-align: center; cursor: pointer; padding: 6px 8px; border-radius: 8px; color: var(--ui-muted); font-weight: 500; }
.tabs button.on { background: var(--ui-surface); color: var(--ui-fg); box-shadow: 0 1px 3px rgba(15,23,42,.12); }
.icon { all: unset; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; cursor: pointer; color: var(--ui-muted); flex: none; }
.icon:hover { background: var(--ui-hover); color: var(--ui-fg); }
.icon svg { width: 16px; height: 16px; }
.content { flex: 1; overflow-y: auto; padding: 4px 10px 14px; }
.outline { list-style: none; margin: 0; padding: 0; }
.outline button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: 7px 10px; border-radius: 8px; cursor: pointer; }
.outline button:hover { background: var(--ui-hover); }
.outline li.on > button { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.outline .l3 button { padding-left: 22px; }
.outline .l4 button { padding-left: 34px; font-size: 12px; }
.lucid-note, .empty { color: var(--ui-muted); padding: 8px 4px; margin: 0; }
.foot { padding: 8px 14px 12px; color: var(--ui-muted); font-size: 12px; border-top: 1px solid var(--ui-border); }
.foot button { all: unset; cursor: pointer; color: var(--accent); font-weight: 600; }
${HL_LIST_CSS}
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
let sheet: CSSStyleSheet | null = null;
let raf = 0;

export function isPagePanelOpen(): boolean {
  return !!host?.isConnected;
}

export async function togglePagePanel(force?: boolean): Promise<void> {
  const open = force ?? !isPagePanelOpen();
  if (!open) { closePagePanel(); return; }
  if (isPagePanelOpen()) return;
  mode = ((await chrome.storage.local.get(MODE_KEY))[MODE_KEY] as Record<string, Mode> | undefined)?.[location.hostname] ?? 'push';
  host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483646; pointer-events: none;';
  const root = host.attachShadow({ mode: 'open' });
  root.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  tabsEl = h('div', { class: 'tabs', role: 'tablist' });
  content = h('div', { class: 'content' });
  footEl = h('div', { class: 'foot' });
  const close = h('button', { type: 'button', class: 'icon', 'aria-label': 'Close', title: 'Close' });
  close.innerHTML = ICONS.close;
  close.addEventListener('click', () => closePagePanel());
  root.append(h('aside', { class: 'panel', 'aria-label': 'Outline and notes' }, h('div', { class: 'head' }, tabsEl, close), content, footEl));
  for (const type of ['keydown', 'keyup', 'mousedown', 'mouseup', 'click']) host.addEventListener(type, (e) => e.stopPropagation());
  document.documentElement.appendChild(host);

  headings = findHeadings();
  store = new PageHighlights();
  store.onChange = () => { paint(); render(); };
  await store.load();
  paint();
  applyMode();
  render();
  window.addEventListener('scroll', onScroll, { passive: true });
  uiChanged();
}

export function closePagePanel(): void {
  if (!host) return;
  host.remove();
  host = null;
  unpush();
  clearPaint();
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
  el.style.transition = 'margin-left .2s ease';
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

function articleRoot(): HTMLElement {
  return document.querySelector<HTMLElement>('article') ?? document.querySelector<HTMLElement>('main, [role="main"]') ?? document.body;
}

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
  window.scrollTo({ top: window.scrollY + r.top - 80, behavior: 'smooth' });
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

// ---------- highlights (saved in reading view), painted without touching the page ----------

class PageHighlights implements HighlightStore {
  private key = articleKey();
  private list: SavedHighlight[] = [];
  onChange: (() => void) | null = null;
  ranges = new Map<string, Range>();

  async load(): Promise<void> {
    this.list = await loadHighlightsFor(this.key);
    const root = articleRoot();
    this.ranges.clear();
    for (const hl of this.list) {
      const r = findLoose(root, hl.quote);
      if (r) this.ranges.set(hl.id, r);
    }
  }

  all(): SavedHighlight[] {
    const pos = (id: string) => this.ranges.get(id)?.getBoundingClientRect().top ?? 1e9;
    return [...this.list].sort((a, b) => pos(a.id) - pos(b.id));
  }
  count(): number { return this.list.length; }
  noteFor(id: string): string { return this.list.find((x) => x.id === id)?.note ?? ''; }

  private async save(): Promise<void> {
    await saveHighlightsFor(this.key, this.list);
    this.onChange?.();
  }
  async setNote(id: string, note: string): Promise<void> {
    const x = this.list.find((y) => y.id === id);
    if (!x) return;
    if (note.trim()) x.note = note.trim(); else delete x.note;
    await this.save();
  }
  async setColor(id: string, color: TintColor): Promise<void> {
    const x = this.list.find((y) => y.id === id);
    if (!x) return;
    x.color = color;
    await saveHlColor(color);
    await this.save();
  }
  async remove(id: string): Promise<void> {
    this.list = this.list.filter((y) => y.id !== id);
    this.ranges.delete(id);
    await this.save();
  }
}

// Finds a quote in the page's text, ignoring differences in whitespace.
function findLoose(root: Node, quote: string): Range | null {
  const want = quote.replace(/\s+/g, ' ').trim();
  if (!want) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('script, style, noscript, #lucid-dock-host') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let text = '';
  const map: { node: Text; off: number }[] = [];
  let lastSpace = true;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const v = node.nodeValue ?? '';
    for (let i = 0; i < v.length; i++) {
      const space = /\s/.test(v[i]);
      if (space && lastSpace) continue;
      text += space ? ' ' : v[i];
      map.push({ node, off: i });
      lastSpace = space;
    }
  }
  const at = text.indexOf(want);
  if (at < 0) return null;
  const a = map[at], b = map[at + want.length - 1];
  const r = document.createRange();
  r.setStart(a.node, a.off);
  r.setEnd(b.node, b.off + 1);
  return r;
}

type HighlightRegistry = { set(name: string, h: unknown): void; delete(name: string): void };
const registry = (): HighlightRegistry | null => (globalThis as unknown as { CSS?: { highlights?: HighlightRegistry } }).CSS?.highlights ?? null;

function paint(): void {
  const reg = registry();
  const Ctor = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!reg || !Ctor || !store) return;
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(TINTS.map((t) => `::highlight(lucid-${t.id}) { background-color: rgba(${t.rgb}, .5); }`).join('\n'));
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  for (const t of TINTS) {
    const ranges = store.all().filter((x) => (x.color ?? 'yellow') === t.id).map((x) => store!.ranges.get(x.id)).filter((r): r is Range => !!r);
    if (ranges.length) reg.set(`lucid-${t.id}`, new Ctor(...ranges)); else reg.delete(`lucid-${t.id}`);
  }
}

function clearPaint(): void {
  const reg = registry();
  if (reg) for (const t of TINTS) reg.delete(`lucid-${t.id}`);
}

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
  tabsEl.replaceChildren(tabBtn('contents', 'Outline'), tabBtn('highlights', n ? `Highlights (${n})` : 'Highlights'));
  content.replaceChildren(tab === 'contents'
    ? outline()
    : highlightList(store, jumpTo, 'No highlights for this article yet. Highlight text in reading view and it shows here too.'));
  if (tab === 'contents') onScroll();
}
