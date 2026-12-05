import { uiChanged } from './events';
import { MOTION_CSS, reducedMotion, watchMotion } from './motion';
import { DEFAULT_RULER, isTint, loadSettings, onSettingsChanged, tintRgb, type RulerSettings } from '../shared/settings';

// Reading guide: a band across the window, either a tinted Line ruler or a
// clear Focus guide with everything around it dimmed.
// It sits in its own shadow host above everything (the page and the reading
// view) and ignores the mouse, so it never gets in the way of clicks or selection.

let host: HTMLElement | null = null;
let band: HTMLElement | null = null;
let opts: RulerSettings = DEFAULT_RULER;
let mouseY = window.innerHeight * 0.4;
let listening = false;
// Eased following: the band glides toward its target once per frame, so it
// moves with the cursor without stepping or lagging behind.
let currentY: number | null = null;
let targetY = 0;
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
.band.dim { box-shadow: 0 0 0 100vmax rgba(0, 0, 0, var(--dim, .28)); }
`;

// How the guide looks, shared with the live preview in its dock panel.
export function guideLook(o: RulerSettings): { background: string; dim: string | null } {
  if (o.style === 'focus') return { background: 'transparent', dim: (0.1 + (o.dimness / 100) * 0.6).toFixed(2) };
  const a = (o.opacity / 100).toFixed(2);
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
    band = null;
    cancelAnimationFrame(raf);
    raf = 0;
    currentY = null;
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('resize', place);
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
  window.addEventListener('mousemove', onMove, { capture: true, passive: true });
  window.addEventListener('resize', place);
  if (!listening) {
    listening = true;
    onSettingsChanged((s) => { opts = s.ruler; place(); });
  }
  place();
  uiChanged();
}

// The reading view is appended after the ruler; keep the ruler on top.
export function raiseRuler(): void {
  if (host) document.documentElement.appendChild(host);
}

const follows = () => opts.mode === 'follow';

function onMove(e: MouseEvent): void {
  mouseY = e.clientY;
  if (follows()) place();
}

function place(): void {
  if (!band) return;
  const ht = opts.height;
  const centre = follows() ? mouseY : (window.innerHeight * opts.position) / 100;
  const look = guideLook(opts);
  band.classList.toggle('dim', look.dim !== null);
  band.style.height = `${ht}px`;
  band.style.background = look.background;
  if (look.dim) band.style.setProperty('--dim', look.dim);
  targetY = centre - ht / 2;
  // First show, or a fixed band: jump straight there.
  if (currentY === null || !follows() || reducedMotion()) {
    currentY = targetY;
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
  apply();
  if (currentY !== targetY) raf = requestAnimationFrame(step);
}

function apply(): void {
  if (band && currentY !== null) band.style.transform = `translate3d(0, ${currentY.toFixed(1)}px, 0)`;
}
