// Message types and their icons, shared by the page UI and Settings.
// Colour is never the only signal: every message pairs its icon with text.
//   ok   – done, ready, in use (green)
//   info – something is happening, or plain information (blue)
//   warn – needs an action from you (amber)
//   err  – failed, or not available (red)
export type Tone = 'ok' | 'info' | 'warn' | 'err';

// 16px Hugeicons (Stroke Rounded, like the rest of Lucid) in the tone colour.
import { ph } from './hugeicons';
const svg = (inner: string, cls = '') => `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"${cls ? ` class="${cls}"` : ''}>${inner}</svg>`;

export const TONE_ICONS = {
  check: ph('check-circle', 16),
  info: ph('info', 16),
  alert: ph('warning-circle', 16),
  cross: ph('x-circle', 16),
  download: ph('download-simple', 16),
  progress: svg('<circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2.5"/><path d="M10 2.5a7.5 7.5 0 0 1 7.5 7.5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>', 'spin'),
};
export type ToneIcon = keyof typeof TONE_ICONS;

// The usual icon for each type.
export const DEFAULT_ICON: Record<Tone, ToneIcon> = { ok: 'check', info: 'info', warn: 'alert', err: 'cross' };

// Settings status lines say "true" for fine and "false" for failed; work out the rest.
export function toneOf(text: string, ok: boolean | Tone = true): Tone {
  if (typeof ok === 'string') return ok;
  if (!ok) return 'err';
  return /…$|^(Downloading|Testing|Checking|Loading|Playing)\b/.test(text.trim()) ? 'info' : 'ok';
}
