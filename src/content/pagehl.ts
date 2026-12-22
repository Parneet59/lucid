// Highlights on the original page (outside reading view). They're the same
// saved highlights as reading view's (per article), found again in the page's
// text and painted with the CSS Custom Highlight API, so the page's own HTML
// is never changed.
import { articleKey } from './nav';
import { findLoose, loadHighlightsFor, loadHlColor, prefixOf, saveHighlightsFor, saveHlColor, type MarkStore, type SavedHighlight } from './highlights';
import { TINTS, type TintColor } from '../shared/settings';

// The part of the page that holds the article (for finding and saving quotes).
export function articleRoot(): HTMLElement {
  return document.querySelector<HTMLElement>('article') ?? document.querySelector<HTMLElement>('main, [role="main"]') ?? document.body;
}

type HighlightRegistry = { set(name: string, h: unknown): void; delete(name: string): void };
const registry = (): HighlightRegistry | null => (globalThis as unknown as { CSS?: { highlights?: HighlightRegistry } }).CSS?.highlights ?? null;
const HighlightCtor = () => (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;

let sheet: CSSStyleSheet | null = null;

export class PageHighlights implements MarkStore {
  private key = articleKey();
  private list: SavedHighlight[] = [];
  private listeners = new Set<() => void>();
  ranges = new Map<string, Range>();

  // One listener slot for HighlightStore users, plus subscribe() for more.
  set onChange(fn: (() => void) | null) { this.single = fn; }
  get onChange(): (() => void) | null { return this.single; }
  private single: (() => void) | null = null;

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    this.paint();
    this.single?.();
    for (const fn of this.listeners) fn();
  }

  async load(): Promise<void> {
    this.key = articleKey();
    this.list = await loadHighlightsFor(this.key);
    const root = articleRoot();
    this.ranges.clear();
    for (const hl of this.list) {
      // Outside the article part (a sidebar, a caption): look in the whole page.
      const r = findLoose(root, hl.quote, hl.prefix) ?? (root !== document.body ? findLoose(document.body, hl.quote, hl.prefix) : null);
      if (r) this.ranges.set(hl.id, r);
    }
    this.changed();
  }

  // Is this what's saved for this article already (our own save echoing back)?
  matches(all: Record<string, SavedHighlight[]> | undefined): boolean {
    return JSON.stringify(all?.[articleKey()] ?? []) === JSON.stringify(this.list);
  }

  all(): SavedHighlight[] {
    const pos = (id: string) => this.ranges.get(id)?.getBoundingClientRect().top ?? 1e9;
    return [...this.list].sort((a, b) => pos(a.id) - pos(b.id));
  }
  count(): number { return this.list.length; }
  noteFor(id: string): string { return this.list.find((x) => x.id === id)?.note ?? ''; }
  colorOf(id: string): TintColor { return this.list.find((x) => x.id === id)?.color ?? 'yellow'; }
  rangeOf(id: string): Range | null { return this.ranges.get(id) ?? null; }

  private async save(): Promise<void> {
    await saveHighlightsFor(this.key, this.list);
    this.changed();
  }

  async add(range: Range, color?: TintColor): Promise<string | null> {
    const quote = range.toString().replace(/\s+/g, ' ').trim();
    if (!quote) return null;
    const root = articleRoot();
    const prefix = root.contains(range.startContainer) ? prefixOf(root, range).replace(/\s+/g, ' ') : '';
    const x: SavedHighlight = { id: 'h' + Date.now().toString(36), quote, prefix, at: Date.now(), color: color ?? await loadHlColor() };
    // Fresh copy from saved state, so a reading-view change made meanwhile isn't lost.
    this.list = await loadHighlightsFor(this.key);
    this.list.push(x);
    this.ranges.set(x.id, range.cloneRange());
    await this.save();
    return x.id;
  }

  async setNote(id: string, note: string): Promise<void> {
    const x = this.list.find((y) => y.id === id);
    if (!x) return;
    if (note.trim()) x.note = note.trim(); else delete x.note;
    await this.save();
  }

  async setColor(id: string, color: TintColor): Promise<void> {
    const x = this.list.find((y) => y.id === id);
    if (!x) return;
    x.color = color;
    await saveHlColor(color);
    await this.save();
  }

  async remove(id: string): Promise<(() => Promise<void>) | null> {
    const gone = this.list.find((y) => y.id === id);
    const key = this.key; // undo goes back to this article, even if the page has moved on
    this.list = this.list.filter((y) => y.id !== id);
    this.ranges.delete(id);
    await this.save();
    if (!gone) return null;
    return async () => {
      const list = await loadHighlightsFor(key);
      if (!list.some((y) => y.id === id)) await saveHighlightsFor(key, [...list, gone]);
      await this.load();
    };
  }

  // The highlight a selection sits inside.
  idCovering(range: Range): string | null {
    for (const [id, r] of this.ranges) {
      try {
        if (r.compareBoundaryPoints(Range.START_TO_START, range) <= 0 && r.compareBoundaryPoints(Range.END_TO_END, range) >= 0) return id;
      } catch { /* different documents */ }
    }
    return null;
  }

  // A click lands on painted text: there's no element for it, so test the point.
  idAt(_target: Element | undefined, x: number, y: number): string | null {
    for (const [id, r] of this.ranges) {
      for (const rect of r.getClientRects()) {
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return id;
      }
    }
    return null;
  }

  paint(): void {
    const reg = registry();
    const Ctor = HighlightCtor();
    if (!reg || !Ctor) return;
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheet.replaceSync([
        ...TINTS.map((t) => `::highlight(lucid-${t.id}) { background-color: rgba(${t.rgb}, .5); }`),
        // The word being read aloud (above the highlight colors).
        // The text a Lucid card is about, while the card is open.
        '::highlight(lucid-active) { background-color: rgba(79,70,229,.18); }',
        '::highlight(lucid-sentence) { background-color: rgba(79,70,229,.16); }',
        '::highlight(lucid-word) { background-color: rgba(79,70,229,.28); color: inherit; }',
        // The paragraph being read aloud on the page.
      ].join('\n'));
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }
    for (const t of TINTS) {
      const ranges = this.list.filter((x) => (x.color ?? 'yellow') === t.id).map((x) => this.ranges.get(x.id)).filter((r): r is Range => !!r);
      if (ranges.length) reg.set(`lucid-${t.id}`, new Ctor(...ranges)); else reg.delete(`lucid-${t.id}`);
    }
  }
}

let store: PageHighlights | null = null;
let loading: Promise<void> | null = null;

// The page's highlight store, loaded (and painted) once per page.
export async function pageHighlights(): Promise<PageHighlights> {
  if (!store) {
    store = new PageHighlights();
    loading = store.load();
    // Saved elsewhere (reading view, another tab): follow along.
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.highlights && store && !store.matches(changes.highlights.newValue as Record<string, SavedHighlight[]> | undefined)) void reloadPageHighlights();
    });
  }
  await loading;
  return store;
}

// Reading view closed (its highlights may have changed), or the URL changed.
export async function reloadPageHighlights(): Promise<void> {
  if (!store) return;
  loading = store.load();
  await loading;
}
