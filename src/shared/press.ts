// Sliders and color squares: a click (or an arrow key) lets the knob glide to its new place, with
// the class 'glide' on `box` for as long as that takes. Dragging takes the class off, so the knob
// stays under the pointer.
export function glideOnPress(area: HTMLElement, box: HTMLElement): void {
  let still = 0;
  let at: { x: number; y: number } | null = null;
  const start = () => {
    box.classList.add('glide');
    window.clearTimeout(still);
    still = window.setTimeout(() => box.classList.remove('glide'), 240);
  };
  area.addEventListener('pointerdown', (e) => { at = { x: e.clientX, y: e.clientY }; start(); }, true);
  area.addEventListener('pointermove', (e) => {
    if (!at || !e.buttons || Math.hypot(e.clientX - at.x, e.clientY - at.y) < 3) return;
    at = null;
    window.clearTimeout(still);
    box.classList.remove('glide');
  }, true);
  area.addEventListener('keydown', (e) => { if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key.startsWith('Page')) start(); }, true);
}
