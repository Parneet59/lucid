import { h } from './dom';
import { scrollBehavior } from './motion';
import { readingBlocks } from './aids';

// ---------- Article map ----------

export class ArticleMap {
  readonly el: HTMLElement;
  readonly progress: HTMLElement;
  private headings: HTMLElement[];
  private items: HTMLElement[] = [];
  private raf = 0;
  private minutes = 0;

  constructor(private scroller: HTMLElement, body: HTMLElement, title: string) {
    this.headings = [...body.querySelectorAll<HTMLElement>('h2, h3, h4')].filter((el) => (el.textContent ?? '').trim());
    this.progress = h('div', { class: 'lucid-progress' }, h('div', { class: 'lucid-progress-fill' }));
    this.el = h('nav', { class: 'lucid-map', 'aria-label': 'Article map' });

    const list = h('ol');
    const top = this.item(title, 2, () => this.scroller.scrollTo({ top: 0, behavior: scrollBehavior() }));
    list.append(top);
    this.items.push(top);
    for (const hd of this.headings) {
      const level = Number(hd.tagName[1]);
      const li = this.item((hd.textContent ?? '').trim(), level, () => this.scrollTo(hd));
      list.append(li);
      this.items.push(li);
    }
    this.el.append(
      h('div', { class: 'lucid-map-head' }, h('strong', {}, 'Outline'), h('span', { class: 'lucid-map-pct' })),
      this.headings.length ? list : h('p', { class: 'lucid-note' }, 'No sections in this article.'),
    );

    scroller.addEventListener('scroll', () => this.schedule(), { passive: true });
    this.update();
  }

  // "Paused here" next to the section where you stopped last time.
  // Total reading time, for "min left" in the outline and under the headline.
  setMinutes(m: number): void {
    this.minutes = m;
    this.update();
  }

  markPaused(el: HTMLElement, pct: number): void {
    this.clearPaused();
    const btn = h('button', {
      type: 'button', class: 'lucid-map-paused', title: `Jump to where you paused (${pct}%)`,
      onclick: () => { this.scrollTo(el); flash(el); },
    }, 'Paused here');
    let idx = 0;
    this.headings.forEach((hd, i) => { if (hd.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) idx = i + 1; });
    const li = this.headings.length ? this.items[idx] : null;
    if (li) li.append(btn);
    else this.el.querySelector('.lucid-map-head')?.after(btn);
  }

  clearPaused(): void {
    this.el.querySelectorAll('.lucid-map-paused').forEach((b) => b.remove());
  }

  private item(text: string, level: number, go: () => void): HTMLElement {
    return h('li', { class: `lucid-map-l${level}` }, h('button', { type: 'button', onclick: go }, text));
  }

  private scrollTo(el: HTMLElement): void {
    const top = el.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top + this.scroller.scrollTop - 64;
    this.scroller.scrollTo({ top, behavior: scrollBehavior() });
  }

  private schedule(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.update(); });
  }

  update(): void {
    const s = this.scroller;
    const max = Math.max(1, s.scrollHeight - s.clientHeight);
    const pct = Math.min(100, Math.round((s.scrollTop / max) * 100));
    (this.progress.firstChild as HTMLElement).style.width = `${pct}%`;
    const pctEl = this.el.querySelector('.lucid-map-pct');
    const left = Math.ceil(this.minutes * (1 - pct / 100));
    if (pctEl) pctEl.textContent = this.minutes && pct < 100 && pct > 0 ? `${pct}% · ${left} min left` : `${pct}% read`;
    const time = s.querySelector<HTMLElement>('.lucid-time');
    if (time && this.minutes) time.textContent = pct < 2 ? `${this.minutes} min read` : pct >= 98 ? 'Finished' : `${left} min left`;

    // Current section = last heading above the top third of the screen.
    const line = s.getBoundingClientRect().top + s.clientHeight / 3;
    let current = 0;
    this.headings.forEach((hd, i) => { if (hd.getBoundingClientRect().top <= line) current = i + 1; });
    this.items.forEach((li, i) => li.classList.toggle('on', i === current));
  }
}

// ---------- Resume reading position ----------

export interface Position {
  block: number;   // index of the reader block at the top of the screen (-1: saved on the page)
  offset: number;  // how far into that block (0..1)
  pct: number;     // overall progress, for display
  at: number;      // timestamp
  text?: string;   // start of that block's text, to find it in reading view or on the page
}

// The start of a block's text, used to find the same paragraph again.
export function snippet(el: Element): string {
  return (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function findBySnippet(blocks: HTMLElement[], text?: string): HTMLElement | null {
  if (!text) return null;
  return blocks.find((b) => snippet(b) === text) ?? blocks.find((b) => snippet(b).startsWith(text.slice(0, 40))) ?? null;
}

// A brief tint on the paragraph you paused at.
export function flash(el: HTMLElement): void {
  el.animate?.([
    { backgroundColor: 'rgba(99, 102, 241, 0.24)', boxShadow: '0 0 0 6px rgba(99, 102, 241, 0.24)', borderRadius: '4px' },
    { backgroundColor: 'rgba(99, 102, 241, 0)', boxShadow: '0 0 0 6px rgba(99, 102, 241, 0)', borderRadius: '4px' },
  ], { duration: 2600, easing: 'ease-in' });
}

export async function loadPosition(key = articleKey()): Promise<Position | null> {
  return (await loadAll())[key] ?? null;
}

export function worthResuming(pos: Position | null): pos is Position {
  return !!pos && pos.pct >= 3 && pos.pct <= 97;
}

export async function savePosition(pos: Position, key = articleKey()): Promise<void> {
  const all = await loadAll();
  all[key] = pos;
  const keys = Object.keys(all);
  if (keys.length > MAX_ENTRIES) {
    keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - MAX_ENTRIES).forEach((k) => delete all[k]);
  }
  await chrome.storage.local.set({ [KEY]: all });
}

const KEY = 'positions';
const MAX_ENTRIES = 300;

// Same article regardless of hash or tracking params.
export function articleKey(loc: Location = location): string {
  const u = new URL(loc.href);
  u.hash = '';
  for (const p of [...u.searchParams.keys()]) {
    if (/^(utm_|fbclid|gclid|mc_|ref$|ref_src|smid|cmpid)/i.test(p)) u.searchParams.delete(p);
  }
  return u.toString();
}

async function loadAll(): Promise<Record<string, Position>> {
  return ((await chrome.storage.local.get(KEY))[KEY] as Record<string, Position>) ?? {};
}

export class ResumeTracker {
  private blocks: HTMLElement[];
  private timer = 0;
  private key = articleKey();

  constructor(private scroller: HTMLElement, body: HTMLElement) {
    this.blocks = readingBlocks(body);
    scroller.addEventListener('scroll', () => this.scheduleSave(), { passive: true });
  }

  // Jumps to where you paused (in reading view or on the page) and returns
  // that paragraph and the saved progress, or null.
  async restore(): Promise<{ el: HTMLElement; pct: number } | null> {
    const pos = await loadPosition(this.key);
    if (!worthResuming(pos)) return null;
    const byText = findBySnippet(this.blocks, pos.text);
    const el = byText ?? (pos.block >= 0 ? this.blocks[pos.block] : undefined);
    if (!el) return null;
    const sTop = this.scroller.getBoundingClientRect().top;
    const r = el.getBoundingClientRect();
    this.scroller.scrollTop += r.top - sTop + r.height * (byText || pos.block >= 0 ? pos.offset : 0) - 56;
    return { el, pct: pos.pct };
  }

  async forget(): Promise<void> {
    const all = await loadAll();
    delete all[this.key];
    await chrome.storage.local.set({ [KEY]: all });
  }

  saveNow(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
    void this.save();
  }

  private scheduleSave(): void {
    if (this.timer) return;
    this.timer = window.setTimeout(() => { this.timer = 0; void this.save(); }, 800);
  }

  private async save(): Promise<void> {
    const s = this.scroller;
    if (!s.isConnected || !this.blocks.length) return;
    const line = s.getBoundingClientRect().top + 56;
    let block = 0;
    for (let i = 0; i < this.blocks.length; i++) {
      if (this.blocks[i].getBoundingClientRect().bottom > line) { block = i; break; }
    }
    const r = this.blocks[block].getBoundingClientRect();
    const offset = r.height ? Math.max(0, Math.min(1, (line - r.top) / r.height)) : 0;
    const max = Math.max(1, s.scrollHeight - s.clientHeight);
    const pct = Math.round((s.scrollTop / max) * 100);

    await savePosition({ block, offset, pct, at: Date.now(), text: snippet(this.blocks[block]) }, this.key);
  }
}
