import { uiChanged } from './events';
import { MOTION_CSS, reducedMotion, watchMotion } from './motion';
import { DEFAULT_RULER, isTint, loadSettings, onSettingsChanged, tintRgb, type RulerSettings } from '../shared/settings';

// Line guide (the reading ruler): a soft highlighted band across the window,
// or, as a Reading guide, a small pill that follows the cursor over the words.
// It sits in its own shadow host above everything (the page and the reading
// view) and ignores the mouse, so it never gets in the way of clicks or selection.

let host: HTMLElement | null = null;
let band: HTMLElement | null = null;
let opts: RulerSettings = DEFAULT_RULER;
let mouseY = window.innerHeight * 0.4;
let mouseX = window.innerWidth / 2;
let currentX: number | null = null;
let targetX = 0;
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
.band.word { right: auto; border-radius: 999px; transition: height .15s ease, width .15s ease; }
`;

// How the guide looks, shared with the live preview in its dock panel.
export function guideLook(o: RulerSettings): { background: string; dim: string } {
  const a = o.opacity / 100;
  const clear = o.color === 'none' && o.dim;
  const c = tintRgb(isTint(o.color) ? o.color : 'yellow');
  const background = clear ? 'transparent'
    : o.style === 'word' ? `rgba(${c}, ${a.toFixed(2)})`
    : `linear-gradient(to bottom, rgba(${c}, 0) 0%, rgba(${c}, ${a.toFixed(2)}) 22%, rgba(${c}, ${a.toFixed(2)}) 78%, rgba(${c}, 0) 100%)`;
  // With no colour, the slider sets how dark everything else gets.
  const dim = clear ? (0.15 + a * 0.55).toFixed(2) : '0.28';
  return { background, dim };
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
    currentX = null;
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

const follows = () => opts.style === 'word' || opts.mode === 'follow';

function onMove(e: MouseEvent): void {
  mouseY = e.clientY;
  mouseX = e.clientX;
  if (follows()) place();
}

function place(): void {
  if (!band) return;
  const word = opts.style === 'word';
  const ht = word ? opts.wordHeight : opts.height;
  const centre = follows() ? mouseY : (window.innerHeight * opts.position) / 100;
  const look = guideLook(opts);
  band.classList.toggle('word', word);
  band.classList.toggle('dim', opts.dim);
  band.style.height = `${ht}px`;
  band.style.width = word ? `${opts.wordWidth}px` : '';
  band.style.background = look.background;
  band.style.setProperty('--dim', look.dim);
  band.style.setProperty('--c', tintRgb(isTint(opts.color) ? opts.color : 'yellow'));
  targetY = centre - ht / 2;
  targetX = word ? mouseX - opts.wordWidth / 2 : 0;
  // First show, or a fixed band: jump straight there.
  if (currentY === null || currentX === null || !follows() || reducedMotion()) {
    currentY = targetY;
    currentX = targetX;
    apply();
    return;
  }
  if (!raf) raf = requestAnimationFrame(step);
}

function step(): void {
  raf = 0;
  if (currentY === null || currentX === null) return;
  const dy = targetY - currentY, dx = targetX - currentX;
  currentY = Math.abs(dy) < 0.5 ? targetY : currentY + dy * EASE;
  currentX = Math.abs(dx) < 0.5 ? targetX : currentX + dx * EASE;
  apply();
  if (currentY !== targetY || currentX !== targetX) raf = requestAnimationFrame(step);
}

function apply(): void {
  if (band && currentY !== null) band.style.transform = `translate3d(${(currentX ?? 0).toFixed(1)}px, ${currentY.toFixed(1)}px, 0)`;
}
