// The Reading guide's settings, one spec for every place they appear: the Reader View
// header panel (the source of truth, user 2026-12-16), the floating toolbar's panel and
// the popup's Reading guide card. Same labels, same order, same rows shown.
import { RULER_LIMITS, type RulerSettings } from './settings';

export const GUIDE_LABELS = {
  show: 'Show guide',
  kind: 'Guide type', line: 'Tinted line', focus: 'Focus window',
  width: 'Width', height: 'Height', color: 'Color', any: 'Choose any color',
  strength: 'Tint strength', dimming: 'Dimming', follow: 'Follow cursor', position: 'Position',
} as const;

// What the chosen mode does, under the two names.
export const guideHint = (r: RulerSettings): string => (r.style === 'focus'
  ? 'Dims everything except the part you’re reading.'
  : 'Puts a strip of color on the line you’re reading.');

export type GuideRow = 'kind' | 'hint' | 'width' | 'height' | 'color' | 'pick' | 'strength' | 'dimming' | 'follow' | 'position';

// The rows shown, top to bottom: the mode, its size, how it looks, then how it moves.
// "pick" is the any-color picker, while it's open.
export function guideRows(r: RulerSettings, picking = false): GuideRow[] {
  return [
    'kind', 'hint', 'width', 'height',
    ...(r.style === 'focus' ? ['dimming' as const] : ['color' as const, ...(picking ? ['pick' as const] : []), 'strength' as const]),
    'follow',
    ...(r.mode === 'fixed' ? ['position' as const] : []),
  ];
}

// Each mode remembers its own size.
export const widthKey = (r: RulerSettings): 'focusWidth' | 'lineWidth' => (r.style === 'focus' ? 'focusWidth' : 'lineWidth');
export const heightKey = (r: RulerSettings): 'focusHeight' | 'lineHeight' => (r.style === 'focus' ? 'focusHeight' : 'lineHeight');
export const isFullWidth = (v: number): boolean => v >= RULER_LIMITS.width.max;
export const widthText = (v: number): string => (isFullWidth(v) ? 'Full' : `${v}px`);
