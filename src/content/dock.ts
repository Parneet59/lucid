import { h } from './dom';
import { onUiChange } from './events';
import { ICONS } from './icons';
import { extractArticle } from './extract';
import { applyPreset, closeOverlay, currentPresetId, isOpen, isSideOpen, isTypographyOpen, openOverlay, toggleSide, toggleTypography } from './overlay';
import { isRulerOn, setRuler } from './ruler';
import { loadSettings, onSettingsChanged, presetForHost, type Settings } from '../shared/settings';

// The floating dock: a dot at the screen edge. Hover to unfold its icon
// buttons, click the dot to lock it open. Drag the dot to any edge; it glides
// there and remembers. It fades while you read and returns when the mouse moves.

export type DockEdge = 'left' | 'right' | 'top' | 'bottom';
interface DockPos { edge: DockEdge; offset: number } // offset: 0..1 along the edge

const KEY = 'dock';
const HOST_ID = 'lucid-dock-host';
const DEFAULT_POS: DockPos = { edge: 'right', offset: 0.5 };
const IDLE_FADE_MS = 3000;
const GAP = 12;
const SIZE = 40;      // dot and buttons are SIZE x SIZE
const PAD = 5;
const ITEM_GAP = 4;

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.dock {
  --surface: rgba(255,255,255,.86); --border: rgba(15,23,42,.08); --fg: #1f2328; --muted: #6b7280;
  --hover: rgba(15,23,42,.06); --accent: #4f46e5; --accent-fg: #fff; --accent-soft: rgba(79,70,229,.12);
  --shadow: 0 10px 30px rgba(15,23,42,.14), 0 1px 3px rgba(15,23,42,.08);
  position: fixed; left: 0; top: 0; pointer-events: auto; display: flex; gap: ${ITEM_GAP}px; padding: ${PAD}px;
  font: 500 13px/1.2 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg);
  background: var(--surface); border: 1px solid var(--border); border-radius: 999px; box-shadow: var(--shadow);
  -webkit-backdrop-filter: blur(16px) saturate(1.4); backdrop-filter: blur(16px) saturate(1.4);
  transition: transform .32s cubic-bezier(.2,.8,.2,1), opacity .4s ease;
  will-change: transform; user-select: none;
}
.dock.vertical { flex-direction: column; }
.dock.edge-bottom, .dock.edge-right { }
.dock.faded { opacity: .25; }
.dock.dragging { transition: opacity .2s ease; cursor: grabbing; box-shadow: 0 16px 40px rgba(15,23,42,.22); }
.dot {
  all: unset; box-sizing: border-box; width: ${SIZE - 2 * PAD + 0}px; height: ${SIZE - 2 * PAD + 0}px; flex: none; border-radius: 50%;
  display: grid; place-items: center; cursor: grab; touch-action: none; position: relative;
  background: linear-gradient(135deg, #6366f1, #4338ca); color: #fff; font: 700 14px/1 ui-sans-serif, system-ui, sans-serif;
  box-shadow: inset 0 0 0 1px rgba(255,255,255,.18);
  transition: transform .15s ease;
}
.dot:hover { transform: scale(1.06); }
.dot:active { cursor: grabbing; }
.dot:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.dot .badge {
  position: absolute; right: -3px; bottom: -3px; width: 14px; height: 14px; border-radius: 50%;
  display: none; place-items: center; background: var(--fg); color: var(--surface);
}
.dot .badge svg { width: 9px; height: 9px; stroke-width: 2.4; }
.dock.pinned .dot .badge { display: grid; }
.items { display: flex; gap: ${ITEM_GAP}px; overflow: hidden; transition: max-height .26s cubic-bezier(.2,.8,.2,1), max-width .26s cubic-bezier(.2,.8,.2,1), opacity .18s ease; }
.dock.vertical .items { flex-direction: column; max-height: 0; }
.dock:not(.vertical) .items { max-width: 0; }
.dock.expanded .items { opacity: 1; }
.dock:not(.expanded) .items { opacity: 0; pointer-events: none; }
.items button {
  all: unset; box-sizing: border-box; width: ${SIZE - 2 * PAD}px; height: ${SIZE - 2 * PAD}px; flex: none; border-radius: 50%;
  display: grid; place-items: center; cursor: pointer; color: var(--fg); transition: background .15s ease, color .15s ease;
}
.items button:hover, .items button:focus-visible { background: var(--hover); }
.items button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.items button.on { background: var(--accent-soft); color: var(--accent); }
.items button.close { color: var(--muted); }
.sep { flex: none; background: var(--border); }
.dock.vertical .sep { height: 1px; margin: 2px 6px; }
.dock:not(.vertical) .sep { width: 1px; margin: 6px 2px; }

.tip {
  position: fixed; left: 0; top: 0; pointer-events: none; white-space: nowrap; padding: 6px 10px; border-radius: 8px;
  background: #111827; color: #f9fafb; font: 500 12px/1.2 ui-sans-serif, system-ui, sans-serif;
  box-shadow: 0 6px 20px rgba(0,0,0,.22); opacity: 0; transform: translate3d(0,0,0) scale(.96);
  transition: opacity .12s ease, transform .12s ease;
}
.tip.show { opacity: 1; }
.tip .key { color: #9ca3af; margin-left: 6px; }
.tip.hint { background: #4f46e5; }
.tip.hint .key { color: rgba(255,255,255,.75); }

.menu {
  position: fixed; left: 0; top: 0; pointer-events: auto; min-width: 200px; padding: 6px; border-radius: 14px;
  background: rgba(255,255,255,.96); color: #1f2328; border: 1px solid rgba(15,23,42,.08);
  box-shadow: 0 16px 40px rgba(15,23,42,.18); font: 500 13px/1.3 ui-sans-serif, system-ui, sans-serif;
  -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px);
}
.menu[hidden] { display: none; }
.menu .title { padding: 6px 10px 4px; color: #6b7280; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; }
.menu button {
  all: unset; box-sizing: border-box; width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 8px 10px; border-radius: 9px; cursor: pointer;
}
.menu button:hover, .menu button:focus-visible { background: rgba(15,23,42,.06); }
.menu button.on { color: #4f46e5; }
.menu button svg { width: 16px; height: 16px; }
.msg {
  position: fixed; left: 0; top: 0; pointer-events: none; max-width: 260px; padding: 8px 12px; border-radius: 10px;
  background: #111827; color: #fff; font: 500 12px/1.35 ui-sans-serif, system-ui, sans-serif; box-shadow: 0 8px 24px rgba(0,0,0,.25);
}
.msg[hidden] { display: none; }
@media (prefers-color-scheme: dark) {
  .dock { --surface: rgba(30,31,36,.86); --border: rgba(255,255,255,.1); --fg: #ececf1; --muted: #9ca3af;
    --hover: rgba(255,255,255,.08); --accent: #a5b4fc; --accent-soft: rgba(165,180,252,.16); --shadow: 0 10px 30px rgba(0,0,0,.45); }
  .menu { background: rgba(30,31,36,.96); color: #ececf1; border-color: rgba(255,255,255,.1); }
  .menu button:hover { background: rgba(255,255,255,.08); }
  .menu button.on { color: #a5b4fc; }
}
@media (prefers-reduced-motion: reduce) {
  .dock, .items, .tip, .dot { transition: none !important; }
}
`;

interface Item { key: string; name: string; hint?: string; icon: string; on?: () => boolean; run: () => void | Promise<void> }

let host: HTMLElement | null = null;
let root: ShadowRoot;
let dock: HTMLElement;
let dot: HTMLButtonElement;
let items: HTMLElement;
let tip: HTMLElement;
let menu: HTMLElement;
let msg: HTMLElement;
let pos: DockPos = DEFAULT_POS;
let settings: Settings | null = null;
let pinned = false;
let hovering = false;
let dragging = false;
let collapseTimer = 0;
let idleTimer = 0;
let msgTimer = 0;
let hintTimer = 0;
let hintShown = false;
let wired = false;
let showing = false;

export function isDockShown(): boolean {
  return host !== null && host.isConnected;
}

export async function showDock(): Promise<void> {
  if (isDockShown() || showing || document.getElementById(HOST_ID)) return;
  showing = true;
  host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
  root = host.attachShadow({ mode: 'open' });
  root.append(Object.assign(document.createElement('style'), { textContent: CSS }));

  dot = h('button', { type: 'button', class: 'dot', 'aria-label': 'Lucid', 'aria-expanded': 'false' }) as HTMLButtonElement;
  dot.innerHTML = `<span>L</span><span class="badge">${ICONS.lock}</span>`;
  items = h('div', { class: 'items', role: 'toolbar', 'aria-label': 'Lucid' });
  dock = h('div', { class: 'dock' }, dot, items);
  tip = h('div', { class: 'tip', role: 'tooltip' });
  menu = h('div', { class: 'menu', role: 'menu', hidden: true });
  msg = h('div', { class: 'msg', role: 'status', hidden: true });
  root.append(dock, menu, tip, msg);
  // Keep the page from reacting to clicks and keys aimed at the dock.
  for (const type of ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'click', 'pointerdown', 'pointerup']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  const enter = () => {
    hovering = true;
    window.clearTimeout(collapseTimer);
    unfade();
    if (!dragging && !dock.classList.contains('expanded')) { expand(true); maybeHint(); }
  };
  const leave = () => {
    hovering = false;
    collapseTimer = window.setTimeout(() => { if (!pinned && !hovering && menu.hidden) { expand(false); hideTip(); } }, 450);
  };
  dock.addEventListener('mouseenter', enter);
  dock.addEventListener('mouseleave', leave);
  menu.addEventListener('mouseenter', enter);
  menu.addEventListener('mouseleave', leave);
  dot.addEventListener('mouseenter', () => { if (!dragging) showTip(dot, pinned ? 'Click to unlock' : 'Click to lock open', 'drag to move', !pinned && !hintShown); });
  dot.addEventListener('mouseleave', () => hideTip());
  dragBehaviour();

  document.documentElement.appendChild(host);
  pos = await loadPos();
  settings = await loadSettings();
  showing = false;
  render();
  place(false);
  addWindowListeners();
  if (wired) return;
  wired = true;

  onUiChange(() => { if (isDockShown()) render(); });
  onSettingsChanged((s) => { settings = s; if (isDockShown()) render(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]?.newValue && !dragging) { pos = changes[KEY].newValue as DockPos; place(true); }
  });
}

function addWindowListeners(): void {
  window.addEventListener('resize', onResize);
  window.addEventListener('mousemove', onMouseMove, { capture: true, passive: true });
  for (const t of ['wheel', 'scroll', 'touchmove']) window.addEventListener(t, onReading, { capture: true, passive: true });
  window.addEventListener('keydown', onKeyReading, true);
  window.addEventListener('pointerdown', onOutside, true);
  armIdle();
}

export function hideDock(): void {
  host?.remove();
  host = null;
  window.removeEventListener('resize', onResize);
  window.removeEventListener('mousemove', onMouseMove, true);
  for (const t of ['wheel', 'scroll', 'touchmove']) window.removeEventListener(t, onReading, true);
  window.removeEventListener('keydown', onKeyReading, true);
  window.removeEventListener('pointerdown', onOutside, true);
}

// The reading view and line guide are appended later; keep the dock on top.
export function raiseDock(): void {
  if (host && host.isConnected) document.documentElement.appendChild(host);
}

const onResize = () => place(false);

function expand(on: boolean): void {
  if (dock.classList.contains('expanded') === on) return;
  dock.classList.toggle('expanded', on);
  dot.setAttribute('aria-expanded', String(on));
  sizeItems();
  place(true);
  if (!on) menu.hidden = true;
}

// Animate the unfold by giving the item strip its natural length.
function sizeItems(): void {
  const vertical = dock.classList.contains('vertical');
  const open = dock.classList.contains('expanded');
  const len = open ? `${itemsLength()}px` : '0px';
  items.style.maxHeight = vertical ? len : '';
  items.style.maxWidth = vertical ? '' : len;
}

function itemsLength(): number {
  let n = 0;
  for (const el of items.children) n += (el as HTMLElement).classList.contains('sep') ? 5 : SIZE - 2 * PAD;
  return n + ITEM_GAP * Math.max(0, items.children.length - 1) + ITEM_GAP;
}

// ---------- contents ----------

function currentPreset(): string {
  return currentPresetId() ?? presetForHost(settings!, location.hostname).id;
}

function list(): Item[] {
  const open = isOpen();
  return [
    { key: 'read', name: open ? 'Turn reading view off' : 'Reading view', hint: 'Alt+Shift+R', icon: ICONS.read, on: () => isOpen(),
      run: async () => { if (isOpen()) closeOverlay(); else await openWith(currentPreset()); } },
    { key: 'preset', name: 'Presets', icon: ICONS.presets, run: () => togglePresetMenu() },
    { key: 'ruler', name: isRulerOn() ? 'Turn line guide off' : 'Line guide', hint: 'Alt+Shift+L', icon: ICONS.guide, on: () => isRulerOn(),
      run: () => setRuler(!isRulerOn()) },
    { key: 'aa', name: 'Text settings', icon: ICONS.text, on: () => isOpen() && isTypographyOpen(),
      run: async () => { if (!isOpen()) await openWith(currentPreset()); toggleTypography(); } },
    { key: 'panel', name: 'Outline & notes', hint: 'M', icon: ICONS.outline, on: () => isOpen() && isSideOpen(),
      run: async () => { if (!isOpen()) await openWith(currentPreset()); toggleSide(); } },
  ];
}

function render(): void {
  if (!settings) return;
  const buttons: HTMLElement[] = list().map((it) => {
    const on = !!it.on?.();
    const b = h('button', { type: 'button', 'data-dock': it.key, 'aria-label': it.name, 'aria-pressed': String(on), class: on ? 'on' : '' });
    b.innerHTML = it.icon;
    b.addEventListener('click', () => void run(it.run));
    b.addEventListener('mouseenter', () => showTip(b, it.name, it.hint));
    b.addEventListener('mouseleave', () => hideTip());
    b.addEventListener('focus', () => showTip(b, it.name, it.hint));
    b.addEventListener('blur', () => hideTip());
    return b;
  });
  const hide = h('button', { type: 'button', 'data-dock': 'hide', 'aria-label': 'Hide the dock on this page', class: 'close' });
  hide.innerHTML = ICONS.close;
  hide.addEventListener('click', () => hideDock());
  hide.addEventListener('mouseenter', () => showTip(hide, 'Hide on this page'));
  hide.addEventListener('mouseleave', () => hideTip());
  items.replaceChildren(...buttons, h('div', { class: 'sep' }), hide);
  dock.classList.toggle('pinned', pinned);
  if (!menu.hidden) renderPresetMenu();
  sizeItems();
}

function togglePresetMenu(): void {
  if (!menu.hidden) { menu.hidden = true; return; }
  renderPresetMenu();
  menu.hidden = false;
  placeBeside(menu, items.querySelector('[data-dock="preset"]') as HTMLElement);
  hideTip();
}

function renderPresetMenu(): void {
  const current = currentPreset();
  menu.replaceChildren(h('div', { class: 'title' }, 'Presets'), ...settings!.presets.map((p) => {
    const b = h('button', { type: 'button', role: 'menuitemradio', 'data-preset': p.id, 'aria-checked': String(p.id === current), class: p.id === current ? 'on' : '' },
      h('span', {}, p.name));
    if (p.id === current) b.insertAdjacentHTML('beforeend', ICONS.check);
    b.addEventListener('click', () => void run(async () => { menu.hidden = true; await openWith(p.id); }));
    return b;
  }));
}

function onOutside(e: Event): void {
  if (!menu.hidden && !e.composedPath().includes(host!)) menu.hidden = true;
}

async function openWith(presetId: string): Promise<void> {
  if (isOpen()) { applyPreset(presetId); return; }
  const article = extractArticle();
  if (!article) throw new Error("Couldn't find an article on this page.");
  await openOverlay(article, presetId);
}

// Runs a dock action and shows any error (e.g. no article) next to the dock.
async function run(fn: () => void | Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    say(String((err as Error)?.message ?? err));
  }
  render();
}

function say(text: string): void {
  hideTip();
  msg.textContent = text;
  msg.hidden = false;
  placeBeside(msg, dock);
  window.clearTimeout(msgTimer);
  msgTimer = window.setTimeout(() => { msg.hidden = true; }, 3500);
}

// ---------- tooltips ----------

function showTip(anchor: HTMLElement, text: string, hint?: string, accent = false): void {
  if (dragging) return;
  tip.replaceChildren(text, ...(hint ? [h('span', { class: 'key' }, hint)] : []));
  tip.classList.toggle('hint', accent);
  placeBeside(tip, anchor);
  tip.classList.add('show');
}

function hideTip(): void {
  tip.classList.remove('show');
}

// First unfold by hover: point out that a click keeps it open.
function maybeHint(): void {
  if (pinned || hintShown) return;
  window.clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => {
    if (!dock.classList.contains('expanded') || pinned || dragging || tip.classList.contains('show')) return;
    showTip(dot, 'Click to lock open', 'drag to move', true);
    hintShown = true;
    window.setTimeout(() => { if (tip.classList.contains('hint')) hideTip(); }, 2200);
  }, 350);
}

// Puts a floating element beside an anchor, on the side away from the dock's edge.
function placeBeside(el: HTMLElement, anchor: HTMLElement): void {
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth, ht = el.offsetHeight;
  const W = window.innerWidth, H = window.innerHeight;
  let x: number, y: number;
  switch (pos.edge) {
    case 'right': x = r.left - w - 10; y = r.top + r.height / 2 - ht / 2; break;
    case 'left': x = r.right + 10; y = r.top + r.height / 2 - ht / 2; break;
    case 'top': x = r.left + r.width / 2 - w / 2; y = r.bottom + 10; break;
    default: x = r.left + r.width / 2 - w / 2; y = r.top - ht - 10;
  }
  x = Math.max(8, Math.min(W - w - 8, x));
  y = Math.max(8, Math.min(H - ht - 8, y));
  el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
}

// ---------- position ----------

let x = 0, y = 0;

function setXY(nx: number, ny: number): void {
  x = nx; y = ny;
  dock.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
}

function place(animate: boolean): void {
  if (!host) return;
  const vertical = pos.edge === 'left' || pos.edge === 'right';
  dock.classList.toggle('vertical', vertical);
  for (const e of ['left', 'right', 'top', 'bottom']) dock.classList.toggle(`edge-${e}`, pos.edge === e);
  if (!animate) dock.style.transition = 'none';
  sizeItems();
  const W = window.innerWidth, H = window.innerHeight;
  // The dot stays where it was dropped and the buttons unfold after it, so the
  // dot never moves out from under the mouse. Clamp using the unfolded length.
  const across = SIZE;
  const along = SIZE + itemsLength();
  const half = SIZE / 2;
  const clamp = (v: number, max: number) => Math.max(GAP, Math.min(max - GAP, v));
  let nx: number, ny: number;
  if (vertical) {
    ny = clamp(pos.offset * H - half, H - along);
    nx = pos.edge === 'left' ? GAP : W - across - GAP;
    // Don't sit on top of the side panel.
    if (pos.edge === 'right' && isOpen() && isSideOpen()) nx = W - 12 - Math.min(320, W - 24) - 10 - across;
  } else {
    nx = clamp(pos.offset * W - half, W - along);
    ny = pos.edge === 'top' ? GAP : H - across - GAP;
  }
  setXY(nx, ny);
  if (!animate) { void dock.offsetWidth; dock.style.transition = ''; }
  if (!msg.hidden) placeBeside(msg, dock);
}

async function loadPos(): Promise<DockPos> {
  const p = (await chrome.storage.local.get(KEY))[KEY] as DockPos | undefined;
  return p && ['left', 'right', 'top', 'bottom'].includes(p.edge) ? p : DEFAULT_POS;
}

// Click the dot = lock open / unlock. Drag it = move the dock with the pointer;
// on release it glides to the nearest edge.
function dragBehaviour(): void {
  let start: { px: number; py: number; x: number; y: number } | null = null;
  let moved = false;
  let frame = 0;
  let last = { x: 0, y: 0 };
  dot.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    start = { px: e.clientX, py: e.clientY, x, y };
    moved = false;
    try { dot.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
  });
  dot.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.px, dy = e.clientY - start.py;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    if (!moved) {
      moved = true;
      dragging = true;
      hideTip();
      menu.hidden = true;
      dock.classList.add('dragging');
      expand(false);
    }
    last = { x: start.x + dx, y: start.y + dy };
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; setXY(last.x, last.y); });
  });
  const end = (e: PointerEvent) => {
    if (!start) return;
    start = null;
    if (!moved) return;
    cancelAnimationFrame(frame);
    frame = 0;
    dock.classList.remove('dragging');
    pos = snap(e.clientX, e.clientY);
    place(true);
    void chrome.storage.local.set({ [KEY]: pos });
    window.setTimeout(() => { dragging = false; }, 50);
  };
  dot.addEventListener('pointerup', end);
  dot.addEventListener('pointercancel', end);
  dot.addEventListener('click', (e) => {
    if (moved) { moved = false; e.preventDefault(); return; }
    pinned = !pinned;
    dock.classList.toggle('pinned', pinned);
    expand(pinned || hovering);
    showTip(dot, pinned ? 'Locked open' : 'Unlocked', pinned ? 'click to unlock' : undefined);
  });
}

export function snap(px: number, py: number): DockPos {
  const W = window.innerWidth, H = window.innerHeight;
  const d = { left: px, right: W - px, top: py, bottom: H - py };
  const edge = (Object.keys(d) as DockEdge[]).reduce((a, b) => (d[b] < d[a] ? b : a));
  const offset = edge === 'left' || edge === 'right' ? py / H : px / W;
  return { edge, offset: Math.max(0, Math.min(1, offset)) };
}

// ---------- fade while reading ----------

function fade(): void {
  if (hovering || pinned || !host || !menu.hidden) return;
  dock.classList.add('faded');
}

function unfade(): void {
  dock?.classList.remove('faded');
  armIdle();
}

function armIdle(): void {
  window.clearTimeout(idleTimer);
  idleTimer = window.setTimeout(fade, IDLE_FADE_MS);
}

function onMouseMove(): void {
  if (dock.classList.contains('faded')) dock.classList.remove('faded');
  armIdle();
}

function onReading(): void { fade(); }

function onKeyReading(e: KeyboardEvent): void {
  if ([' ', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'j', 'k'].includes(e.key)) fade();
}
