// The popup's and Settings' sliders are the browser's own, and their knob can't be animated with CSS. So when the
// value jumps (a click on the track, or the other mode's size), the knob is walked there in a few frames.
const going = new Map<HTMLInputElement, { to: number; frame: number; step: string }>();

function stop(el: HTMLInputElement): void {
  const g = going.get(el);
  if (!g) return;
  cancelAnimationFrame(g.frame);
  el.step = g.step;
  going.delete(el);
}

// Where the slider is heading: its value, or the end of a walk under way.
export const valueOf = (el: HTMLInputElement): number => going.get(el)?.to ?? Number(el.value);

export function setRange(el: HTMLInputElement, to: number, glide: boolean, from = Number(el.value)): void {
  if (going.get(el)?.to === to) return;
  stop(el);
  if (!glide || Math.abs(to - from) <= Number(el.step || 1)) { el.value = String(to); return; }
  const g = { to, frame: 0, step: el.step };
  going.set(el, g);
  el.step = 'any';
  const start = performance.now(), MS = 220;
  const tick = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / MS));
    el.value = String(from + (to - from) * (1 - (1 - t) ** 3));
    if (t < 1) g.frame = requestAnimationFrame(tick);
    else { stop(el); el.value = String(to); }
  };
  el.value = String(from);
  g.frame = requestAnimationFrame(tick);
}

// A press on the track walks the knob to it; once the pointer moves, the knob follows the pointer.
// Call it before the slider's own input listener: that one reads valueOf(el).
export function glideOnClick(el: HTMLInputElement, on: () => boolean): void {
  let before: number | null = null;
  el.addEventListener('pointerdown', () => { stop(el); before = Number(el.value); });
  el.addEventListener('pointermove', (e) => { if (e.buttons && Math.abs(e.movementX) > 0) before = null; });
  el.addEventListener('input', () => {
    const from = before;
    before = null;
    if (from !== null && on()) setRange(el, Number(el.value), true, from);
    else stop(el);
  });
}
