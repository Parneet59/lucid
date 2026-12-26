// The first-time tips in Reader View (user, 2026-12-26), once for each person, not for each site: an arrow to the tools in
// the header, then one to the text, which has the AI tools when you select it. The tips only point: nothing is dimmed or
// blocked, and using what they point at counts as reading them.
import { h, iconNode } from './dom';
import { ICONS } from './icons';
import { aiOn } from './aiswitch';
import { POPUP_PORT, TOUR_KEY as KEY, tourWanted } from '../shared/tourseen';

const AFTER = 4000;     // on screen this long, it counts as seen even if the page is left without an answer
const GAP = 6;
const WIDE = 240, SLIM = 208;  // the tip's width; slim beside the text

export interface TourView {
  tools: () => HTMLElement | null; // the header's tools, once they're up
  busy: () => boolean;             // a panel, menu or Settings is open
  selected: () => boolean;         // the selection toolbar is up
  scroller: HTMLElement;
  body: HTMLElement;
}

// One even line with a loop in it (user, 2026-12-26: "this kind of arrow instead of this crooked one"). Both start at the
// card's edge below; `tip` is where the head ends and `from` where the line starts. The halo is the page's color, so it reads over words
// in a narrow window.
const ARROWS = {
  up: { w: 62, h: 90, tip: [7.3, 7], from: [50.1, 83], head: 'M14.4 15.4 7.3 7 -0.3 14.9',
    line: 'M50.1 83C43.7 80.7 37.7 77.2 33 72.4C28.2 67.4 25 60.8 26.2 54C27.4 47 33.3 41.7 40.4 41.8C47.5 41.9 53.4 47.4 54 54.4C54.7 61.5 50 67.8 43.1 69.6C36.4 71.4 29.6 68.5 24.6 63.8C19.6 59.1 16.1 53.1 13.5 46.8C10.8 40.6 9 34 7.9 27.3C6.9 20.6 6.7 13.8 7.3 7' },
  left: { w: 91, h: 90, tip: [7, 7.3], from: [83.4, 83], head: 'M15 -0.3 7 7.3 15.3 14.4',
    line: 'M83.4 83C83.7 74.8 82.7 66.6 80.2 58.7C77.7 50.8 73.5 43.2 66.4 39C59.1 34.5 49.5 35.2 43.9 41.7C38.3 48.3 39.1 58.2 45.7 63.8C52.3 69.4 62.1 68.4 67.8 61.9C73.3 55.5 73.1 46.3 69.5 38.7C66 31.2 60 25.2 53.4 20.3C46.7 15.4 39.3 11.8 31.4 9.6C23.4 7.3 15.2 6.5 7 7.3' },
} as const;
const arrow = (point: keyof typeof ARROWS) => {
  const a = ARROWS[point], box = h('div', { class: `lucid-tour-arrow ${point}`, 'aria-hidden': 'true' });
  box.innerHTML = `<svg viewBox="0 0 ${a.w} ${a.h}" width="${a.w}" height="${a.h}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><g><path class="line halo" pathLength="1" d="${a.line}"/><path class="head halo" d="${a.head}"/><path class="line" pathLength="1" d="${a.line}"/><path class="head" d="${a.head}"/></g></svg>`; // fixed markup
  return box;
};

// Lucid's popup draws over the page's top right corner, where the first tip goes (user, 2026-12-26), so the tips wait
// until it's closed. The popup holds this connection for as long as it's open.
let popups = 0;
export function watchPopup(): void {
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== POPUP_PORT) return;
    popups++;
    port.onDisconnect.addListener(() => { popups--; });
  });
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)));

export class Tour {
  private step: 1 | 2 = 1;
  private shown = false;
  private target: HTMLElement | null = null;
  private seenTimer = 0;
  private readonly timer: number;
  private readonly arrows = { up: arrow('up'), left: arrow('left') };
  private readonly title = h('strong', {});
  private readonly text = h('p', {});
  private readonly count = h('span', { class: 'lucid-tour-count' });
  private readonly next = h('button', { type: 'button', class: 'lucid-tour-next', onclick: () => this.advance() }) as HTMLButtonElement;
  private readonly card = h('div', { class: 'lucid-tour-card', role: 'group', 'aria-label': 'Tips for Reader View' },
    h('button', { type: 'button', class: 'lucid-tour-x', 'aria-label': 'Close the tips', title: 'Close (Esc)', onclick: () => this.end() }, iconNode(ICONS.close)),
    h('div', { role: 'status' }, this.title, this.text), h('div', { class: 'lucid-tour-foot' }, this.count, this.next));
  private readonly el = h('div', { class: 'lucid-tour' }, this.card, this.arrows.up, this.arrows.left);
  private readonly place = () => { if (this.shown) this.position(); };
  private toolsEl: HTMLElement | null = null;
  private readonly used = () => { if (this.step === 1 && this.shown) this.advance(); };

  // Only for someone who hasn't had them.
  static wanted = tourWanted;
  static onAgain(cb: () => void): () => void {
    const fn = (c: Record<string, chrome.storage.StorageChange>, area: string) => { if (area === 'local' && c[KEY]?.newValue === false) cb(); };
    chrome.storage.onChanged.addListener(fn);
    return () => chrome.storage.onChanged.removeListener(fn);
  }

  constructor(private view: TourView, private onEnd: () => void) {
    view.scroller.prepend(this.el); // first in the Tab order; z-index keeps it above the article
    view.scroller.addEventListener('scroll', this.place, { passive: true });
    window.addEventListener('resize', this.place);
    this.timer = window.setInterval(() => this.tick(), 250);
  }

  // Esc.
  dismiss(): boolean {
    if (!this.shown) return false;
    this.end();
    return true;
  }

  // Closed before they came up (Reader View opened and left at once): they wait for next time.
  end(): void {
    if (this.seenTimer) this.seen();
    this.destroy();
  }

  destroy(): void {
    window.clearInterval(this.timer);
    window.clearTimeout(this.seenTimer);
    this.toolsEl?.removeEventListener('click', this.used);
    this.view.scroller.removeEventListener('scroll', this.place);
    window.removeEventListener('resize', this.place);
    this.show(false);
    window.setTimeout(() => this.el.remove(), 200);
    this.onEnd();
  }

  private seen(): void { void chrome.storage.local.set({ [KEY]: true }); }

  private advance(): void {
    if (this.step === 2 || !aiOn()) { this.end(); return; }
    this.step = 2;
    this.show(false); // the next tick brings the second one, once no panel is open
  }

  private tick(): void {
    if (popups > 0) {
      this.show(false);
      // The first tip covered before it could be read doesn't count.
      if (this.step === 1) { window.clearTimeout(this.seenTimer); this.seenTimer = 0; }
      return;
    }
    if (this.step === 2 && !aiOn()) { this.end(); return; }
    // The reader found the tools for selected text: nothing left to point at.
    if (this.view.selected()) { if (this.shown || this.step === 2) this.end(); return; }
    if (this.view.busy()) {
      if (this.step === 1 && this.shown) this.advance(); // opened with a shortcut
      else this.show(false);
      return;
    }
    if (!this.toolsEl) {
      this.toolsEl = this.view.tools();
      this.toolsEl?.addEventListener('click', this.used);
      return;
    }
    if (this.shown) { this.position(); return; }
    if (!this.position()) return;
    this.fill();
    this.position();
    this.show(true);
    this.seenTimer ||= window.setTimeout(() => this.seen(), AFTER);
  }

  private show(on: boolean): void {
    if (this.shown === on) return;
    this.shown = on;
    this.el.classList.toggle('on', on);
  }

  private fill(): void {
    const two = this.step === 2;
    this.title.textContent = two ? 'Select any text for AI help' : 'Your reading tools are here';
    this.text.textContent = two ? 'Lucid can explain it, simplify it, translate it or answer your question.'
      : 'Listen to the article, change its colors and text, or turn on a reading guide.';
    this.count.textContent = aiOn() ? `${this.step} of 2` : '';
    this.next.textContent = two || !aiOn() ? 'Got it' : 'Next';
  }

  // The first paragraph in view, kept while it stays there.
  private paragraph(top: number): HTMLElement | null {
    const fits = (p: Element) => { const r = p.getBoundingClientRect(); return r.height > 0 && r.top >= top + 8 && r.top < window.innerHeight - 180; };
    if (this.target?.isConnected && fits(this.target)) return this.target;
    return [...this.view.body.querySelectorAll<HTMLElement>('p')].find((p) => (p.textContent ?? '').trim().length > 40 && fits(p)) ?? null;
  }

  // Next to what it points at. False when that isn't on screen.
  private position(): boolean {
    const bar = this.toolsEl!.getBoundingClientRect();
    if (!bar.width) { this.show(false); return false; }
    // The theme's own accent, as on the header's open tool.
    const tone = getComputedStyle(this.toolsEl!);
    this.el.style.setProperty('--tour', tone.getPropertyValue('--t-accent').trim() || '#4f46e5');
    this.el.style.setProperty('--on-tour', tone.getPropertyValue('--t-on-accent').trim() || '#ffffff');
    const width = this.view.scroller.clientWidth, w = Math.min(WIDE, width - 32);
    const { up, left } = ARROWS, cardH = this.card.offsetHeight;
    const at = (e: HTMLElement, x: number, y: number) => { e.style.left = `${Math.round(x)}px`; e.style.top = `${Math.round(y)}px`; };
    if (this.step === 1) {
      const x = bar.left + bar.width / 2 - up.tip[0], top = bar.bottom + 4;
      this.el.dataset.point = 'up';
      at(this.arrows.up, x, top);
      at(this.card, clamp(x + up.from[0] - w / 2, 16, width - 16 - w), top + up.h);
      return true;
    }
    const p = this.target = this.paragraph(bar.bottom);
    if (!p) { this.show(false); return false; }
    const r = p.getBoundingClientRect(), column = this.view.body.getBoundingClientRect();
    const beside = column.right + 28;
    if (beside + SLIM + 8 <= width) { // the card in the margin, the arrow curving over from it to the text
      const y = r.top + Math.min(r.height, 60) / 2, low = y - left.tip[1] + left.h;
      const flip = low + cardH > window.innerHeight - 16; // no room below: the card goes above, the arrow upside down
      this.el.dataset.point = 'left';
      this.arrows.left.classList.toggle('flip', flip);
      at(this.arrows.left, column.right + GAP, flip ? y - left.h + left.tip[1] : y - left.tip[1]);
      at(this.card, beside, flip ? Math.max(bar.bottom + 8, y - left.h + left.tip[1] - cardH) : low);
    } else { // no room beside the text: under the paragraph, or its first lines when it's long
      const y = Math.min((r.bottom < window.innerHeight - 280 ? r.bottom : r.top + 96) + GAP, window.innerHeight - 16 - cardH - up.h);
      this.el.dataset.point = 'up';
      at(this.arrows.up, column.left + 24, y);
      at(this.card, clamp(column.left, 16, width - 16 - w), y + up.h);
    }
    return true;
  }
}

export const TOUR_CSS = `
.lucid-tour { position: fixed; inset: 0; z-index: 5; pointer-events: none; color: var(--tour); opacity: 0; visibility: hidden; transition: opacity .18s ease, visibility 0s .18s; }
.lucid-tour.on { opacity: 1; visibility: visible; transition: opacity .18s ease; }
.lucid-tour-card { position: absolute; box-sizing: border-box; width: ${WIDE}px; max-width: calc(100vw - 32px); padding: 14px 16px 12px; border-radius: 18px; corner-shape: squircle; pointer-events: auto;
  background: var(--tour); color: var(--on-tour); font: 400 13px/18px var(--ui-font); box-shadow: 0 12px 32px rgba(15,23,42,.22); }
.lucid-tour[data-point="left"] .lucid-tour-card { width: ${SLIM}px; }
.lucid-tour-card strong { display: block; padding-right: 24px; font-weight: 600; font-size: 14px; line-height: 20px; text-wrap: balance; }
.lucid-tour-card p { margin: 4px 0 0; }
.lucid-tour-foot { display: flex; align-items: center; justify-content: space-between; min-height: 32px; margin-top: 10px; }
.lucid-tour-card button { all: unset; box-sizing: border-box; cursor: pointer; corner-shape: squircle; }
.lucid-tour-card button:focus-visible { outline: 2px solid var(--on-tour); outline-offset: 2px; }
.lucid-tour-card .lucid-tour-next { height: 32px; padding: 0 14px; margin-left: auto; border-radius: 13px; background: var(--on-tour); color: var(--tour); font: 600 13px/32px var(--ui-font); text-align: center; }
.lucid-tour-card .lucid-tour-next:hover { background: color-mix(in srgb, var(--on-tour) 88%, var(--tour)); }
.lucid-tour-card .lucid-tour-x { position: absolute; top: 10px; right: 10px; width: 28px; height: 28px; display: grid; place-items: center; border-radius: 13px; }
.lucid-tour-card .lucid-tour-x:hover { background: color-mix(in srgb, var(--on-tour) 16%, transparent); }
.lucid-tour-x svg { width: 16px; height: 16px; }
.lucid-tour-arrow { position: absolute; }
.lucid-tour[data-point="up"] .lucid-tour-arrow.left, .lucid-tour[data-point="left"] .lucid-tour-arrow.up { display: none; }
.lucid-tour-arrow svg { display: block; overflow: visible; }
.lucid-tour-arrow.flip svg { transform: scaleY(-1); }
.lucid-tour-arrow .halo { stroke: var(--bg); stroke-width: 9; }
.lucid-tour-arrow .line { stroke-dasharray: 1; }
/* It draws itself around the loop, then nudges toward what it points at five times (about five seconds in all) and rests. */
.lucid-tour.on .lucid-tour-arrow .line { animation: lucid-tour-draw .95s cubic-bezier(.45,.05,.35,1) .1s both; }
.lucid-tour.on .lucid-tour-arrow .head { animation: lucid-tour-in .2s ease .9s both; }
.lucid-tour.on .lucid-tour-arrow g { animation: lucid-tour-nudge .7s ease-in-out 1.3s 5; }
.lucid-tour.on .lucid-tour-arrow.left g { animation-name: lucid-tour-nudge-x; }
@keyframes lucid-tour-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes lucid-tour-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes lucid-tour-nudge-x { 50% { transform: translateX(5px); } }
@keyframes lucid-tour-nudge { 50% { transform: translateY(5px); } }
@media print { .lucid-tour { display: none !important; } }
`;
