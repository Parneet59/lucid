import { articleKey } from './nav';
import { showNotice } from './undo';
import { tintRgb, type TintColor } from '../shared/settings';

// Highlights are saved per article as quotes with a little leading context,
// then found again in the reader's text on reopen. Stored locally only.

export interface SavedHighlight {
  id: string;
  quote: string;
  prefix: string; // up to 32 chars before the quote, to pick the right occurrence
  at: number;
  note?: string;
  color?: TintColor;
}

// The color new highlights get: the last one picked.
const COLOR_KEY = 'hlColor';
export async function loadHlColor(): Promise<TintColor> {
  return ((await chrome.storage.local.get(COLOR_KEY))[COLOR_KEY] as TintColor | undefined) ?? 'yellow';
}
export async function saveHlColor(c: TintColor): Promise<void> {
  await chrome.storage.local.set({ [COLOR_KEY]: c });
}

// The list everything else works through (reading view and the page panel).
export interface HighlightStore {
  all(): SavedHighlight[];
  count(): number;
  noteFor(id: string): string;
  setNote(id: string, note: string): Promise<void>;
  setColor(id: string, color: TintColor): Promise<void>;
  // Gives back a way to undo it (null if there was nothing to remove).
  remove(id: string): Promise<(() => Promise<void>) | null>;
  onChange: (() => void) | null;
}

// What the selection toolbar needs from a store: reading view wraps <mark>s,
// the original page paints ranges without touching the page's HTML.
export interface MarkStore extends HighlightStore {
  add(range: Range, color?: TintColor): Promise<string | null>;
  idCovering(range: Range): string | null;
  colorOf(id: string): TintColor;
  rangeOf(id: string): Range | null;
  // The highlight under a click (no text selected).
  idAt(target: Element | undefined, x: number, y: number): string | null;
}

export async function loadHighlightsFor(key: string): Promise<SavedHighlight[]> {
  return (await loadAll())[key] ?? [];
}
export async function saveHighlightsFor(key: string, list: SavedHighlight[]): Promise<void> {
  await saveFor(key, list);
}

const KEY = 'highlights';
const PREFIX_LEN = 32;

async function loadAll(): Promise<Record<string, SavedHighlight[]>> {
  return ((await chrome.storage.local.get(KEY))[KEY] as Record<string, SavedHighlight[]>) ?? {};
}

async function saveFor(key: string, list: SavedHighlight[]): Promise<void> {
  const all = await loadAll();
  if (list.length) all[key] = list; else delete all[key];
  try {
    await chrome.storage.local.set({ [KEY]: all });
  } catch (err) {
    showNotice(/quota/i.test(String((err as Error)?.message)) ? "Couldn't save: Lucid's storage is full. Delete some old highlights to make room." : "Couldn't save your highlights. Try again.");
  }
}

// Finds a quote in text, ignoring differences in whitespace (the page and
// reading view lay out the same words with different spaces and line breaks).
// With a prefix, prefers the occurrence after it.
export function findLoose(root: Node, quote: string, prefix = '', skip = 'script, style, noscript, [id^="lucid-"]'): Range | null {
  const want = quote.replace(/\s+/g, ' ').trim();
  if (!want) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let text = '';
  const map: { node: Text; off: number }[] = [];
  let lastSpace = true;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const v = node.nodeValue ?? '';
    for (let i = 0; i < v.length; i++) {
      const space = /\s/.test(v[i]);
      if (space && lastSpace) continue;
      text += space ? ' ' : v[i];
      map.push({ node, off: i });
      lastSpace = space;
    }
  }
  const pre = prefix.replace(/\s+/g, ' ').trim();
  let at = -1;
  if (pre) {
    const i = text.indexOf(pre + ' ' + want), j = i < 0 ? text.indexOf(pre + want) : -1;
    if (i >= 0) at = i + pre.length + 1; else if (j >= 0) at = j + pre.length;
  }
  if (at < 0) at = text.indexOf(want);
  if (at < 0) return null;
  const a = map[at], b = map[at + want.length - 1];
  const r = document.createRange();
  r.setStart(a.node, a.off);
  r.setEnd(b.node, b.off + 1);
  return r;
}

export function textNodes(root: Node): Text[] {
  const out: Text[] = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) out.push(w.currentNode as Text);
  return out;
}

// Wraps every text segment inside the range in <mark class="lucid-hl">.
function wrapRange(range: Range, id: string, note?: string, color?: TintColor): void {
  const common = range.commonAncestorContainer;
  // A TreeWalker never returns its own root, so handle a single text node directly.
  const nodes = common.nodeType === Node.TEXT_NODE ? [common as Text] : textNodes(common).filter((n) => range.intersectsNode(n));
  for (const node of nodes) {
    let start = node === range.startContainer ? range.startOffset : 0;
    let end = node === range.endContainer ? range.endOffset : node.length;
    if (start >= end) continue;
    let target = node;
    if (start > 0) { target = target.splitText(start); end -= start; start = 0; }
    if (end < target.length) target.splitText(end);
    if (!target.nodeValue?.trim()) continue;
    const mark = document.createElement('mark');
    mark.className = 'lucid-hl';
    mark.dataset.hl = id;
    mark.dataset.color = color ?? 'yellow';
    mark.style.setProperty('--hl', tintRgb(color));
    if (note) { mark.title = note; mark.classList.add('lucid-hl-note'); }
    target.replaceWith(mark);
    mark.append(target);
  }
}

// Finds `quote` (after `prefix` if possible) in the body's text and returns a Range.
export function findQuote(body: HTMLElement, quote: string, prefix: string): Range | null {
  const nodes = textNodes(body);
  const full = nodes.map((n) => n.nodeValue ?? '').join('');
  let idx = prefix ? full.indexOf(prefix + quote) : -1;
  if (idx >= 0) idx += prefix.length;
  else idx = full.indexOf(quote);
  if (idx < 0) return null;
  const range = document.createRange();
  let pos = 0;
  let startSet = false;
  for (const n of nodes) {
    const len = n.length;
    if (!startSet && idx < pos + len) { range.setStart(n, idx - pos); startSet = true; }
    if (startSet && idx + quote.length <= pos + len) { range.setEnd(n, idx + quote.length - pos); return range; }
    pos += len;
  }
  return null;
}

export function prefixOf(body: Node, range: Range): string {
  const pre = document.createRange();
  pre.setStart(body, 0);
  pre.setEnd(range.startContainer, range.startOffset);
  return pre.toString().slice(-PREFIX_LEN);
}

export class Highlights implements MarkStore {
  private key = articleKey();
  private list: SavedHighlight[] = [];
  onChange: (() => void) | null = null;

  constructor(private body: HTMLElement) {}

  async restore(): Promise<number> {
    this.list = (await loadAll())[this.key] ?? [];
    let found = 0;
    for (const h of this.list) {
      // Made on the page, the quote's spacing can differ: fall back to a loose match.
      const r = findQuote(this.body, h.quote, h.prefix) ?? findLoose(this.body, h.quote, h.prefix);
      if (r) { wrapRange(r, h.id, h.note, h.color); found++; }
    }
    this.onChange?.();
    return found;
  }

  async add(range: Range, color?: TintColor): Promise<string | null> {
    const quote = range.toString();
    if (!quote.trim()) return null;
    const h: SavedHighlight = { id: 'h' + Date.now().toString(36), quote, prefix: prefixOf(this.body, range), at: Date.now(), color: color ?? await loadHlColor() };
    wrapRange(range, h.id, undefined, h.color);
    this.list.push(h);
    await saveFor(this.key, this.list);
    this.onChange?.();
    return h.id;
  }

  noteFor(id: string): string { return this.list.find((h) => h.id === id)?.note ?? ''; }

  async setNote(id: string, note: string): Promise<void> {
    const h = this.list.find((x) => x.id === id);
    if (!h) return;
    const clean = note.trim();
    if (clean) h.note = clean; else delete h.note;
    for (const mark of this.marks(id)) {
      mark.title = clean;
      mark.classList.toggle('lucid-hl-note', !!clean);
    }
    await saveFor(this.key, this.list);
    this.onChange?.();
  }

  colorOf(id: string): TintColor { return this.list.find((h) => h.id === id)?.color ?? 'yellow'; }

  async setColor(id: string, color: TintColor): Promise<void> {
    const h = this.list.find((x) => x.id === id);
    if (!h) return;
    h.color = color;
    for (const mark of this.marks(id)) { mark.dataset.color = color; mark.style.setProperty('--hl', tintRgb(color)); }
    await saveHlColor(color);
    await saveFor(this.key, this.list);
    this.onChange?.();
  }

  // The highlight a selection sits inside (all its visible text is in that one highlight).
  idCovering(range: Range): string | null {
    const common = range.commonAncestorContainer;
    const nodes = common.nodeType === Node.TEXT_NODE ? [common as Text] : textNodes(common).filter((n) => range.intersectsNode(n));
    let id: string | null = null;
    for (const n of nodes) {
      const start = n === range.startContainer ? range.startOffset : 0;
      const end = n === range.endContainer ? range.endOffset : n.length;
      if (!(n.nodeValue ?? '').slice(start, end).trim()) continue;
      const mark = n.parentElement?.closest<HTMLElement>('mark.lucid-hl');
      if (!mark) return null;
      if (id && mark.dataset.hl !== id) return null;
      id = mark.dataset.hl!;
    }
    return id;
  }

  rangeOf(id: string): Range | null {
    const m = this.marks(id);
    if (!m.length) return null;
    const r = document.createRange();
    r.setStartBefore(m[0]);
    r.setEndAfter(m[m.length - 1]);
    return r;
  }

  idAt(target: Element | undefined): string | null {
    return target?.closest?.<HTMLElement>('mark.lucid-hl')?.dataset.hl ?? null;
  }

  marks(id: string): HTMLElement[] {
    return [...this.body.querySelectorAll<HTMLElement>(`mark.lucid-hl[data-hl="${CSS.escape(id)}"]`)];
  }

  async remove(id: string): Promise<(() => Promise<void>) | null> {
    const gone = this.list.find((h) => h.id === id);
    for (const mark of this.marks(id)) {
      const parent = mark.parentNode;
      mark.replaceWith(...mark.childNodes);
      parent?.normalize();
    }
    this.list = this.list.filter((h) => h.id !== id);
    await saveFor(this.key, this.list);
    this.onChange?.();
    if (!gone) return null;
    return async () => {
      if (this.list.some((h) => h.id === id)) return;
      const r = findQuote(this.body, gone.quote, gone.prefix) ?? findLoose(this.body, gone.quote, gone.prefix);
      if (r) wrapRange(r, gone.id, gone.note, gone.color);
      this.list.push(gone);
      await saveFor(this.key, this.list);
      this.onChange?.();
    };
  }

  count(): number { return this.list.length; }

  // In reading order (where they appear in the article), not creation order.
  all(): SavedHighlight[] {
    const order = new Map<string, number>();
    this.body.querySelectorAll<HTMLElement>('mark.lucid-hl').forEach((m, i) => { if (!order.has(m.dataset.hl!)) order.set(m.dataset.hl!, i); });
    return [...this.list].sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
  }
}
