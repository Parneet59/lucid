// One switch for motion: the system's "reduce motion" setting, or Lucid's own
// (Settings > Reading defaults). When on, every Lucid surface drops its
// animations and transitions, and scrolling jumps instead of gliding.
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
  animation: none !important; transition: none !important; scroll-behavior: auto !important;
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
