import { showRow } from '../shared/rowmotion';

// Shows or hides part of the Settings page. Once the page has settled, it opens and folds in
// height so the rest glides; with Reduce motion (or while the page is filling in) it's instant.
const born = performance.now();
export function reveal(el: HTMLElement, on: boolean): void {
  const still = performance.now() - born < 800 || document.visibilityState !== 'visible'
    || document.documentElement.classList.contains('reduce-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  showRow(el, on, !still && el.parentElement?.offsetParent !== null);
}
