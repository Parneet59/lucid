// The Reading guide's settings, one spec for every place they appear: the Reader View
// header panel (the source of truth, user 2026-12-16), the floating toolbar's panel and
// the popup's Reading guide card. Same labels, same order, same rows shown.
import type { RulerSettings } from './settings';

export const GUIDE_LABELS = {
  show: 'Show guide',
  kind: 'Guide type', line: 'Line', focus: 'Focus',
  width: 'Width', height: 'Height', dim: 'Dim everything else', color: 'Colour',
  opacity: 'Opacity', follow: 'Follows cursor', position: 'Position',
} as const;

export type GuideRow = 'kind' | 'width' | 'height' | 'dim' | 'color' | 'opacity' | 'follow' | 'position';

// By priority: what it covers, its size, how it looks, then how it moves.
export function guideRows(r: RulerSettings): GuideRow[] {
  return [
    'kind',
    ...(r.span === 'words' ? ['width' as const] : []), // Focus: a short window of a few words, with its own Width
    'height',
    'dim', // the clear band with the rest of the page dimmed: no colour, Opacity sets how dark
    ...(r.style === 'focus' ? [] : ['color' as const]),
    'opacity',
    'follow',
    ...(r.mode === 'fixed' ? ['position' as const] : []),
  ];
}

// "Opacity" is the tint's strength, or how dark the dimming is while Dim everything else is on.
export const opacityKey = (r: RulerSettings): 'opacity' | 'dimness' => (r.style === 'focus' ? 'dimness' : 'opacity');
