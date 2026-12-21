// Lucid's one chevron: Hugeicons' Stroke Rounded arrow (ArrowRight01 and turns of it), a 1.5px
// rounded stroke at any size. Used for dropdowns, folds, menu rows and back.
export type ChevronDir = 'right' | 'down' | 'left' | 'up';

const PATHS: Record<ChevronDir, string> = {
  right: 'M9 6c0 0 6 4.42 6 6s-6 6-6 6',
  down: 'M18 9c0 0-4.42 6-6 6s-6-6-6-6',
  left: 'M15 6c0 0-6 4.42-6 6s6 6 6 6',
  up: 'M18 15c0 0-4.42-6-6-6s-6 6-6 6',
};

export function chevron(dir: ChevronDir = 'right', size = 12): string {
  return `<svg class="lucid-chev-svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" aria-hidden="true" focusable="false"><path d="${PATHS[dir]}" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}

// The same chevron as a CSS background (for <select>), in a fixed colour.
export function chevronUrl(color: string, dir: ChevronDir = 'down'): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'><path d='${PATHS[dir]}' stroke='${color}' stroke-width='3.5' stroke-linecap='round' stroke-linejoin='round'/></svg>`;
  return `url("data:image/svg+xml,${svg.replace(/</g, '%3C').replace(/>/g, '%3E').replace(/#/g, '%23')}")`;
}
