// Remove distractions (user, 2026-12-24): turn it on, point at a section of the article and click to take it out.
// Sections are only hidden, so highlights and notes in them are safe: Undo and Bring all back return them, and so does
// closing Reader View. Nothing is saved, and the original page isn't touched.
import { h, iconNode } from './dom';
import { uiChanged } from './events';
import { ICONS } from './icons';
import { EASE, GLIDE, reducedMotion, scrollBehavior } from './motion';
import { flash } from './nav';

export const REMOVED = 'lucid-removed';

export const REMOVE_CSS = `
.${REMOVED} { display: none !important; }
.lucid-removing { overflow-anchor: none; }
.lucid-removing .lucid-body, .lucid-removing .lucid-body * { cursor: pointer !important; user-select: none; -webkit-user-select: none; }
.lucid-body .lucid-remove-at { outline: 2px dashed var(--accent) !important; outline-offset: 6px; border-radius: 4px; --tint: color-mix(in srgb, var(--accent) 8%, transparent); background-color: var(--tint); box-shadow: 0 0 0 6px var(--tint); }
.lucid-remove-bar { position: fixed; top: 64px; left: 16px; right: 16px; width: fit-content; margin: 0 auto; z-index: 4; box-sizing: border-box;
  display: flex; align-items: center; gap: 4px; padding: 6px 6px 6px 16px; border-radius: 8px;
  background: #1e293b; color: #f8fafc; border: 1px solid #475569; box-shadow: 0 10px 30px rgba(0,0,0,.25);
  font: 500 13px/20px var(--ui-font); animation: lucid-remove-in .2s ${EASE}; }
@keyframes lucid-remove-in { from { opacity: 0; translate: 0 -4px; } to { opacity: 1; translate: none; } }
.lucid-remove-bar > span { min-width: 0; margin-right: 8px; }
.lucid-remove-bar button { all: unset; box-sizing: border-box; flex: none; display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 6px; cursor: pointer; color: #c7d2fe; font-weight: 600; }
.lucid-remove-bar button[hidden] { display: none; }
.lucid-remove-bar button svg { width: 16px; height: 16px; }
.lucid-remove-bar button:hover { background: rgba(255,255,255,.12); }
.lucid-remove-bar button:focus-visible { outline: 2px solid #c7d2fe; outline-offset: -2px; }
.lucid-remove-bar button.done { background: #f8fafc; color: #1e293b; }
.lucid-remove-bar button.done:hover { background: #e0e7ff; }
.lucid-remove-bar button.done:focus-visible { outline: 2px solid #c7d2fe; outline-offset: 2px; }
@media (max-width: 480px) { .lucid-remove-bar { flex-wrap: wrap; justify-content: flex-end; } .lucid-remove-bar > span { flex-basis: 100%; } }
.lucid-dust { position: fixed; z-index: 3; pointer-events: none; }
.lucid-dust i { position: absolute; border-radius: 50%; opacity: 0; }
`;

// Taken out whole: one list item or table row alone is rarely what's in the way.
const WHOLE = 'figure, table, ul, ol, dl, pre, blockquote, details, aside, picture, video, iframe, audio, .lucid-embed';
const BLOCK = 'p, h1, h2, h3, h4, h5, h6, hr, img, svg, address, div, section, article, header, footer, main, nav, form';
const MEDIA = 'img, svg, video, iframe, audio, picture, canvas, math';

const SWEEP_MS = 380, CLOSE_MS = 340;

export class SectionRemover {
  private on = false;
  private at: HTMLElement | null = null;
  private removed: HTMLElement[] = []; // in the order they went
  private going = new Map<HTMLElement, Animation>();
  private moving = new WeakMap<HTMLElement, Animation>();
  private bar: HTMLElement | null = null;
  private label = h('span', { role: 'status' });
  private undoBtn = this.button(ICONS.restart, 'Undo', () => this.undo());
  private allBtn = this.button('', 'Bring all back', () => this.restoreAll());

  constructor(private scroller: HTMLElement, private body: HTMLElement, private onChange: () => void, private onStop: () => void) {
    const area = body.closest<HTMLElement>('.lucid-article') ?? body;
    // While it's on, the article only answers to this: no links, images opening, selecting text or notes.
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'auxclick', 'dblclick']) {
      area.addEventListener(type, (e) => {
        if (!this.on || !body.contains(e.target as Node)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (type !== 'click') return;
        const el = this.sectionAt(e.target as Element);
        if (el) this.remove(el);
      }, true);
    }
    body.addEventListener('pointermove', (e) => { if (this.on && e.pointerType !== 'touch') this.mark(this.sectionAt(e.target as Element)); });
    body.addEventListener('pointerleave', () => { if (this.on) this.mark(null); });
  }

  isOn(): boolean { return this.on; }
  count(): number { return this.removed.length; }

  start(): void {
    if (this.on) return;
    this.on = true;
    this.scroller.classList.add('lucid-removing');
    this.bar = h('div', { class: 'lucid-remove-bar', role: 'region', 'aria-label': 'Remove distractions' }, this.label, this.undoBtn, this.allBtn,
      h('button', { type: 'button', class: 'done', onclick: () => this.stop() }, 'Done'));
    this.label.textContent = '';
    this.scroller.append(this.bar);
    requestAnimationFrame(() => this.say()); // once it's on the page, so screen readers hear it
    this.scroller.focus({ preventScroll: true });
    uiChanged();
  }

  stop(): void {
    if (!this.on) return;
    this.on = false;
    this.mark(null);
    this.scroller.classList.remove('lucid-removing');
    this.bar?.remove();
    this.bar = null;
    uiChanged();
    this.onStop();
  }

  /** Keys while it's on. True: it was one of ours. */
  key(e: KeyboardEvent): boolean {
    if (!this.on || e.altKey) return false;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { this.undo(); return true; }
    if (e.ctrlKey || e.metaKey || e.shiftKey) return false;
    // On a button or in a panel, its own keys work as usual.
    const from = e.composedPath()[0] as Element;
    if (from !== this.scroller && !this.body.contains(from)) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { this.step(e.key === 'ArrowDown' ? 1 : -1); return true; }
    if (['Delete', 'Backspace', 'Enter', ' '].includes(e.key) && this.at) {
      const list = this.sections(), i = list.indexOf(this.at);
      this.remove(this.at);
      this.mark(list[i + 1] ?? list[i - 1] ?? null);
      return true;
    }
    return false;
  }

  /** Something in the article is about to be shown (a highlight, a footnote): if it's in a section taken out, that comes back. */
  reveal(el: Element): void {
    for (const r of this.removed.filter((x) => x.contains(el))) this.restore([r], false);
  }

  undo(): void {
    const last = this.removed.at(-1);
    if (last) this.restore([last], true);
  }

  restoreAll(): void { this.restore([...this.removed], false); }

  private button(icon: string, text: string, run: () => void): HTMLButtonElement {
    return h('button', { type: 'button', hidden: true, onclick: () => { run(); if (!this.removed.length) this.scroller.focus({ preventScroll: true }); } }, ...(icon ? [iconNode(icon)] : []), text) as HTMLButtonElement;
  }

  private say(): void {
    const n = this.removed.length;
    this.label.textContent = n ? `${n} ${n === 1 ? 'section' : 'sections'} removed` : 'Click a section to remove it';
    this.undoBtn.hidden = !n;
    this.allBtn.hidden = n < 2;
  }

  private changed(): void {
    if (this.on) this.say();
    this.onChange();
    uiChanged();
  }

  private mark(el: HTMLElement | null): void {
    if (el === this.at) return;
    this.at?.classList.remove('lucid-remove-at');
    this.at = el;
    el?.classList.add('lucid-remove-at');
  }

  // The part of the article under the pointer: a paragraph, a heading, a picture with its caption, or a whole list or table.
  private sectionAt(target: Element): HTMLElement | null {
    if (!this.body.contains(target) || target === this.body) return null;
    const box = (el: Element) => el.getBoundingClientRect().height;
    // Some pages lay out the whole article in a table or a list: then its parts, not all of it.
    const limit = Math.max(this.scroller.clientHeight, box(this.body) / 2);
    let found: Element | null = null;
    for (let el: Element | null = target; el && el !== this.body; el = el.parentElement) if (el.matches(WHOLE) && box(el) <= limit) found = el;
    found ??= target.closest(`${BLOCK}, li, td, th, dd, dt`);
    if (!found || found === this.body || !this.body.contains(found)) return null;
    // Between two paragraphs, the pointer is on what holds them: that's not a section.
    if (!found.matches(WHOLE) && found.querySelector(`p, h1, h2, h3, h4, h5, h6, ${WHOLE}`)) return null;
    // A wrapper with nothing else in it goes too, so no gap is left behind.
    const alone = (el: Element) => ![...el.parentElement!.childNodes].some((n) => n !== el && ((n.textContent ?? '').trim() || (n instanceof Element && (n.matches(MEDIA) || n.querySelector(MEDIA)))));
    while (found.parentElement && found.parentElement !== this.body && alone(found)) found = found.parentElement;
    return this.going.has(found as HTMLElement) ? null : found as HTMLElement;
  }

  private sections(): HTMLElement[] {
    const all = new Set<HTMLElement>();
    for (const el of this.body.querySelectorAll(`${BLOCK}, ${WHOLE}`)) {
      if (el.closest(`.${REMOVED}`) || !el.getBoundingClientRect().height || !((el.textContent ?? '').trim() || el.matches(`hr, ${MEDIA}`) || el.querySelector(MEDIA))) continue;
      const s = this.sectionAt(el);
      if (s) all.add(s);
    }
    return [...all];
  }

  private step(d: 1 | -1): void {
    const list = this.sections();
    const i = this.at ? list.indexOf(this.at) : -1;
    const next = i >= 0 ? list[i + d] : list.find((el) => el.getBoundingClientRect().bottom > 80);
    if (!next) return;
    this.mark(next);
    next.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const r = next.getBoundingClientRect(); // clear of the bar at the top
    if (r.top < 124) this.scroller.scrollTop -= 124 - r.top;
    const words = (next.textContent ?? '').replace(/\s+/g, ' ').trim();
    this.label.textContent = `Press Delete to remove ${words ? `“${words.length > 40 ? `${words.slice(0, 40)}…` : words}”` : 'this picture'}`;
  }

  private remove(el: HTMLElement): void {
    if (this.going.has(el) || this.removed.includes(el)) return;
    this.mark(null);
    this.removed.push(el);
    const gone = () => {
      if (!this.going.delete(el)) return;
      this.glide(el, () => el.classList.add(REMOVED));
      anim.cancel();
      this.changed();
    };
    // Swept away from left to right, into dust, and then the text below closes the gap.
    const still = reducedMotion();
    const anim = still
      ? el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease-out', fill: 'forwards' })
      : el.animate(sweep(true), { duration: SWEEP_MS, easing: 'ease-in-out', fill: 'forwards' });
    if (!still) this.dust(el);
    this.going.set(el, anim);
    anim.onfinish = gone;
    window.setTimeout(gone, SWEEP_MS + 150); // a window behind another draws no frames
    this.changed();
  }

  private restore(els: HTMLElement[], show: boolean): void {
    this.removed = this.removed.filter((x) => !els.includes(x));
    for (const el of els) {
      const going = this.going.get(el);
      this.going.delete(el);
      going?.cancel();
      if (el.classList.contains(REMOVED)) this.glide(el, () => el.classList.remove(REMOVED));
      if (reducedMotion()) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
      else el.animate(sweep(false), { duration: SWEEP_MS, delay: 60, easing: 'ease-in-out', fill: 'backwards' });
    }
    if (show && els[0]) {
      const r = els[0].getBoundingClientRect();
      if (r.top < 110 || r.top > this.scroller.clientHeight - 80) this.scroller.scrollBy({ top: r.top - this.scroller.clientHeight / 3, behavior: scrollBehavior() });
      flash(els[0]);
    }
    this.changed();
  }

  // Takes a section out or puts it back, and lets what's below move there instead of jumping. Only the next section's
  // margin changes along the way (everything after it follows), so it starts and ends exactly in place.
  private glide(el: HTMLElement, change: () => void): void {
    const next = this.after(el);
    if (!next || reducedMotion() || document.visibilityState !== 'visible') { change(); return; }
    const top = () => next.getBoundingClientRect().top;
    const was = top();
    this.moving.get(next)?.cancel();
    change();
    const by = was - top();
    // Far below the window there's nothing to see.
    if (Math.abs(by) < 1 || Math.min(was, top()) > this.scroller.clientHeight) return;
    const natural = parseFloat(getComputedStyle(next).marginTop) || 0;
    const end = top();
    const at = (px: number) => { const keep = next.style.marginTop; next.style.setProperty('margin-top', `${px}px`, 'important'); const t = top(); next.style.marginTop = keep; return t; };
    // Margins that touch overlap, so find the one that puts it where it was: above zero they take the larger, below zero they add up.
    const zero = at(0);
    const wanted = end + by;
    const from = wanted >= zero ? wanted - at(1000) + 1000 : wanted - zero;
    const to = end - at(1000) + 1000;
    const frames: Keyframe[] = [{ marginTop: `${from}px` }];
    if (from < 0 && end > zero) frames.push({ marginTop: '0px', offset: Math.min(0.99, (zero - wanted) / (end - wanted)) }, { marginTop: `${to}px` });
    else frames.push({ marginTop: `${end > zero ? to : Math.min(natural, 0)}px` });
    this.moving.set(next, next.animate(frames, { duration: CLOSE_MS, easing: GLIDE }));
  }

  // The first thing on screen after this section.
  private after(el: HTMLElement): HTMLElement | null {
    for (let n: Element | null = el; n && n !== this.body; n = n.parentElement) {
      for (let s = n.nextElementSibling; s; s = s.nextElementSibling) {
        const st = getComputedStyle(s);
        if (st.display !== 'none' && !st.display.startsWith('inline') && st.position !== 'absolute' && st.float === 'none') return s as HTMLElement;
      }
    }
    return null;
  }

  private dust(el: HTMLElement): void {
    const r = el.getBoundingClientRect(), view = this.scroller.getBoundingClientRect();
    const top = Math.max(r.top, view.top), height = Math.min(r.bottom, view.bottom) - top;
    if (height <= 0 || typeof el.animate !== 'function') return;
    const box = h('div', { class: 'lucid-dust', 'aria-hidden': 'true' });
    box.style.cssText = `left:${r.left}px;top:${top}px;width:${r.width}px;height:${height}px`;
    const n = Math.round(Math.min(110, Math.max(40, (r.width * height) / 900)));
    for (let i = 0; i < n; i++) {
      const x = (i + Math.random()) / n, size = 2.5 + Math.random() * 4;
      const dot = document.createElement('i');
      dot.style.cssText = `left:${x * 100}%;top:${Math.random() * 100}%;width:${size}px;height:${size}px;background:${i % 3 ? 'var(--accent)' : 'var(--fg)'}`;
      box.append(dot);
      const dx = 16 + Math.random() * 44, dy = -(14 + Math.random() * 50);
      dot.animate([
        { opacity: 0, transform: 'none' },
        { opacity: 0.95, transform: `translate(${dx * 0.25}px, ${dy * 0.2}px)`, offset: 0.2 },
        { opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(.3)` },
      ], { duration: 480 + Math.random() * 260, delay: x * SWEEP_MS * 0.85, easing: 'cubic-bezier(.2,.6,.4,1)' });
    }
    this.scroller.append(box);
    window.setTimeout(() => box.remove(), SWEEP_MS + 780);
  }
}

// A soft edge that passes over the section from left to right: it's gone behind it, or back.
function sweep(out: boolean): Keyframe[] {
  const mask = `linear-gradient(90deg, ${out ? 'transparent 40%, #000 60%' : '#000 40%, transparent 60%'})`;
  const at = (x: string) => ({ maskImage: mask, maskSize: '300% 100%', maskRepeat: 'no-repeat', maskPosition: `${x} 0` });
  return [at('100%'), at('0%')];
}
