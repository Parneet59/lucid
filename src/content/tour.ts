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

// One even line with a loop in it (user, 2026-12-26: "this kind of arrow instead of this crooked one"), drawn as if by hand
// ("can you make the arrow have an handrawn animation"). Both start at the card's edge below; `tip` is where the head ends
// and `from` where the line starts. `pace`: a hand slows down around the loop. `takes`: the same arrow drawn three times (line,
// then the head's two strokes), under a pixel or so apart; flipping between them is the wobble of a hand-drawn film.
const ARROWS = {
  up: { w: 62, h: 90, tip: [7.3, 7], from: [50.1, 83], pace: 'linear(0, 0.055, 0.125, 0.186, 0.239, 0.289, 0.338, 0.388, 0.437, 0.486, 0.536, 0.588, 0.647, 0.72, 0.815, 0.916, 1)',
    takes: [
      ['M50.1 83C45.3 81.2 40.8 78.8 36.8 75.7C32.8 72.6 29.2 68.7 27.3 63.9C25.4 59.2 25.4 53.6 27.9 49.2C30.3 44.7 35.3 41.8 40.4 41.8C45.5 41.9 50.4 45 52.7 49.6C54.9 54.1 54.4 59.9 51.4 64C48.4 68.2 43.2 70.4 38.1 70.1C33 69.8 28.2 67.2 24.5 63.8C20.8 60.3 18 56 15.6 51.4C13.3 46.9 11.5 42.1 10.1 37.2C8.7 32.3 7.8 27.3 7.3 22.2C6.9 17.2 6.9 12.1 7.3 7',
        'M7.3 7 14.4 15.5',
        'M7.3 7 -0.3 14.9'],
      ['M50.8 82.4C46.2 80.4 41.8 77.9 37.8 74.7C33.8 71.6 30.2 67.6 28.2 63C26.2 58.3 25.9 52.8 28.2 48.5C30.4 44.2 35.1 41.4 40 41.6C44.9 41.9 49.7 45.2 51.9 49.9C54 54.6 53.5 60.5 50.6 64.7C47.7 68.9 42.6 71.2 37.7 70.9C32.8 70.6 28.2 68 24.7 64.4C21.2 60.8 18.5 56.4 16.2 51.7C13.9 47.1 12.1 42.2 10.7 37.2C9.3 32.2 8.3 27 7.7 21.9C7.2 16.7 7 11.6 7.3 6.5',
        'M7.3 6.5 14.6 14.8',
        'M7.3 6.5 -0.1 14.6'],
      ['M49.2 84C44.3 82.4 39.7 79.9 35.7 76.7C31.7 73.4 28.3 69.2 26.5 64.3C24.8 59.3 24.9 53.4 27.6 48.8C30.2 44.1 35.4 40.9 40.7 40.9C45.9 41 51 44.1 53.4 48.8C55.7 53.5 55.2 59.5 52.2 63.8C49.2 68.1 43.9 70.6 38.7 70.5C33.5 70.4 28.6 67.9 24.8 64.5C20.9 61 17.9 56.7 15.4 52C13 47.4 11 42.5 9.6 37.4C8.1 32.4 7.2 27.2 6.7 22C6.3 16.8 6.4 11.6 6.9 6.5',
        'M6.9 6.5 13.8 15',
        'M6.9 6.5 -0.9 14.3'],
    ] },
  left: { w: 91, h: 90, tip: [7, 7.3], from: [83.4, 83], pace: 'linear(0, 0.063, 0.145, 0.21, 0.265, 0.315, 0.364, 0.413, 0.462, 0.511, 0.561, 0.613, 0.675, 0.753, 0.843, 0.93, 1)',
    takes: [
      ['M83.4 83C83.6 76.8 83.1 70.7 81.8 64.6C80.5 58.6 78.4 52.7 75 47.6C71.7 42.4 66.7 38 60.7 36.6C54.7 35.1 47.9 37 43.9 41.7C39.9 46.4 39.1 53.5 41.9 59C44.7 64.5 51 67.9 57.1 67.4C63.3 66.8 68.8 62.3 70.9 56.6C73.1 50.8 72.1 44.2 69.5 38.7C66.9 33.1 62.8 28.3 58.2 24.2C53.6 20.1 48.4 16.7 42.9 14C37.3 11.3 31.4 9.3 25.4 8.2C19.3 7 13.1 6.7 7 7.3',
        'M7 7.3 15.1 -0.2',
        'M7 7.3 15.3 14.5'],
      ['M84.1 82.4C84.5 76 84.1 69.7 82.8 63.7C81.5 57.6 79.4 51.7 75.9 46.6C72.4 41.5 67.2 37.2 61 35.9C54.8 34.6 47.8 36.7 43.6 41.5C39.4 46.4 38.3 53.7 41.1 59.3C43.8 64.9 50.1 68.5 56.4 68.1C62.6 67.6 68.2 63.1 70.5 57.4C72.9 51.6 72.1 44.9 69.7 39.3C67.2 33.7 63.2 28.8 58.7 24.5C54.2 20.3 49.1 16.7 43.5 13.9C38 11.1 32 9 25.8 7.8C19.6 6.6 13.3 6.2 7 6.7',
        'M7 6.7 15.1 -0.7',
        'M7 6.7 15.2 14'],
      ['M82.5 84C82.6 78 82 71.7 80.7 65.6C79.4 59.4 77.4 53.3 74.2 47.9C71 42.5 66.2 37.8 60.4 36.2C54.6 34.5 48.1 36.2 44.2 40.8C40.4 45.5 39.7 52.6 42.6 58.2C45.5 63.8 51.8 67.5 58 67.1C64.1 66.8 69.5 62.5 71.6 56.9C73.6 51.4 72.5 44.9 69.7 39.4C66.9 33.8 62.7 29 58 24.8C53.2 20.6 48 17 42.4 14.2C36.8 11.3 30.8 9.2 24.8 7.9C18.8 6.6 12.6 6.2 6.6 6.7',
        'M6.6 6.7 14.7 -0.7',
        'M6.6 6.7 14.8 14.1'],
    ] },
} as const;
const PARTS = ['line', 'head one', 'head two'];
// The halo is the page's color, so the arrow reads over words in a narrow window.
const arrow = (point: keyof typeof ARROWS) => {
  const a = ARROWS[point], box = h('div', { class: `lucid-tour-arrow ${point}`, 'aria-hidden': 'true' });
  const drawn = (halo: string) => PARTS.map((c, i) => `<path class="${c}${halo}" pathLength="1" d="${a.takes[0][i]}"/>`).join('');
  box.innerHTML = `<svg viewBox="0 0 ${a.w} ${a.h}" width="${a.w}" height="${a.h}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${drawn(' halo')}${drawn('')}</svg>`; // fixed markup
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
  private soon = 0; // the second tip right after Next, without waiting for the timer
  private readonly arrows = { up: arrow('up'), left: arrow('left') };
  private readonly title = h('strong', {});
  private readonly text = h('p', {});
  private readonly count = h('span', { class: 'lucid-tour-count' });
  private readonly next = h('button', { type: 'button', class: 'lucid-tour-next', onclick: () => { this.soon = window.setTimeout(() => this.tick(), 180); this.advance(); } }) as HTMLButtonElement;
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
    window.clearTimeout(this.soon);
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
.lucid-tour-arrow path { stroke-dasharray: 1 2; }
/* The line, then the pen lifts for each stroke of the head. It wobbles for three seconds (under four in all) and rests. */
${(['up', 'left'] as const).map((k) => PARTS.map((c, i) => {
    const draw = [`.48s ${ARROWS[k].pace}`, '.07s ease-out .52s', '.07s ease-out .62s'][i];
    const part = `${k}-${i}`, [one, two, three] = ARROWS[k].takes;
    return `.lucid-tour.on .${k} .${c.replace(' ', '.')} { animation: lucid-tour-draw ${draw} both, lucid-tour-${part} .5s step-end .8s 6; }
@keyframes lucid-tour-${part} { 0%, 100% { d: path("${one[i]}"); } 33% { d: path("${two[i]}"); } 67% { d: path("${three[i]}"); } }`;
  }).join('\n')).join('\n')}
@keyframes lucid-tour-draw { from { stroke-dashoffset: 1.02; } to { stroke-dashoffset: 0; } }
@media print { .lucid-tour { display: none !important; } }
`;
