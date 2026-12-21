import { h } from './dom';
import { reducedMotion, scrollBehavior } from './motion';
import type { ArticleMap } from './nav';
import type { Highlights } from './highlights';
import { highlightList } from './hllist';

// Below this width the panel can't sit beside the text (matches the CSS).
const NARROW = 1000;
import { ICONS } from './icons';

const OPEN_KEY = 'sideOpen';
type Tab = 'contents' | 'highlights';

// "Outline & notes" in reading view: the article outline and this article's
// highlights and notes. Shown or hidden from Reading settings → Show outline
// (off by default, remembered), the header's Highlights button or the M key.
// Same look as the original page's panel (pagepanel.ts): full height under the
// header, flush with the left edge, text tabs with a sliding underline.
// It floats over the article; the text doesn't move (user, 2026-12-14).
export class SidePanel {
  readonly el: HTMLElement;
  readonly handle: HTMLElement;
  private tab: Tab = 'contents';
  private tabs: HTMLElement;
  private tabBtns: HTMLElement;
  private ind: HTMLElement;
  private shown: Tab | null = null;
  private content: HTMLElement;

  constructor(private scroller: HTMLElement, private map: ArticleMap, private highlights: Highlights, private onToggle: () => void) {
    map.el.hidden = false;
    this.tabBtns = h('div', { class: 'lucid-side-btns' });
    this.ind = h('span', { class: 'lucid-side-ind', 'aria-hidden': 'true' });
    this.tabs = h('div', { class: 'lucid-side-tabs', role: 'tablist' }, this.tabBtns, this.ind);
    this.content = h('div', { class: 'lucid-side-content' });
    this.el = h('aside', { class: 'lucid-side', hidden: true, 'aria-label': 'Outline and notes' },
      h('div', { class: 'lucid-side-head' },
        this.tabs,
        h('button', { type: 'button', class: 'lucid-side-close', 'aria-label': 'Close', title: 'Close (m)', onclick: () => this.toggle(false, true) }),
      ),
      this.content,
    );
    (this.el.querySelector('.lucid-side-close') as HTMLElement).innerHTML = ICONS.close;
    this.handle = h('button', { type: 'button', class: 'lucid-side-handle', 'aria-label': 'Show outline and notes', title: 'Outline & notes (m)', onclick: () => this.toggle(true, true) });
    this.handle.innerHTML = ICONS.outline;
    // A new or removed highlight also updates the header's Highlights button.
    highlights.onChange = () => { this.render(); this.onToggle(); };
    this.render();
  }

  // Opens it if it was left open (the default).
  async restore(): Promise<void> {
    const stored = (await chrome.storage.local.get(OPEN_KEY))[OPEN_KEY];
    // In a narrow window (or zoomed in) there's no room beside the text: the
    // panel would cover it, so it starts collapsed there and opens over the text.
    if (window.innerWidth < NARROW) { this.toggle(false, false, true); return; }
    this.toggle(!!stored, false, true);
  }

  isOpen(): boolean { return !this.el.hidden; }

  toggle(force?: boolean, remember = true, quiet = false): void {
    this.el.hidden = force === undefined ? !this.el.hidden : !force;
    this.el.classList.toggle('lucid-side-quiet', quiet);
    this.scroller.classList.toggle('lucid-side-open', this.isOpen());
    this.handle.hidden = true; // shown or hidden from Reading settings → Show outline (or M)
    this.shown = this.isOpen() ? this.tab : null;
    if (this.isOpen()) requestAnimationFrame(() => { this.map.update(); this.placeInd(false); });
    if (remember) void chrome.storage.local.set({ [OPEN_KEY]: this.isOpen() });
    this.onToggle();
  }

  show(tab: Tab, remember = true): void {
    this.tab = tab;
    this.render();
    this.toggle(true, remember);
  }

  get currentTab(): Tab { return this.tab; }

  // The underline sits under the open tab and slides to a new one.
  private placeInd(animate: boolean): void {
    const b = this.tabBtns.querySelector<HTMLElement>('button.on');
    if (!b || !b.offsetWidth) { this.ind.style.opacity = '0'; return; }
    this.ind.classList.toggle('glide', animate && !reducedMotion());
    this.ind.style.opacity = '1';
    this.ind.style.transform = `translateX(${b.offsetLeft}px)`;
    this.ind.style.width = `${b.offsetWidth}px`;
  }

  private render(): void {
    const n = this.highlights.count();
    const tabBtn = (id: Tab, label: string, count = 0) => h('button', {
      type: 'button', role: 'tab', 'data-tab': id, class: this.tab === id ? 'on' : '', 'aria-selected': String(this.tab === id),
      onclick: () => { this.tab = id; this.render(); },
    }, label, ...(count ? [h('span', { class: 'n' }, String(count))] : []));
    this.tabBtns.replaceChildren(tabBtn('contents', 'Outline'), tabBtn('highlights', 'Highlights', n));
    // Switching tabs: the content pushes in from the side of the new tab (fade only with reduced motion).
    const from = this.shown;
    this.shown = this.isOpen() ? this.tab : null;
    requestAnimationFrame(() => this.placeInd(from !== null));
    if (from !== null && from !== this.tab) {
      const order: Tab[] = ['contents', 'highlights'];
      const dir = order.indexOf(this.tab) > order.indexOf(from) ? 1 : -1;
      const moves = !reducedMotion();
      this.content.animate(moves
        ? [{ opacity: 0, transform: `translateX(${dir * 24}px)` }, { opacity: 1, transform: 'none' }]
        : [{ opacity: 0 }, { opacity: 1 }], { duration: moves ? 260 : 150, easing: 'cubic-bezier(.22,.61,.36,1)' });
      this.content.scrollTop = 0;
    }
    this.content.replaceChildren(this.tab === 'contents'
      ? this.map.el
      : highlightList(this.highlights, (id) => this.jump(id), 'No highlights yet. Select text and press Highlight (h). Click a highlight to add a note.'));
  }

  private jump(id: string): void {
    const mark = this.highlights.marks(id)[0];
    if (!mark) return;
    const top = mark.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top + this.scroller.scrollTop - this.scroller.clientHeight / 3;
    this.scroller.scrollTo({ top, behavior: scrollBehavior() });
    mark.classList.add('lucid-hl-flash');
    window.setTimeout(() => mark.classList.remove('lucid-hl-flash'), 1200);
  }
}
