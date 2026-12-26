import { onUiChange, uiChanged } from './events';
import { ICONS } from './icons';
import { MOTION_CSS, reducedMotion, watchMotion } from './motion';
import { heightKey, isFullWidth, widthKey } from '../shared/guidespec';
import { DEFAULT_RULER, guideRgb, loadSettings, onSettingsChanged, type RulerSettings } from '../shared/settings';

// Reading guide: either a Tinted line (a strip of color over the line) or a
// Focus window (a clear area with everything around it dimmed).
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
// How dark the Focus window makes everything around it right now ("0.79"), or null when nothing is
// dimmed (off, Tinted line, or paused). Reading view's header follows it, so it darkens with the page.
let dimNow: string | null = null;
let onDim: ((dim: string | null, animate: boolean) => void) | null = null;
export const guideDim = () => dimNow;
export function onGuideDim(fn: typeof onDim): void { onDim = fn; }
function tellDim(animate: boolean): void {
  const dim = host && !pausedBy.size ? guideLook(opts).dim : null;
  if (dim === dimNow) return;
  dimNow = dim;
  onDim?.(dim, animate);
}
export function pauseGuide(owner: object, on: boolean): void {
  if (on) pausedBy.add(owner); else pausedBy.delete(owner);
  applyPause();
  tellDim(true);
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
  /* Always there, clear until dimmed: the dimming fades in and out as the mode changes. */
  box-shadow: 0 0 0 100vmax rgba(0, 0, 0, 0);
  transition: height .15s ease, box-shadow .22s ease;
}
.band.sized { right: auto; border-radius: 10px; }
.band.dim { box-shadow: 0 0 0 100vmax rgba(0, 0, 0, var(--dim, .28)); }
`;

// How the guide looks, shared with the live preview in its dock panel.
export function guideLook(o: RulerSettings, darkPage = false): { background: string; dim: string | null } {
  // Focus window: a lit band (a faint lift, visible on dark themes) with the rest of the page dimmed heavily.
  if (o.style === 'focus') return { background: 'rgba(255, 255, 255, .06)', dim: (0.4 + (o.dimness / 100) * 0.55).toFixed(2) };
  // On a dark page the band lightens what's under it (screen), at a little under half the strength,
  // so it shows as clearly as on a light page and light text stays readable.
  const a = ((o.opacity / 100) * (darkPage ? 0.45 : 1)).toFixed(2);
  const c = guideRgb(o.color);
  return { background: `linear-gradient(to bottom, rgba(${c}, 0) 0%, rgba(${c}, ${a}) 22%, rgba(${c}, ${a}) 78%, rgba(${c}, 0) 100%)`, dim: null };
}

export function isRulerOn(): boolean {
  return host !== null && host.isConnected;
}

// Exiting Reader View brings back the page as it was: a guide turned on in there goes with it, and
// one that was already on for the web page stays (user, 2026-12-23).
let startedInReader = false;
export function rulerReaderClosed(): void {
  if (startedInReader) void setRuler(false);
  startedInReader = false;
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
    tellDim(false); // the dimming goes at once, and the header with it
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('resize', place);
    window.removeEventListener('resize', placeOffButton);
    uiChanged();
    return;
  }
  startedInReader = !!document.getElementById('lucid-reader-host');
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

// Solid indigo (user, 2026-12-23: more noticeable), so it stands out on any theme and over
// the dimming; a ring spreads from it once as the guide comes on, then it stays still.
const OFF_CSS = `
:host { all: initial; }
button {
  all: unset; box-sizing: border-box; position: fixed; top: 6px; left: 12px; height: 40px; padding: 0 16px 0 12px;
  display: inline-flex; align-items: center; gap: 8px; border-radius: 16px; corner-shape: squircle; cursor: pointer;
  border: 1px solid transparent; /* an edge in Windows high contrast */
  background: #4f46e5; color: #ffffff; --ring: 79, 70, 229;
  box-shadow: 0 0 0 1px rgba(255,255,255,.35), 0 4px 12px rgba(0,0,0,.28); font: 600 14px/1 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif;
  transition: background-color .15s ease; animation: in .22s cubic-bezier(.22,.61,.36,1);
}
button::before { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; animation: ring .9s .25s cubic-bezier(.22,.61,.36,1); }
@keyframes in { from { opacity: 0; translate: 0 -6px; } }
@keyframes ring { from { box-shadow: 0 0 0 0 rgba(var(--ring), .55); } to { box-shadow: 0 0 0 14px rgba(var(--ring), 0); } }
button.placed { transition: background-color .15s ease, left .32s cubic-bezier(.32,.72,0,1); } /* moves over with the side panel */
/* In reading view's header it lines up with the tools: same height, same margin, flat on the bar. */
button.bar { top: 8px; height: 36px; box-shadow: none; }
button:hover { background: #4338ca; }
button:focus-visible { outline: 2px solid #ffffff; outline-offset: -4px; }
@media (prefers-color-scheme: dark) { /* Lucid's UI follows the system's dark setting */
  button { background: #818cf8; color: #0f172a; --ring: 129, 140, 248; }
  button:hover { background: #a5b4fc; }
  button:focus-visible { outline-color: #0f172a; }
}
svg { width: 18px; height: 18px; flex: none; }
svg.g { display: none; }
/* Narrow windows: just the guide's icon (beside the header's own × it must not read as Close). */
@media (max-width: 640px) {
  button { width: 40px; padding: 0; justify-content: center; }
  button.bar { width: 36px; }
  .t, svg.x { display: none; } svg.g { display: block; width: 20px; height: 20px; }
}
button.bar.small { width: 36px; padding: 0; justify-content: center; }
button.small :is(.t, svg.x) { display: none; } button.small svg.g { display: block; width: 20px; height: 20px; }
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
  root.append(Object.assign(document.createElement('style'), { textContent: OFF_CSS + MOTION_CSS }), b);
  watchMotion(offHost);
  document.documentElement.appendChild(offHost);
}

// Top left: beside the logo in reading view's header, or beside the page's Outline & Highlights panel
// while that's open, so it never covers its tabs. Short of room it shrinks to its icon, then steps aside:
// the header's Reading guide button still turns the guide off.
let offFrame = 0;
function placeOffButton(): void {
  cancelAnimationFrame(offFrame);
  offFrame = requestAnimationFrame(() => { // once the panel and the header are in place
    const b = offHost?.shadowRoot?.querySelector('button');
    if (!b) return;
    const inside = (id: string, sel: string) => document.getElementById(id)?.shadowRoot?.querySelector<HTMLElement>(sel);
    const panel = inside('lucid-page-panel-host', '.panel');
    const header = inside('lucid-dock-host', '.dock.rail [data-dock]');
    const logo = header && inside('lucid-dock-host', '.dock.rail .brand')?.getBoundingClientRect();
    b.classList.toggle('bar', !!header);
    const left = header ? (logo?.width ? Math.round(logo.right) + 16 : 16) : 12 + (panel?.offsetWidth ?? 0);
    b.style.left = `${left}px`;
    if (!b.classList.contains('placed')) { void b.offsetWidth; b.classList.add('placed'); }
    const tools = header?.getBoundingClientRect().left ?? window.innerWidth;
    b.classList.remove('small');
    const fits = () => left + b.offsetWidth + 8 <= tools;
    b.classList.toggle('small', !!header && !fits());
    b.style.visibility = (header || panel) && !fits() ? 'hidden' : '';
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
  const ht = opts[heightKey(opts)];
  const center = follows() ? mouseY : (window.innerHeight * opts.position) / 100;
  // Full width spans the window; narrower, it's centered on the cursor (or the middle of the window when it stays put).
  const width = opts[widthKey(opts)];
  const sized = !isFullWidth(width);
  const w = sized ? Math.min(width, window.innerWidth - 16) : 0;
  band.classList.toggle('sized', sized);
  band.style.width = sized ? `${w}px` : '';
  const cx = follows() ? mouseX : window.innerWidth / 2;
  targetX = sized ? Math.max(8, Math.min(window.innerWidth - w - 8, cx - w / 2)) : 0;
  const dark = pageIsDark();
  const look = guideLook(opts, dark);
  band.classList.toggle('dim', look.dim !== null);
  tellDim(currentY !== null); // the first show comes on at once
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
