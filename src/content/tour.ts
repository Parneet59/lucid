// The first-time tips in Reader View (user, 2026-12-26), once for each person, not for each site: an arrow to the tools in
// the header, then one to the text, which has the AI tools when you select it. The tips only point: nothing is dimmed or
// blocked, and using what they point at counts as reading them.
import { h, iconNode } from './dom';
import { ICONS } from './icons';
import { aiOn } from './aiswitch';

const KEY = 'tourSeen'; // Settings → About → Show the tips again sets it back
const AFTER = 4000;     // on screen this long, it counts as seen even if the page is left without an answer
const ARROW = 56;       // the arrow's length
const GAP = 6;
const WIDE = 240, SLIM = 208;  // the tip's width; slim beside the text

export interface TourView {
  tools: () => HTMLElement | null; // the header's tools, once they're up
  busy: () => boolean;             // a panel, menu or Settings is open
  selected: () => boolean;         // the selection toolbar is up
  scroller: HTMLElement;
  body: HTMLElement;
}

// Drawn pointing up; turned for the text. The halo is the page's color, so it reads over words in a narrow window.
const arrow = () => {
  const box = h('div', { class: 'lucid-tour-arrow', 'aria-hidden': 'true' });
  box.innerHTML = `<svg viewBox="0 0 44 ${ARROW}" width="44" height="${ARROW}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><g><path class="line halo" pathLength="1" d="M34 54C34 38 22 34 22 4"/><path class="head halo" d="M13 14 22 4l9 10"/><path class="line" pathLength="1" d="M34 54C34 38 22 34 22 4"/><path class="head" d="M13 14 22 4l9 10"/></g></svg>`; // fixed markup
  return box;
};

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)));

export class Tour {
  private step: 1 | 2 = 1;
  private shown = false;
  private target: HTMLElement | null = null;
  private seenTimer = 0;
  private readonly timer: number;
  private readonly arrow = arrow();
  private readonly title = h('strong', {});
  private readonly text = h('p', {});
  private readonly count = h('span', { class: 'lucid-tour-count' });
  private readonly next = h('button', { type: 'button', class: 'lucid-tour-next', onclick: () => this.advance() }) as HTMLButtonElement;
  private readonly card = h('div', { class: 'lucid-tour-card', role: 'group', 'aria-label': 'Tips for Reader View' },
    h('button', { type: 'button', class: 'lucid-tour-x', 'aria-label': 'Close the tips', title: 'Close (Esc)', onclick: () => this.end() }, iconNode(ICONS.close)),
    h('div', { role: 'status' }, this.title, this.text), h('div', { class: 'lucid-tour-foot' }, this.count, this.next));
  private readonly el = h('div', { class: 'lucid-tour' }, this.card, this.arrow);
  private readonly place = () => { if (this.shown) this.position(); };
  private toolsEl: HTMLElement | null = null;
  private readonly used = () => { if (this.step === 1 && this.shown) this.advance(); };

  // Only for someone who hasn't had them.
  static async wanted(): Promise<boolean> { return (await chrome.storage.local.get(KEY))[KEY] !== true; }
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
    const at = (e: HTMLElement, x: number, y: number) => { e.style.left = `${Math.round(x)}px`; e.style.top = `${Math.round(y)}px`; };
    if (this.step === 1) {
      const x = bar.left + bar.width / 2, top = bar.bottom + 8 + GAP;
      this.el.dataset.point = 'up';
      at(this.arrow, x - 22, top);
      at(this.card, clamp(x + 12 - w / 2, 16, width - 16 - w), top + ARROW + GAP);
      return true;
    }
    const p = this.target = this.paragraph(bar.bottom);
    if (!p) { this.show(false); return false; }
    const r = p.getBoundingClientRect(), column = this.view.body.getBoundingClientRect();
    const beside = column.right + GAP + ARROW + GAP;
    if (beside + SLIM + 8 <= width) {
      const y = r.top + Math.min(r.height, 60) / 2;
      this.el.dataset.point = 'left';
      at(this.arrow, column.right + GAP, y - 22);
      at(this.card, beside, clamp(y + 12 - this.card.offsetHeight / 2, bar.bottom + 16, window.innerHeight - 16 - this.card.offsetHeight));
    } else { // no room beside the text: under the paragraph, or its first lines when it's long
      const y = (r.bottom < window.innerHeight - 240 ? r.bottom : r.top + 96) + GAP;
      this.el.dataset.point = 'up';
      at(this.arrow, column.left + 40, y);
      at(this.card, clamp(column.left, 16, width - 16 - w), Math.min(y + ARROW + GAP, window.innerHeight - 16 - this.card.offsetHeight));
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
.lucid-tour-arrow { position: absolute; width: 44px; height: ${ARROW}px; }
.lucid-tour-arrow svg { display: block; overflow: visible; }
/* Turned a quarter to the left around its own box, which is then as long as it was tall. */
.lucid-tour[data-point="left"] .lucid-tour-arrow { width: ${ARROW}px; height: 44px; }
.lucid-tour[data-point="left"] .lucid-tour-arrow svg { transform-origin: 0 0; transform: translateY(44px) rotate(-90deg); }
.lucid-tour-arrow .halo { stroke: var(--bg); stroke-width: 9; }
.lucid-tour-arrow .line { stroke-dasharray: 1; }
/* It draws itself, then nudges toward what it points at six times (under five seconds) and rests. */
.lucid-tour.on .lucid-tour-arrow .line { animation: lucid-tour-draw .5s cubic-bezier(.22,.61,.36,1) both; }
.lucid-tour.on .lucid-tour-arrow .head { animation: lucid-tour-in .2s ease .38s both; }
.lucid-tour.on .lucid-tour-arrow g { animation: lucid-tour-nudge .7s ease-in-out .7s 6; }
@keyframes lucid-tour-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes lucid-tour-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes lucid-tour-nudge { 50% { transform: translateY(5px); } }
@media print { .lucid-tour { display: none !important; } }
`;
