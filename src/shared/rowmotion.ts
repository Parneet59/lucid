// Shows or hides a settings row. Animated, it opens or folds in height with a fade, so the
// rows below it (and the panel around it) glide instead of jumping. Turned around half-way,
// it carries on from where it is.
const running = new WeakMap<HTMLElement, { on: boolean; anim: Animation }>();
const PROPS = ['height', 'minHeight', 'paddingTop', 'paddingBottom', 'marginTop', 'marginBottom', 'opacity'] as const;

export function showRow(el: HTMLElement, on: boolean, animate: boolean, done?: () => void): void {
  const now = running.get(el);
  if ((now ? now.on : !el.hidden) === on) return;
  const look = () => { const cs = getComputedStyle(el); return Object.fromEntries(PROPS.map((p) => [p, cs[p]])); };
  const from = now ? look() : null;
  now?.anim.cancel();
  running.delete(el);
  el.inert = !on; // a row on its way out can't be focused or clicked
  if (!animate || typeof el.animate !== 'function') { el.hidden = !on; done?.(); return; }
  el.hidden = false;
  const open = look();
  const gap = parseFloat(getComputedStyle(el.parentElement!).rowGap) || 0; // the space a flex column keeps around the row
  const shut = { height: '0px', minHeight: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: `${-gap}px`, marginBottom: '0px', opacity: '0' };
  el.style.overflow = 'clip';
  el.style.setProperty('overflow-clip-margin', '6px'); // focus rings and slider thumbs stay whole
  const anim = el.animate([from ?? (on ? shut : open), on ? open : shut], { duration: 260, easing: 'cubic-bezier(.32,.72,0,1)' });
  running.set(el, { on, anim });
  const settle = () => {
    if (running.get(el)?.anim !== anim) return; // turned round since
    anim.cancel();
    running.delete(el);
    el.style.overflow = '';
    el.style.removeProperty('overflow-clip-margin');
    el.hidden = !on;
    done?.();
  };
  anim.onfinish = settle;
  setTimeout(settle, 400); // a window behind another draws no frames: don't leave the row half-way
}
