// One switch for motion: the system's "reduce motion" setting, or Lucid's own
// (Settings > Accessibility). When on, nothing moves: no glides, slides or height
// changes, and scrolling jumps instead of gliding. Panels still fade (opacity only,
// 150ms), so they never pop in or vanish abruptly.
import { loadSettings, onSettingsChanged } from '../shared/settings';

let choice: 'system' | 'reduce' | 'full' = 'system';
const hosts = new Set<HTMLElement>();
const query = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

export function reducedMotion(): boolean {
  return choice === 'reduce' || (choice === 'system' && !!query?.matches);
}

// The system's own setting (what 'system' follows).
export function systemReducedMotion(): boolean {
  return !!query?.matches;
}

export function scrollBehavior(): ScrollBehavior {
  return reducedMotion() ? 'auto' : 'smooth';
}

// Added to every Lucid shadow root's styles.
export const MOTION_CSS = `
:host([data-reduce-motion]) *, :host([data-reduce-motion]) *::before, :host([data-reduce-motion]) *::after {
  animation: none !important; translate: none !important; scroll-behavior: auto !important;
  transition-property: opacity, display !important; transition-duration: .15s !important;
}
/* Switches still glide: the thumb's short move answers the click (user, 2026-12-13). */
:host([data-reduce-motion]) .lucid-panel input[type=checkbox], :host([data-reduce-motion]) .lucid-panel input[type=checkbox]::after,
:host([data-reduce-motion]) .mini input[type=checkbox], :host([data-reduce-motion]) .mini input[type=checkbox]::after,
:host([data-reduce-motion]) .z-switch, :host([data-reduce-motion]) .z-switch .z-thumb {
  transition-property: transform, background-color !important; transition-duration: .22s !important; transition-timing-function: cubic-bezier(.22,.61,.36,1) !important;
}
`;

function sync(host: HTMLElement): void {
  host.toggleAttribute('data-reduce-motion', reducedMotion());
}

// A Lucid host (shadow root holder) that should follow the switch.
export function watchMotion(host: HTMLElement): void {
  hosts.add(host);
  sync(host);
}

function syncAll(): void {
  for (const h of [...hosts]) { if (!h.isConnected && !h.parentNode) hosts.delete(h); else sync(h); }
}

let started = false;
export function startMotion(): void {
  if (started) return;
  started = true;
  void loadSettings().then((s) => { choice = s.motion; syncAll(); });
  onSettingsChanged((s) => { choice = s.motion; syncAll(); });
  query?.addEventListener?.('change', syncAll);
}

// One feel for everything that moves: a quick start and a long, soft landing. EASE is for fades
// and small moves, GLIDE for panels and parts that travel further.
export const EASE = 'cubic-bezier(.22,.61,.36,1)';
export const GLIDE = 'cubic-bezier(.32,.72,0,1)';

// Changes what's inside `el` and lets its height glide from the old to the new, so what's below
// moves along instead of jumping. A change on top of a running one carries on from where it is.
const heights = new WeakMap<HTMLElement, Animation>();
export function glideHeight(el: HTMLElement, change: () => void, ms = 260): void {
  if (reducedMotion() || !el.isConnected || document.visibilityState !== 'visible') { change(); return; }
  const from = el.getBoundingClientRect().height;
  heights.get(el)?.cancel();
  change();
  const to = el.getBoundingClientRect().height;
  if (!from || Math.abs(to - from) < 1) return;
  const box = getComputedStyle(el).boxSizing === 'border-box' ? 0 : to - parseFloat(getComputedStyle(el).height);
  const anim = el.animate([{ height: `${from - box}px`, overflow: 'clip' }, { height: `${to - box}px`, overflow: 'clip' }], { duration: ms, easing: GLIDE });
  heights.set(el, anim);
}

// Changes a list and lets the items that stay glide to their new places; new ones fade in.
export function glideList(items: () => HTMLElement[], key: (el: HTMLElement) => string | undefined, change: () => void): void {
  const was = new Map(items().map((el) => [key(el), el.getBoundingClientRect().top]));
  change();
  if (!was.size) return;
  const moves = !reducedMotion();
  for (const el of items()) {
    const top = was.get(key(el));
    if (top === undefined) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: moves ? 260 : 150, easing: EASE }); continue; }
    const dy = top - el.getBoundingClientRect().top;
    if (moves && Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 280, easing: GLIDE });
  }
}

// Fades an element out, then removes it. It can't be clicked, focused or found by its id meanwhile.
export function leave(el: HTMLElement, done?: () => void): void {
  let gone = false;
  const end = () => { if (gone) return; gone = true; el.remove(); done?.(); };
  if (!el.isConnected || document.visibilityState !== 'visible') { end(); return; }
  el.removeAttribute('id');
  el.inert = true;
  el.style.pointerEvents = 'none';
  el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: 150, easing: 'ease-out', fill: 'forwards' }).onfinish = end;
  window.setTimeout(end, 250); // a window behind another draws no frames
}
