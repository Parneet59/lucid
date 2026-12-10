import { chevron } from '../shared/chevron';
import { h } from './dom';
import { scrollBehavior } from './motion';
import type { ArticleMap } from './nav';
import type { Highlights } from './highlights';
import { highlightList } from './hllist';

// Below this width the panel can't sit beside the text (matches the CSS).
const NARROW = 1000;
import { ICONS } from './icons';

const OPEN_KEY = 'sideOpen';
type Tab = 'contents' | 'highlights';

// "Outline & notes" in reading view: the article outline and this article's
// highlights and notes. Docked on the left, shown or hidden from Reading
// settings → Show outline (off by default, remembered) or the M key. On wide windows the article moves over so the
// panel never covers the text.
export class SidePanel {
  readonly el: HTMLElement;
  readonly handle: HTMLElement;
  private tab: Tab = 'contents';
  private tabs: HTMLElement;
  private content: HTMLElement;

  constructor(private scroller: HTMLElement, private map: ArticleMap, private highlights: Highlights, private onToggle: () => void) {
    map.el.hidden = false;
    this.tabs = h('div', { class: 'lucid-side-tabs', role: 'tablist' });
    this.content = h('div', { class: 'lucid-side-content' });
    this.el = h('aside', { class: 'lucid-side', hidden: true, 'aria-label': 'Outline and notes' },
      h('div', { class: 'lucid-side-head' },
        this.tabs,
        h('button', { type: 'button', class: 'lucid-side-close lucid-x', 'aria-label': 'Collapse panel', title: 'Collapse (m)', onclick: () => this.toggle(false, true) }),
      ),
      this.content,
    );
    (this.el.querySelector('.lucid-side-close') as HTMLElement).innerHTML = chevron('left');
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
    if (this.isOpen()) requestAnimationFrame(() => this.map.update());
    if (remember) void chrome.storage.local.set({ [OPEN_KEY]: this.isOpen() });
    this.onToggle();
  }

  show(tab: Tab, remember = true): void {
    this.tab = tab;
    this.render();
    this.toggle(true, remember);
  }

  get currentTab(): Tab { return this.tab; }

  private render(): void {
    const n = this.highlights.count();
    const tabBtn = (id: Tab, label: string) => h('button', {
      type: 'button', role: 'tab', 'data-tab': id, class: this.tab === id ? 'on' : '', 'aria-selected': String(this.tab === id),
      onclick: () => { this.tab = id; this.render(); },
    }, label);
    this.tabs.replaceChildren(tabBtn('contents', 'Outline'), tabBtn('highlights', n ? `Highlights (${n})` : 'Highlights'));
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
