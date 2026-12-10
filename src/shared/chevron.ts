// Lucid's one chevron, matching the fold arrow in Settings ("AI instructions"): two 6px arms,
// a 1.5px stroke with square ends, drawn at 12px. Used for dropdowns, folds, menu rows and back.
export type ChevronDir = 'right' | 'down' | 'left' | 'up';

const POINTS: Record<ChevronDir, string> = {
  right: '4,1.75 8.25,6 4,10.25',
  down: '1.75,4 6,8.25 10.25,4',
  left: '8,1.75 3.75,6 8,10.25',
  up: '1.75,8 6,3.75 10.25,8',
};

export function chevron(dir: ChevronDir = 'right', size = 12): string {
  return `<svg class="lucid-chev-svg" viewBox="0 0 12 12" width="${size}" height="${size}" fill="none" aria-hidden="true" focusable="false"><polyline points="${POINTS[dir]}" stroke="currentColor" stroke-width="1.5" stroke-linecap="butt" stroke-linejoin="miter" vector-effect="non-scaling-stroke"/></svg>`;
}

// The same chevron as a CSS background (for <select>), in a fixed colour.
export function chevronUrl(color: string, dir: ChevronDir = 'down'): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none'><polyline points='${POINTS[dir]}' stroke='${color}' stroke-width='1.5'/></svg>`;
  return `url("data:image/svg+xml,${svg.replace(/</g, '%3C').replace(/>/g, '%3E').replace(/#/g, '%23')}")`;
}
