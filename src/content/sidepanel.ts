import { h } from './dom';
import type { ArticleMap } from './nav';
import type { Highlights } from './highlights';

// "Outline & notes" side panel, opened from the dock (or m): the article outline and this
// article's highlights and notes. It overlays the right edge and takes no space
// while closed.
export class SidePanel {
  readonly el: HTMLElement;
  private tab: 'contents' | 'highlights' = 'contents';
  private tabs: HTMLElement;
  private content: HTMLElement;

  constructor(private scroller: HTMLElement, private map: ArticleMap, private highlights: Highlights, private onToggle: () => void) {
    map.el.hidden = false;
    this.tabs = h('div', { class: 'lucid-side-tabs', role: 'tablist' });
    this.content = h('div', { class: 'lucid-side-content' });
    this.el = h('aside', { class: 'lucid-side', hidden: true, 'aria-label': 'Outline and notes' },
      h('div', { class: 'lucid-side-head' },
        this.tabs,
        h('button', { type: 'button', class: 'lucid-side-close lucid-x', 'aria-label': 'Close panel', onclick: () => this.toggle(false) }, '×'),
      ),
      this.content,
    );
    highlights.onChange = () => this.render();
    this.render();
  }

  isOpen(): boolean { return !this.el.hidden; }

  toggle(force?: boolean): void {
    this.el.hidden = force === undefined ? !this.el.hidden : !force;
    this.scroller.classList.toggle('lucid-side-open', this.isOpen());
    if (this.isOpen()) requestAnimationFrame(() => this.map.update());
    this.onToggle();
  }

  show(tab: 'contents' | 'highlights'): void {
    this.tab = tab;
    this.render();
    this.toggle(true);
  }

  private render(): void {
    const n = this.highlights.count();
    const tabBtn = (id: 'contents' | 'highlights', label: string) => h('button', {
      type: 'button', role: 'tab', 'data-tab': id, class: this.tab === id ? 'on' : '', 'aria-selected': String(this.tab === id),
      onclick: () => { this.tab = id; this.render(); },
    }, label);
    this.tabs.replaceChildren(tabBtn('contents', 'Outline'), tabBtn('highlights', n ? `Highlights (${n})` : 'Highlights'));
    this.content.replaceChildren(this.tab === 'contents' ? this.map.el : this.highlightList());
  }

  private highlightList(): HTMLElement {
    const list = this.highlights.all();
    if (!list.length) {
      return h('p', { class: 'lucid-note lucid-hl-empty' }, 'No highlights yet. Select text and press Highlight (h). Click a highlight to add a note.');
    }
    const ol = h('ol', { class: 'lucid-hl-list' });
    for (const item of list) {
      const quote = item.quote.replace(/\s+/g, ' ').trim();
      ol.append(h('li', {},
        h('button', { type: 'button', 'data-hl-jump': item.id, onclick: () => this.jump(item.id) },
          h('span', { class: 'lucid-hl-quote' }, quote.length > 160 ? quote.slice(0, 160) + '…' : quote),
          item.note ? h('span', { class: 'lucid-hl-note-text' }, item.note) : null,
        ),
      ));
    }
    return ol;
  }

  private jump(id: string): void {
    const mark = this.highlights.marks(id)[0];
    if (!mark) return;
    const top = mark.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top + this.scroller.scrollTop - this.scroller.clientHeight / 3;
    this.scroller.scrollTo({ top, behavior: 'smooth' });
    mark.classList.add('lucid-hl-flash');
    window.setTimeout(() => mark.classList.remove('lucid-hl-flash'), 1200);
  }
}
