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
