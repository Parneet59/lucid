import { h } from './dom';
import { onUiChange } from './events';
import { extractArticle } from './extract';
import { applyPreset, closeOverlay, currentPresetId, isOpen, isSideOpen, isTypographyOpen, openOverlay, toggleSide, toggleTypography } from './overlay';
import { isRulerOn, setRuler } from './ruler';
import { loadSettings, onSettingsChanged, presetForHost, type Settings } from '../shared/settings';

// The floating dock: a dot at the screen edge that expands into quick controls.
// Drag it to any edge; it snaps there and remembers where. It fades while you
// read and comes back when the mouse moves.

export type DockEdge = 'left' | 'right' | 'top' | 'bottom';
interface DockPos { edge: DockEdge; offset: number } // offset: 0..1 along the edge

const KEY = 'dock';
const HOST_ID = 'lucid-dock-host';
const DEFAULT_POS: DockPos = { edge: 'right', offset: 0.5 };
const IDLE_FADE_MS = 3000;
const GAP = 10;

const CSS = `
:host { all: initial; }
.dock {
  position: fixed; pointer-events: auto; display: flex; align-items: center; gap: 4px;
  font: 13px/1.2 system-ui, sans-serif; color: #1d1d1f;
  background: rgba(255,255,255,.96); border: 1px solid rgba(0,0,0,.12);
  border-radius: 999px; box-shadow: 0 4px 18px rgba(0,0,0,.18);
  transition: opacity .35s ease; padding: 4px; user-select: none;
}
.dock.vertical { flex-direction: column; align-items: stretch; border-radius: 18px; }
/* Keep the dot against the screen edge so it doesn't move when the dock unfolds. */
.dock.edge-right .dot { align-self: flex-end; }
.dock.edge-left .dot { align-self: flex-start; }
.dock.faded { opacity: .18; }
.dock.dragging { transition: none; opacity: .9; cursor: grabbing; }
.dot {
  all: unset; box-sizing: border-box; width: 28px; height: 28px; border-radius: 50%; cursor: grab;
  display: grid; place-items: center; background: #1a5fb4; color: #fff; font-weight: 700; font-size: 13px; flex: none;
  touch-action: none;
}
.dot:focus-visible { outline: 2px solid #1a5fb4; outline-offset: 2px; }
.items { display: flex; align-items: center; gap: 4px; }
.dock.vertical .items { flex-direction: column; align-items: stretch; }
.dock:not(.expanded) .items { display: none; }
.items button, .items select {
  all: unset; box-sizing: border-box; padding: 6px 10px; border-radius: 999px; cursor: pointer; white-space: nowrap;
  font: inherit; color: inherit; text-align: center;
}
.items select { padding-right: 6px; max-width: 150px; text-align: left; }
.dock.vertical .items select { text-align-last: center; }
.items select option { color: #1d1d1f; }
.items button:hover, .items select:hover, .items button:focus-visible, .items select:focus-visible { background: rgba(0,0,0,.07); }
.items button.on { background: #1a5fb4; color: #fff; }
.items button:disabled { opacity: .4; cursor: default; }
.items .close { color: #777; padding: 6px 8px; }
.msg {
  position: fixed; pointer-events: none; max-width: 260px; padding: 6px 10px; border-radius: 8px;
  background: #1d1d1f; color: #fff; font: 12px/1.3 system-ui, sans-serif; box-shadow: 0 4px 16px rgba(0,0,0,.25);
}
.msg[hidden] { display: none; }
@media (prefers-color-scheme: dark) {
  .dock { background: rgba(32,33,36,.96); color: #e8e8e8; border-color: rgba(255,255,255,.14); }
  .items button:hover, .items select:hover { background: rgba(255,255,255,.1); }
}
`;

let host: HTMLElement | null = null;
let dock: HTMLElement;
let items: HTMLElement;
let msg: HTMLElement;
let pos: DockPos = DEFAULT_POS;
let settings: Settings | null = null;
let pinned = false;
let hovering = false;
let collapseTimer = 0;
let idleTimer = 0;
let msgTimer = 0;
let wired = false;

export function isDockShown(): boolean {
  return host !== null && host.isConnected;
}

let showing = false;
export async function showDock(): Promise<void> {
  if (isDockShown() || showing || document.getElementById(HOST_ID)) return;
  showing = true;
  host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
  const root = host.attachShadow({ mode: 'open' });
  root.append(Object.assign(document.createElement('style'), { textContent: CSS }));

  const dot = h('button', { type: 'button', class: 'dot', 'aria-label': 'Lucid controls (drag to move)', title: 'Lucid. Click to pin open, drag to move.' }, 'L');
  items = h('div', { class: 'items', role: 'toolbar', 'aria-label': 'Lucid' });
  dock = h('div', { class: 'dock' }, dot, items);
  msg = h('div', { class: 'msg', role: 'status', hidden: true });
  root.append(dock, msg);
  // Keep the page from reacting to clicks and keys aimed at the dock.
  for (const type of ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'click', 'pointerdown', 'pointerup']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  dock.addEventListener('mouseenter', () => { hovering = true; window.clearTimeout(collapseTimer); expand(true); unfade(); });
  dock.addEventListener('mouseleave', () => {
    hovering = false;
    collapseTimer = window.setTimeout(() => { if (!pinned && !hovering && !selectFocused(root)) expand(false); }, 500);
  });
  dragBehaviour(dot);

  document.documentElement.appendChild(host);
  pos = await loadPos();
  settings = await loadSettings();
  showing = false;
  render();
  place();
  addWindowListeners();
  if (wired) return;
  wired = true;

  onUiChange(() => { if (isDockShown()) render(); });
  onSettingsChanged((s) => { settings = s; if (isDockShown()) render(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]?.newValue) { pos = changes[KEY].newValue as DockPos; place(); }
  });
}

function addWindowListeners(): void {
  window.addEventListener('resize', place);
  window.addEventListener('mousemove', onMouseMove, { capture: true, passive: true });
  for (const t of ['wheel', 'scroll', 'touchmove']) window.addEventListener(t, onReading, { capture: true, passive: true });
  window.addEventListener('keydown', onKeyReading, true);
  armIdle();
}

export function hideDock(): void {
  host?.remove();
  host = null;
  window.removeEventListener('resize', place);
  window.removeEventListener('mousemove', onMouseMove, true);
  for (const t of ['wheel', 'scroll', 'touchmove']) window.removeEventListener(t, onReading, true);
  window.removeEventListener('keydown', onKeyReading, true);
}

// The reading view and ruler are appended later; keep the dock on top.
export function raiseDock(): void {
  if (host && host.isConnected) document.documentElement.appendChild(host);
}

function selectFocused(root: ShadowRoot): boolean {
  return root.activeElement?.tagName === 'SELECT';
}

function expand(on: boolean): void {
  if (dock.classList.contains('expanded') === on) return;
  dock.classList.toggle('expanded', on);
  place();
}

function render(): void {
  if (!settings) return;
  const open = isOpen();
  const current = currentPresetId() ?? presetForHost(settings, location.hostname).id;
  const btn = (key: string, label: string, title: string, on: boolean, fn: () => void, disabled = false) =>
    h('button', { type: 'button', 'data-dock': key, title, class: on ? 'on' : '', 'aria-pressed': String(on), disabled, onclick: fn }, label);

  const select = h('select', {
    'data-dock': 'preset', title: 'Preset (opens reading view)', 'aria-label': 'Preset',
    onchange: (e: Event) => void run(async () => { await openWith((e.target as HTMLSelectElement).value); }),
  });
  for (const p of settings.presets) select.append(h('option', { value: p.id, selected: p.id === current }, p.name));

  items.replaceChildren(
    btn('read', 'Reading view', 'Reading view on/off (Alt+Shift+R)', open, () => void run(async () => {
      if (isOpen()) closeOverlay(); else await openWith(current);
    })),
    select,
    btn('ruler', 'Ruler', 'Reading ruler on/off (Alt+Shift+L)', isRulerOn(), () => void run(() => setRuler(!isRulerOn()))),
    btn('aa', 'Aa', 'Text settings', open && isTypographyOpen(), () => void run(async () => {
      if (!isOpen()) await openWith(current);
      toggleTypography();
    })),
    btn('panel', 'Panel', 'Contents and highlights (m)', open && isSideOpen(), () => void run(async () => {
      if (!isOpen()) await openWith(current);
      toggleSide();
    })),
    btn('hide', '×', 'Hide the dock on this page', false, () => hideDock()),
  );
  items.lastElementChild!.classList.add('close');
  place();
}

async function openWith(presetId: string): Promise<void> {
  if (isOpen()) { applyPreset(presetId); return; }
  const article = extractArticle();
  if (!article) throw new Error("Couldn't find an article on this page.");
  await openOverlay(article, presetId);
}

// Runs a dock action and shows any error (e.g. no article) next to the dock.
async function run(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    say(String((err as Error)?.message ?? err));
  }
  render();
}

function say(text: string): void {
  msg.textContent = text;
  msg.hidden = false;
  placeMsg();
  window.clearTimeout(msgTimer);
  msgTimer = window.setTimeout(() => { msg.hidden = true; }, 3500);
}

// ---------- position ----------

function place(): void {
  if (!host) return;
  const vertical = pos.edge === 'left' || pos.edge === 'right';
  dock.classList.toggle('vertical', vertical);
  for (const e of ['left', 'right', 'top', 'bottom']) dock.classList.toggle(`edge-${e}`, pos.edge === e);
  const w = dock.offsetWidth, hgt = dock.offsetHeight;
  const W = window.innerWidth, H = window.innerHeight;
  const clamp = (v: number, max: number) => Math.max(GAP, Math.min(max - GAP, v));
  let left: number, top: number;
  // The dot stays where it was dropped; the controls unfold after it, so
  // hovering never moves the dot out from under the mouse.
  const DOT_HALF = 18; // 4px padding + half of the 28px dot
  if (vertical) {
    top = clamp(pos.offset * H - DOT_HALF, H - hgt);
    left = pos.edge === 'left' ? GAP : W - w - GAP;
    // Don't sit on top of the side panel.
    if (pos.edge === 'right' && isOpen() && isSideOpen()) left -= Math.min(320, W * 0.9);
  } else {
    left = clamp(pos.offset * W - DOT_HALF, W - w);
    top = pos.edge === 'top' ? GAP : H - hgt - GAP;
  }
  dock.style.left = `${Math.round(left)}px`;
  dock.style.top = `${Math.round(top)}px`;
  if (!msg.hidden) placeMsg();
}

function placeMsg(): void {
  const r = dock.getBoundingClientRect();
  const mw = Math.min(260, msg.offsetWidth || 200);
  let left = pos.edge === 'right' ? r.left - mw - 8 : pos.edge === 'left' ? r.right + 8 : r.left;
  let top = pos.edge === 'bottom' ? r.top - 40 : pos.edge === 'top' ? r.bottom + 8 : r.top;
  left = Math.max(8, Math.min(window.innerWidth - mw - 8, left));
  top = Math.max(8, top);
  msg.style.left = `${left}px`;
  msg.style.top = `${top}px`;
}

async function loadPos(): Promise<DockPos> {
  const p = (await chrome.storage.local.get(KEY))[KEY] as DockPos | undefined;
  return p && ['left', 'right', 'top', 'bottom'].includes(p.edge) ? p : DEFAULT_POS;
}

// Click the dot = pin open/closed. Drag it = move the dock; snaps to the nearest edge.
function dragBehaviour(dot: HTMLElement): void {
  let start: { x: number; y: number; left: number; top: number } | null = null;
  let moved = false;
  dot.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const r = dock.getBoundingClientRect();
    start = { x: e.clientX, y: e.clientY, left: r.left, top: r.top };
    moved = false;
    dot.setPointerCapture(e.pointerId);
  });
  dot.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    if (!moved) { moved = true; dock.classList.add('dragging'); expand(false); }
    dock.style.left = `${start.left + dx}px`;
    dock.style.top = `${start.top + dy}px`;
  });
  const end = (e: PointerEvent) => {
    if (!start) return;
    start = null;
    if (!moved) return;
    dock.classList.remove('dragging');
    pos = snap(e.clientX, e.clientY);
    place();
    void chrome.storage.local.set({ [KEY]: pos });
  };
  dot.addEventListener('pointerup', end);
  dot.addEventListener('pointercancel', end);
  dot.addEventListener('click', (e) => {
    if (moved) { moved = false; e.preventDefault(); return; }
    pinned = !pinned;
    expand(pinned || hovering);
  });
}

export function snap(x: number, y: number): DockPos {
  const W = window.innerWidth, H = window.innerHeight;
  const d = { left: x, right: W - x, top: y, bottom: H - y };
  const edge = (Object.keys(d) as DockEdge[]).reduce((a, b) => (d[b] < d[a] ? b : a));
  const offset = edge === 'left' || edge === 'right' ? y / H : x / W;
  return { edge, offset: Math.max(0, Math.min(1, offset)) };
}

// ---------- fade while reading ----------

function fade(): void {
  if (hovering || pinned || !host) return;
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
