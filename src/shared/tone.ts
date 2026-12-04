// Message types and their icons, shared by the page UI and Settings.
// Colour is never the only signal: every message pairs its icon with text.
//   ok   – done, ready, in use (green)
//   info – something is happening, or plain information (blue)
//   warn – needs an action from you (amber)
//   err  – failed, or not available (red)
export type Tone = 'ok' | 'info' | 'warn' | 'err';

// 16px icons: a filled circle in the tone colour with a glyph in the surface
// colour (the .g parts; CSS sets their stroke so they suit dark themes too).
const circle = '<circle cx="10" cy="10" r="9" fill="currentColor"/>';
const svg = (inner: string, cls = '') => `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"${cls ? ` class="${cls}"` : ''}>${inner}</svg>`;
const g = (d: string, w = 2) => `<path class="g" d="${d}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

export const TONE_ICONS = {
  check: svg(circle + g('M6 10.4l2.6 2.6L14 7.6')),
  info: svg(circle + g('M10 9v5M10 6.2v.1')),
  alert: svg(circle + g('M10 5.8v5.2M10 14.2v.1')),
  cross: svg(circle + g('M7 7l6 6M13 7l-6 6')),
  download: svg(circle + g('M10 5.5v7M6.8 9.6L10 12.8l3.2-3.2M6.5 14.5h7', 1.8)),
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
