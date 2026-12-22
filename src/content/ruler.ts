import { onUiChange, uiChanged } from './events';
import { ICONS } from './icons';
import { MOTION_CSS, reducedMotion, watchMotion } from './motion';
import { DEFAULT_RULER, isTint, loadSettings, onSettingsChanged, tintRgb, type RulerSettings } from '../shared/settings';

// Reading guide: a band across the window, either a tinted Line ruler or a
// clear Focus guide with everything around it dimmed.
// It sits in its own shadow host above everything (the page and the reading
// view) and ignores the mouse, so it never gets in the way of clicks or selection.

let host: HTMLElement | null = null;
// While the selection toolbar or an AI card is open the guide steps aside (fades out), so
// neither the dimming nor the tint sits over them; it comes back when they close.
const pausedBy = new Set<object>();
function applyPause(): void {
  if (!host) return;
  host.style.transition = reducedMotion() ? 'none' : 'opacity .18s cubic-bezier(.22,.61,.36,1)';
  host.style.opacity = pausedBy.size ? '0' : '';
}
export function pauseGuide(owner: object, on: boolean): void {
  if (on) pausedBy.add(owner); else pausedBy.delete(owner);
  applyPause();
}
// A small "Turn off reading guide" button, top left, in its own host: the
// guide's host ignores the mouse and blends with the page.
let offHost: HTMLElement | null = null;
let band: HTMLElement | null = null;
let opts: RulerSettings = DEFAULT_RULER;
let mouseY = window.innerHeight * 0.4;
let mouseX = window.innerWidth / 2;
let listening = false;
// Eased following: the band glides toward its target once per frame, so it
// moves with the cursor without stepping or lagging behind.
let currentY: number | null = null;
let targetY = 0;
let currentX = 0;
let targetX = 0;
let raf = 0;
const EASE = 0.42; // share of the remaining distance covered each frame

const CSS = `
:host { all: initial; }
.band {
  position: fixed; left: 0; right: 0; top: 0; pointer-events: none; will-change: transform;
  /* soft edges, like a highlighter swipe */
  --c: 255, 226, 90;
  background: linear-gradient(to bottom,
    rgba(var(--c), 0) 0%, rgba(var(--c), .55) 22%,
    rgba(var(--c), .55) 78%, rgba(var(--c), 0) 100%);
  transition: height .15s ease;
}
.band.words { right: auto; border-radius: 10px; }
.band.dim { box-shadow: 0 0 0 100vmax rgba(0, 0, 0, var(--dim, .28)); }
`;

// How the guide looks, shared with the live preview in its dock panel.
export function guideLook(o: RulerSettings, darkPage = false): { background: string; dim: string | null } {
  // Focus: a lit band (a faint lift, visible on dark themes) with the rest of the page dimmed heavily.
  if (o.style === 'focus') return { background: 'rgba(255, 255, 255, .06)', dim: (0.4 + (o.dimness / 100) * 0.55).toFixed(2) };
  // On a dark page the band lightens what's under it (screen), at a little under half the strength,
  // so it shows as clearly as on a light page and light text stays readable.
  const a = ((o.opacity / 100) * (darkPage ? 0.45 : 1)).toFixed(2);
  const c = tintRgb(isTint(o.color) ? o.color : 'yellow');
  return { background: `linear-gradient(to bottom, rgba(${c}, 0) 0%, rgba(${c}, ${a}) 22%, rgba(${c}, ${a}) 78%, rgba(${c}, 0) 100%)`, dim: null };
}

export function isRulerOn(): boolean {
  return host !== null && host.isConnected;
}

export async function setRuler(on: boolean): Promise<void> {
  if (on === isRulerOn()) return;
  if (!on) {
    host?.remove();
    host = null;
    offHost?.remove();
    offHost = null;
    band = null;
    cancelAnimationFrame(raf);
    raf = 0;
    currentY = null;
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('resize', place);
    window.removeEventListener('resize', placeOffButton);
    uiChanged();
    return;
  }
  opts = (await loadSettings()).ruler;
  host = document.createElement('div');
  host.id = 'lucid-ruler-host';
  // multiply on the host blends the band with whatever is underneath, so dark
  // text stays dark and only the background turns yellow.
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; mix-blend-mode: multiply;';
  const root = host.attachShadow({ mode: 'open' });
  watchMotion(host);
  root.append(Object.assign(document.createElement('style'), { textContent: CSS + MOTION_CSS }));
  band = document.createElement('div');
  band.className = 'band';
  root.append(band);
  // Last in <html> so it stacks above the reading view (same z-index).
  document.documentElement.appendChild(host);
  applyPause();
  mountOffButton();
  raiseRuler();
  window.addEventListener('mousemove', onMove, { capture: true, passive: true });
  window.addEventListener('resize', place);
  window.addEventListener('resize', placeOffButton);
  if (!listening) {
    listening = true;
    onSettingsChanged((s) => { opts = s.ruler; place(); });
    onUiChange(() => { placeOffButton(); place(); }); // a side panel opened or closed, or the reading theme changed
  }
  place();
  uiChanged();
}

// The reading view is appended after the ruler; keep the ruler on top.
// In reading view the header stays above the guide, so its tools aren't dimmed.
export function raiseRuler(): void {
  const dockHost = document.getElementById('lucid-dock-host');
  const reader = document.getElementById('lucid-reader-host');
  // Slot the guide in under the header rather than moving the header: a moved host
  // restarts its styles, and a switch mid-glide in its panel would snap.
  if (host && dockHost && reader && reader.compareDocumentPosition(dockHost) & Node.DOCUMENT_POSITION_FOLLOWING) dockHost.before(host);
  else if (host) {
    document.documentElement.appendChild(host);
    if (dockHost && reader) document.documentElement.appendChild(dockHost);
  }
  if (offHost) document.documentElement.appendChild(offHost);
}

const OFF_CSS = `
:host { all: initial; }
button {
  all: unset; box-sizing: border-box; position: fixed; top: 8px; left: 12px; height: 36px; padding: 0 14px 0 10px;
  display: inline-flex; align-items: center; gap: 6px; border-radius: 8px; cursor: pointer;
  background: #ffffff; color: #1e293b; border: 1px solid #d1d5db;
  box-shadow: 0 4px 8px -1px rgba(0,0,0,.10), 0 2px 4px -2px rgba(0,0,0,.10); font: 500 13px/1 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif;
}
button:hover { background: #eef2ff; }
button:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
@media (prefers-color-scheme: dark) { /* Lucid's UI follows the system's dark setting */
  button { background: #1e293b; color: #e2e8f0; border-color: #475569; box-shadow: 0 4px 8px -1px rgba(0,0,0,.4), 0 2px 4px -2px rgba(0,0,0,.4); }
  button:hover { background: #273449; }
  button:focus-visible { outline-color: #818cf8; }
}
svg { width: 16px; height: 16px; flex: none; }
svg.g { display: none; }
/* Narrow windows: just the guide's icon, shown as on (beside the header's own × it must not read as Close). */
@media (max-width: 640px) {
  button { width: 36px; padding: 0; justify-content: center; background: #e0e7ff; color: #4338ca; border-color: #a5b4fc; }
  .t, svg.x { display: none; } svg.g { display: block; width: 18px; height: 18px; }
}
@media (max-width: 640px) and (prefers-color-scheme: dark) {
  button { background: #334155; color: #c7d2fe; border-color: #818cf8; }
}
`;

function mountOffButton(): void {
  offHost = document.createElement('div');
  offHost.id = 'lucid-guide-off-host';
  offHost.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; z-index: 2147483647;';
  const root = offHost.attachShadow({ mode: 'open' });
  const b = document.createElement('button');
  b.type = 'button';
  b.title = 'Turn off reading guide';
  b.setAttribute('aria-label', 'Turn off guide');
  b.innerHTML = `${ICONS.close.replace('<svg', '<svg class="x"')}${ICONS.lineGuide.replace('<svg', '<svg class="g"')}<span class="t">Turn off guide</span>`;
  b.addEventListener('click', () => void setRuler(false));
  root.append(Object.assign(document.createElement('style'), { textContent: OFF_CSS }), b);
  document.documentElement.appendChild(offHost);
}

// Top left, or beside the Outline & Highlights panel while that's open, so it never covers
// the panel's tabs. With no room between the panel and the header's tools it steps aside:
// the header's Reading guide button still turns the guide off.
let offFrame = 0;
function placeOffButton(): void {
  cancelAnimationFrame(offFrame);
  offFrame = requestAnimationFrame(() => { // once the panel and the header are in place
    const b = offHost?.shadowRoot?.querySelector('button');
    if (!b) return;
    const inside = (id: string, sel: string) => document.getElementById(id)?.shadowRoot?.querySelector<HTMLElement>(sel);
    const panel = inside('lucid-reader-host', '.lucid-side:not([hidden])') ?? inside('lucid-page-panel-host', '.panel');
    const left = 12 + (panel?.offsetWidth ?? 0);
    b.style.left = `${left}px`;
    const tools = inside('lucid-dock-host', '.dock.rail [data-dock]')?.getBoundingClientRect().left ?? window.innerWidth;
    b.style.visibility = panel && left + b.offsetWidth + 8 > tools ? 'hidden' : '';
  });
}

const follows = () => opts.mode === 'follow';

function onMove(e: MouseEvent): void {
  mouseY = e.clientY;
  mouseX = e.clientX;
  if (follows()) place();
}

// Is what's under the guide dark? Reader View's page, or else the site's own background.
function pageIsDark(): boolean {
  const reader = document.getElementById('lucid-reader-host')?.shadowRoot?.querySelector('.lucid-scroller');
  const els = reader ? [reader] : [document.body, document.documentElement];
  for (const el of els) {
    if (!el) continue;
    const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.map(Number);
    if (!m || m.length < 3 || m[3] === 0) continue; // transparent: look further out
    const [r, g, b] = m.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.2;
  }
  return false; // no color set: the browser's white
}

function place(): void {
  if (!band) return;
  const ht = opts.height;
  const center = follows() ? mouseY : (window.innerHeight * opts.position) / 100;
  // Few words: a short window centered on the cursor (or the middle of the window when it stays put).
  const words = opts.span === 'words';
  const w = words ? Math.min(opts.width, window.innerWidth - 16) : 0;
  band.classList.toggle('words', words);
  band.style.width = words ? `${w}px` : '';
  const cx = follows() ? mouseX : window.innerWidth / 2;
  targetX = words ? Math.max(8, Math.min(window.innerWidth - w - 8, cx - w / 2)) : 0;
  const dark = pageIsDark();
  const look = guideLook(opts, dark);
  band.classList.toggle('dim', look.dim !== null);
  // The tint blends into the page: multiply keeps dark text dark on a light page, and screen keeps light
  // text light on a dark one (multiply can only darken, so there it hardly showed). The focus dimming
  // and its lit band sit on top as they are.
  if (host) host.style.mixBlendMode = look.dim !== null ? 'normal' : dark ? 'screen' : 'multiply';
  band.style.height = `${ht}px`;
  band.style.background = look.background;
  if (look.dim) band.style.setProperty('--dim', look.dim);
  targetY = center - ht / 2;
  // First show, or a fixed band: jump straight there.
  if (currentY === null || !follows() || reducedMotion()) {
    currentY = targetY;
    currentX = targetX;
    apply();
    return;
  }
  if (!raf) raf = requestAnimationFrame(step);
}

function step(): void {
  raf = 0;
  if (currentY === null) return;
  const dy = targetY - currentY;
  currentY = Math.abs(dy) < 0.5 ? targetY : currentY + dy * EASE;
  const dx = targetX - currentX;
  currentX = Math.abs(dx) < 0.5 ? targetX : currentX + dx * EASE;
  apply();
  if (currentY !== targetY || currentX !== targetX) raf = requestAnimationFrame(step);
}

function apply(): void {
  if (band && currentY !== null) band.style.transform = `translate3d(${currentX.toFixed(1)}px, ${currentY.toFixed(1)}px, 0)`;
}
