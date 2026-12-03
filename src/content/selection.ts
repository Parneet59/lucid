import type { AiAction, ExplainEvent, ExplainRequest } from '../shared/explain';
import { scrollBehavior } from './motion';
import { h } from './dom';
import { Highlights, type MarkStore } from './highlights';
import { createSpeaker, SpeakError, type Speaker } from './speaker';
import { loadVoiceSettings, RATES, saveVoiceSettings } from '../shared/voices';
import { ICONS } from './icons';
import { TINTS } from '../shared/settings';
import { onPopupOpened, popupOpened, uiChanged } from './events';

const MAX_SELECTION = 6000;
const MAX_CONTEXT = 3000;
// A stretch to read aloud: its text, its block, and where in the DOM it starts
// (the selection point for the first one; the block's start otherwise).
type QueueItem = { text: string; block: HTMLElement | null; from?: Range };

const BLOCK = 'p, li, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, td, th, figcaption, pre';

const AI_LABEL: Record<AiAction, string> = {
  explain: 'Explain', simplify: 'Simplify', ask: 'Ask', translate: 'Translate', summarize: 'Summarize', keypoints: 'Summary',
};

// Where the toolbar lives: reading view (a shadow root with its own
// scroller), or the original page (selections in the document, UI in a
// shadow host of its own).
export interface ToolsSetup<S extends MarkStore = MarkStore> {
  selRoot: ShadowRoot | Document;   // where the selection is
  ui: HTMLElement;                  // where the toolbar, cards and toasts go
  events: HTMLElement | Document;   // mouseup / keyup come from here
  body: HTMLElement;                // the article text
  title: string;
  highlights: S;
  isOwnUi: (target: Element) => boolean; // clicks in Lucid's own UI aren't selections
  scrollTop: () => number;
  scrollTarget: HTMLElement | Window;
  active?: () => boolean;           // false: ignore selections (e.g. reading view is over the page)
  readRoot?: () => HTMLElement;     // Listen reads the blocks in here (default: body)
}

// The toolbar that appears over selected text, in reading view and on the page.
// Main: Explain, Simplify, Ask, Translate (AI, your key), Highlight (local), Read aloud (browser voice).
// More: Summarize, Copy as quote.
export class SelectionTools<S extends MarkStore = MarkStore> {
  private bar: HTMLElement;
  private card: HTMLElement | null = null;
  private port: chrome.runtime.Port | null = null;
  private pending: { text: string; range: Range } | null = null;
  private speaking: HTMLElement | null = null;
  private reading: HTMLElement | null = null; // block being read aloud
  private speaker: Speaker | null = null;
  private toastTimer = 0;
  readonly highlights: S;
  private root: ShadowRoot | Document;
  private ui: HTMLElement;
  private body: HTMLElement;
  private title: string;
  private cleanup: (() => void)[] = [];

  // Reading view: (shadow root, scroller, article body, title).
  static forReader(root: ShadowRoot, scroller: HTMLElement, body: HTMLElement, title: string): SelectionTools<Highlights> {
    const article = body.parentElement ?? body;
    return new SelectionTools({
      selRoot: root, ui: scroller, events: scroller, body, title, highlights: new Highlights(body),
      isOwnUi: (t) => t !== scroller && !(t as HTMLElement).classList?.contains('lucid-main') && !article.contains(t),
      scrollTop: () => scroller.scrollTop, scrollTarget: scroller,
    });
  }

  constructor(private setup: ToolsSetup<S>) {
    this.root = setup.selRoot;
    this.ui = setup.ui;
    this.body = setup.body;
    this.title = setup.title;
    this.highlights = setup.highlights;
    this.bar = h('div', { class: 'lucid-selbar', role: 'toolbar', 'aria-label': 'Selection tools', hidden: true });
    // Keep the selection when pressing toolbar buttons.
    this.bar.addEventListener('mousedown', (e) => e.preventDefault());
    this.ui.append(this.bar);

    // Listen on the whole reader (or page), not just the article text: a drag or a
    // triple-click often ends in the margin or just past the paragraph.
    // composedPath() is empty once dispatch ends, so read the target now.
    const on = <K extends string>(t: EventTarget, type: K, fn: (e: Event) => void, opts?: AddEventListenerOptions | boolean) => {
      t.addEventListener(type, fn, opts);
      this.cleanup.push(() => t.removeEventListener(type, fn, opts));
    };
    const check = (e: Event) => {
      const target = e.composedPath()[0] as Element | undefined;
      // Clicks and typing in the toolbar, cards and panels aren't selections.
      if (target && setup.isOwnUi(target)) return;
      const pt = e instanceof MouseEvent ? { x: e.clientX, y: e.clientY } : undefined;
      window.setTimeout(() => this.onSelection(e.type === 'mouseup' ? target : undefined, pt), 0);
    };
    on(setup.events, 'mouseup', check);
    on(setup.events, 'keyup', check);
    // Catch-all for selections made without a mouseup or keyup we see
    // (keyboard focus outside the reader, Select All, context menu).
    let mouseDown = false;
    let settle = 0;
    on(setup.events, 'mousedown', () => { mouseDown = true; });
    on(window, 'mouseup', () => { mouseDown = false; }, true);
    on(document, 'selectionchange', () => {
      window.clearTimeout(settle);
      settle = window.setTimeout(() => {
        if (mouseDown || !this.body.isConnected) return;
        const active = this.root.activeElement;
        if (active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || (active as HTMLElement).isContentEditable)) return;
        const live = this.currentRange();
        // Only react when the selection differs from what the toolbar shows.
        const same = live && this.pending && live.toString() === this.pending.range.toString();
        if (!same && (live || this.pending)) this.onSelection();
      }, 250);
    });
    on(setup.scrollTarget, 'scroll', () => this.placeBar(), { passive: true });
    // Another popup opened (a dock menu, the text panel): this card closes.
    this.cleanup.push(onPopupOpened((who) => { if (who !== 'card' && this.card) this.closeCard(); }));
  }

  hasCard(): boolean { return this.card !== null; }
  isSpeaking(): boolean { return this.speaking !== null; }
  hasSelection(): boolean { return this.pending !== null; }
  barShown(): boolean { return !this.bar.hidden; }

  // Esc: put the selection toolbar away (and drop the selection) if it's up.
  dismissBar(): boolean {
    if (this.bar.hidden) return false;
    this.clearSelection();
    this.pending = null;
    this.hideBar();
    return true;
  }

  // Keyboard shortcuts while text is selected.
  handleKey(key: string): boolean {
    if (!this.pending) return false;
    const map: Record<string, () => void> = {
      e: () => this.ask('explain'), s: () => this.ask('simplify'), a: () => this.openAsk(),
      t: () => this.ask('translate'), h: () => void this.highlight(), r: () => this.readAloud(),
    };
    if (this.bar.dataset.mode === 'mark' && this.bar.dataset.hl) {
      const id = this.bar.dataset.hl;
      map.h = () => {}; // already highlighted
      map.n = () => this.editNote(id);
    }
    const fn = map[key];
    if (!fn) return false;
    fn();
    return true;
  }

  // Opens a card for the current selection; returns its answer area.
  private openCard(action: string, label: string): { card: HTMLElement; answer: HTMLElement; text: string; range: Range } | null {
    if (!this.pending) return null;
    const { text, range } = this.pending;
    this.closeCard();
    this.hideBar();
    const answer = h('div', { class: 'lucid-explain-text' });
    const card = h('div', { class: 'lucid-explain-card', role: 'dialog', 'aria-label': label },
      h('div', { class: 'lucid-explain-head' },
        h('strong', {}, label),
        h('button', { type: 'button', class: 'lucid-x', 'aria-label': 'Close', onclick: () => this.closeCard() }, '×'),
      ),
      h('blockquote', { class: 'lucid-explain-quote' }, text.length > 180 ? text.slice(0, 180) + '…' : text),
      answer,
    );
    card.dataset.action = action;
    this.card = card;
    popupOpened('card');
    this.ui.append(card);
    this.positionNear(card, range.getBoundingClientRect(), 8);
    return { card, answer, text, range };
  }

  ask(action: AiAction, question?: string): void {
    const c = this.openCard(action, AI_LABEL[action]);
    if (!c) return;
    if (question) c.answer.before(h('p', { class: 'lucid-ask-q' }, question));
    this.stream({ action, question, selection: clip(c.text), context: contextFor(c.range, this.body), title: this.title, url: location.href }, c.answer);
  }

  // Ask: a question box in the card, answered about the selection.
  openAsk(): void {
    const c = this.openCard('ask', 'Ask');
    if (!c) return;
    const input = h('input', { type: 'text', class: 'lucid-ask-input', placeholder: 'Ask about this text…', 'aria-label': 'Your question' }) as HTMLInputElement;
    const form = h('form', { class: 'lucid-ask-form' }, input, h('button', { type: 'submit' }, 'Ask'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      form.replaceWith(h('p', { class: 'lucid-ask-q' }, q));
      this.stream({ action: 'ask', question: q, selection: clip(c.text), context: contextFor(c.range, this.body), title: this.title, url: location.href }, c.answer);
    });
    c.answer.before(form);
    input.focus();
  }

  private stream(req: ExplainRequest, answer: HTMLElement): void {
    answer.replaceChildren(h('span', { class: 'lucid-muted' }, 'Thinking…'));
    const port = chrome.runtime.connect({ name: 'lucid-explain' });
    this.port = port;
    let started = false;
    port.onMessage.addListener((e: ExplainEvent) => {
      if (this.port !== port) return;
      if (e.type === 'text') {
        if (!started) { answer.textContent = ''; started = true; }
        answer.append(e.text);
      } else if (e.type === 'done') {
        port.disconnect();
        this.port = null;
      } else if (e.type === 'error') {
        answer.replaceChildren(h('span', { class: 'lucid-error' }, e.error));
        if (e.needsKey) {
          answer.append(' ', h('button', {
            type: 'button', onclick: () => chrome.runtime.sendMessage({ type: 'lucid:openOptions' }),
          }, 'Open options'));
        }
        port.disconnect();
        this.port = null;
      }
    });
    port.postMessage(req);
  }

  async highlight(): Promise<void> {
    if (!this.pending) return;
    const range = this.pending.range;
    const existing = this.highlights.idCovering(range);
    if (existing) { this.showMarkBar(existing, true); return; }
    this.clearSelection();
    const id = await this.highlights.add(range);
    // Offer the note right away; ignoring the bar keeps a plain highlight.
    if (id) this.showMarkBar(id);
  }

  editNote(id: string): void {
    const mark = this.highlights.rangeOf(id);
    if (!mark) return;
    this.closeCard();
    this.hideBar();
    const area = h('textarea', { class: 'lucid-note-input', rows: 3, placeholder: 'Add a note…', 'aria-label': 'Note' }) as HTMLTextAreaElement;
    area.value = this.highlights.noteFor(id);
    const save = async () => { await this.highlights.setNote(id, area.value); this.closeCard(); };
    const card = h('div', { class: 'lucid-explain-card lucid-note-card', role: 'dialog', 'aria-label': 'Note' },
      h('div', { class: 'lucid-explain-head' },
        h('strong', {}, 'Note'),
        h('button', { type: 'button', class: 'lucid-x', 'aria-label': 'Close', onclick: () => this.closeCard() }, '×'),
      ),
      area,
      h('div', { class: 'lucid-note-actions' }, h('button', { type: 'button', class: 'lucid-note-save', onclick: () => void save() }, 'Save note')),
    );
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); }
    });
    card.dataset.action = 'note';
    this.card = card;
    popupOpened('card');
    this.ui.append(card);
    this.positionNear(card, mark.getBoundingClientRect(), 8);
    area.focus();
  }

  async copyQuote(): Promise<void> {
    if (!this.pending) return;
    const text = this.pending.text;
    this.clearSelection();
    const quote = `“${text}”\n— ${this.title}, ${location.href}`;
    let ok = true;
    try { await navigator.clipboard.writeText(quote); } catch {
      // Fallback for pages where the async clipboard is blocked.
      const ta = document.createElement('textarea');
      ta.value = quote;
      this.root.append(ta);
      ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    }
    this.toast(ok ? 'Copied as quote' : 'Couldn\'t copy');
  }

  // Reads from the selection onward: the rest of its block, then each block after it,
  // with the chosen voice (or the best one this browser has).
  readAloud(from: Range | undefined = this.pending?.range): void {
    if (!from) return;
    const queue = this.readingQueue(from);
    if (queue.length) this.startPlayer(queue);
  }

  // Listen to the whole article: from the paragraph at the top of the screen
  // (or the start, if you haven't scrolled into it yet).
  listen(): void {
    const blocks = this.allBlocks(this.setup.readRoot?.());
    const top = 80;
    let i = blocks.findIndex((b) => b.getBoundingClientRect().bottom > top);
    if (i < 0 || this.setup.scrollTop() < 120) i = 0;
    const queue = blocks.slice(i).map((b) => ({ text: (b.textContent ?? '').replace(/\s+/g, ' ').trim(), block: b as HTMLElement | null })).filter((q) => q.text);
    if (queue.length) this.startPlayer(queue);
  }

  // 'playing' | 'paused' | null, for the dock and the Listen button.
  playerState(): 'playing' | 'paused' | null {
    if (!this.speaking) return null;
    return this.playing ? 'playing' : 'paused';
  }

  setRate(rate: number): void {
    this.speaker?.setRate(rate);
    if (this.playerUi) this.playerUi.speed.value = String(rate);
  }

  togglePause(): void {
    if (!this.speaking) return;
    if (this.playing) this.pausePlayer(); else this.runPlayer();
  }

  private queue: QueueItem[] = [];
  private index = 0;
  private playing = false;
  private runToken = 0;
  private playerUi: { label: HTMLElement; count: HTMLElement; toggle: HTMLButtonElement; speed: HTMLSelectElement } | null = null;

  private startPlayer(queue: QueueItem[]): void {
    this.stopReading();
    this.clearSelection();
    this.queue = queue;
    this.index = 0;
    const icon = (svg: string, label: string, act: string, fn: () => void) => {
      const b = h('button', { type: 'button', class: 'lucid-pbtn', 'data-act': act, 'aria-label': label, title: label, onclick: fn }) as HTMLButtonElement;
      b.innerHTML = svg;
      return b;
    };
    const label = h('span', { class: 'lucid-plabel' }, 'Reading aloud…');
    const count = h('span', { class: 'lucid-pcount' });
    const speed = h('select', { class: 'lucid-speed', 'aria-label': 'Speed', title: 'Speed' }) as HTMLSelectElement;
    for (const r of RATES) speed.append(h('option', { value: String(r) }, `${r}×`));
    speed.addEventListener('change', () => {
      const rate = Number(speed.value);
      this.speaker?.setRate(rate);
      void saveVoiceSettings({ rate });
    });
    const toggle = icon(ICONS.pause, 'Pause', 'toggle', () => this.togglePause());
    const toast = h('div', { class: 'lucid-toast lucid-speaking lucid-player', role: 'region', 'aria-label': 'Read aloud' },
      icon(ICONS.prev, 'Previous paragraph', 'prev', () => this.skip(-1)),
      toggle,
      icon(ICONS.next, 'Next paragraph', 'next', () => this.skip(1)),
      h('span', { class: 'lucid-ptext' }, label, count),
      speed,
      h('button', { type: 'button', class: 'lucid-pvoice', title: 'Choose a voice', onclick: () => chrome.runtime.sendMessage({ type: 'lucid:openOptions' }) }, 'Voice'),
      h('button', { type: 'button', class: 'lucid-pstop', 'data-act': 'stop', 'aria-label': 'Stop', title: 'Stop', onclick: () => this.stopReading() }, 'Stop'),
    );
    toast.dataset.queue = String(queue.length);
    this.speaking = toast;
    this.playerUi = { label, count, toggle, speed };
    this.ui.append(toast);
    void loadVoiceSettings().then((v) => { speed.value = String(RATES.includes(v.rate) ? v.rate : 1); });
    this.runPlayer();
  }

  private updatePlayer(): void {
    const ui = this.playerUi;
    if (!ui || !this.speaking) return;
    ui.count.textContent = ` · ${this.index + 1} of ${this.queue.length}`;
    ui.toggle.innerHTML = this.playing ? ICONS.pause : ICONS.play;
    ui.toggle.setAttribute('aria-label', this.playing ? 'Pause' : 'Resume');
    ui.toggle.title = this.playing ? 'Pause' : 'Resume';
    this.speaking.dataset.state = this.playing ? 'playing' : 'paused';
    uiChanged();
  }

  private pausePlayer(): void {
    this.runToken++;
    this.playing = false;
    this.speaker?.stop();
    this.speaker = null;
    if (this.playerUi) this.playerUi.label.textContent = 'Paused';
    this.updatePlayer();
  }

  // Moves a paragraph back or forward; keeps playing if it was.
  private skip(d: number): void {
    if (!this.speaking) return;
    this.index = Math.max(0, Math.min(this.queue.length - 1, this.index + d));
    if (this.playing) {
      this.runToken++;
      this.speaker?.stop();
      this.speaker = null;
      this.runPlayer();
    } else {
      this.markReading(this.queue[this.index].block);
      this.updatePlayer();
    }
  }

  // Plays from the current paragraph. Pausing restarts that paragraph on resume.
  private runPlayer(): void {
    const toast = this.speaking;
    if (!toast || !this.playerUi) return;
    const token = ++this.runToken;
    const { label } = this.playerUi;
    this.playing = true;
    this.markReading(this.queue[this.index]?.block ?? null);
    this.updatePlayer();
    const lang = document.documentElement.lang || navigator.language;
    void (async () => {
      let speaker: Speaker;
      try { speaker = await createSpeaker(lang); } catch (err) { label.textContent = (err as Error).message; return; }
      if (this.runToken !== token || this.speaking !== toast) { speaker.stop(); return; }
      this.speaker = speaker;
      label.textContent = `Reading aloud · ${speaker.label}`;
      toast.dataset.voice = speaker.label;
      for (let i = this.index; i < this.queue.length; i++) {
        if (this.runToken !== token) return;
        this.index = i;
        this.markReading(this.queue[i].block);
        this.updatePlayer();
        try {
          await speaker.speak(this.queue[i].text, this.queue[i + 1]?.text, this.wordFollower(this.queue[i], token));
        } catch (err) {
          if (this.runToken !== token) return;
          // Say why instead of silently vanishing (no voices, bad key, ...).
          label.textContent = (err as Error).message;
          if (err instanceof SpeakError && err.needsKey) {
            label.append(' ', h('button', { type: 'button', onclick: () => chrome.runtime.sendMessage({ type: 'lucid:openOptions' }) }, 'Open options'));
          }
          speaker.stop();
          window.setTimeout(() => { if (this.speaking === toast) this.stopReading(); }, 6000);
          return;
        }
      }
      if (this.runToken === token && this.speaking === toast) this.stopReading();
    })();
  }

  private allBlocks(within: HTMLElement = this.body): HTMLElement[] {
    // On the original page, skip what isn't shown (menus, hidden text) and Lucid's own UI.
    return [...within.querySelectorAll<HTMLElement>(BLOCK)].filter((el) => !el.parentElement?.closest(BLOCK)
      && (this.root instanceof ShadowRoot ? true : el.getClientRects().length > 0 && !el.closest('nav, header, footer, aside, [aria-hidden="true"], [id^="lucid-"]')));
  }

  private readingQueue(from: Range): QueueItem[] {
    const startEl = from.startContainer instanceof Element ? from.startContainer : from.startContainer.parentElement;
    const block = startEl?.closest<HTMLElement>(BLOCK) ?? null;
    if (!block || !this.body.contains(block)) {
      const t = from.toString().trim();
      return t ? [{ text: t, block: null }] : [];
    }
    const rest = document.createRange();
    rest.setStart(from.startContainer, from.startOffset);
    rest.setEnd(block, block.childNodes.length);
    const out: QueueItem[] = [];
    const first = rest.toString().replace(/\s+/g, ' ').trim();
    if (first) out.push({ text: first, block, from: rest });
    const all = this.allBlocks();
    for (const el of all.slice(all.indexOf(block) + 1)) {
      const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (t) out.push({ text: t, block: el });
    }
    return out;
  }

  // Highlights each word as the voice says it (CSS Custom Highlight API, so
  // the text itself isn't touched). The spoken text is the block's text with
  // whitespace collapsed; map each of its characters back to a text node.
  private wordFollower(item: QueueItem, token: number): ((start: number, len: number) => void) | undefined {
    const root = item.block ?? (item.from?.commonAncestorContainer as Node | undefined);
    if (!root) return undefined;
    let map: { node: Text; off: number }[] | null = null;
    const build = () => {
      const out: { node: Text; off: number }[] = [];
      const range = item.from ?? (() => { const r = document.createRange(); r.selectNodeContents(root); return r; })();
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let space = true; // collapse leading whitespace too (the text was trimmed)
      for (let n = walker.currentNode.nodeType === Node.TEXT_NODE ? walker.currentNode as Text : walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        if (!range.intersectsNode(n)) continue;
        const from = n === range.startContainer ? range.startOffset : 0;
        const to = n === range.endContainer ? range.endOffset : n.data.length;
        for (let k = from; k < to; k++) {
          const ws = /\s/.test(n.data[k]);
          if (ws && space) continue;
          space = ws;
          out.push({ node: n, off: k });
        }
      }
      return out;
    };
    return (start, len) => {
      if (this.runToken !== token) return;
      map ??= build();
      const a = map[start], b = map[Math.min(start + len, map.length) - 1];
      if (!a || !b) return;
      const r = document.createRange();
      r.setStart(a.node, a.off);
      r.setEnd(b.node, b.off + 1);
      setWord(r);
      // A long paragraph: keep the word on screen.
      const rect = r.getBoundingClientRect();
      if (rect.height && (rect.bottom > window.innerHeight - 40 || rect.top < 60)) a.node.parentElement?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
    };
  }

  private markReading(block: HTMLElement | null): void {
    setWord(null);
    this.reading?.classList.remove('lucid-reading');
    this.reading = block;
    if (!block) return;
    block.classList.add('lucid-reading');
    const r = block.getBoundingClientRect();
    if (r.top < 60 || r.bottom > window.innerHeight - 60) block.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
  }

  stopReading(): void {
    setWord(null);
    this.runToken++;
    this.playing = false;
    this.speaker?.stop();
    this.speaker = null;
    const was = !!this.speaking;
    if (this.speaking) {
      speechSynthesis.cancel();
      this.speaking.remove();
      this.speaking = null;
    }
    this.playerUi = null;
    this.markReading(null);
    if (was) uiChanged();
  }

  private toast(msg: string): void {
    this.ui.querySelector('.lucid-toast-msg')?.remove();
    const t = h('div', { class: 'lucid-toast lucid-toast-msg', role: 'status' }, msg);
    this.ui.append(t);
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.remove(), 2000);
  }

  closeCard(): void {
    this.port?.disconnect();
    this.port = null;
    this.card?.remove();
    this.card = null;
  }

  destroy(): void {
    this.closeCard();
    this.stopReading();
    for (const fn of this.cleanup) fn();
    this.cleanup = [];
    this.bar.remove();
  }

  private selection(): Selection | null {
    // Chrome exposes getSelection() on shadow roots; selections inside them
    // aren't visible through document.getSelection().
    const s = (this.root as unknown as { getSelection?: () => Selection | null }).getSelection?.();
    return s ?? document.getSelection();
  }

  private clearSelection(): void {
    this.selection()?.removeAllRanges();
    this.pending = null;
    this.hideBar();
  }

  private hideBar(): void {
    this.bar.hidden = true;
  }

  // The selection, trimmed to the article text. A triple-click or a drag
  // past the last paragraph can end outside the article body; the part
  // inside still counts.
  private currentRange(): Range | null {
    const sel = this.selection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0).cloneRange();
    const common = range.commonAncestorContainer;
    const el = common instanceof Element ? common : common.parentElement;
    // Typing in a form field or editor isn't reading.
    if (el?.closest('input, textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]')) return null;
    if (this.body.contains(common)) return range;
    if (!range.intersectsNode(this.body)) return null;
    const whole = document.createRange();
    whole.selectNodeContents(this.body);
    if (range.compareBoundaryPoints(Range.START_TO_START, whole) < 0) range.setStart(whole.startContainer, whole.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, whole) > 0) range.setEnd(whole.endContainer, whole.endOffset);
    return range;
  }

  private onSelection(target?: Element, pt?: { x: number; y: number }): void {
    if (this.setup.active && !this.setup.active()) { this.pending = null; this.hideBar(); return; }
    const range = this.currentRange();
    const text = range?.toString().replace(/\s+/g, ' ').trim() ?? '';

    if (!text || !range) {
      this.pending = null;
      // A click on an existing highlight offers its actions.
      const id = target ? this.highlights.idAt(target, pt?.x ?? -1, pt?.y ?? -1) : null;
      if (id) this.showMarkBar(id);
      else this.hideBar();
      return;
    }
    this.pending = { text, range };
    // Selecting text that's already highlighted: offer that highlight's
    // actions (color, note, remove), not Highlight again.
    const hid = this.highlights.idCovering(range);
    if (hid && this.highlights.rangeOf(hid)) this.showMarkBar(hid, true);
    else this.showSelectionBar();
  }

  private button(label: string, key: string, title: string, fn: () => void, action?: string): HTMLButtonElement {
    return h('button', {
      type: 'button', title: key ? `${title} (${key})` : title,
      'data-action': action ?? label.toLowerCase().replace(/\s+/g, '-'), onclick: fn,
    }, label);
  }

  private showSelectionBar(): void {
    const menu = h('div', { class: 'lucid-more-menu', role: 'menu', hidden: true },
      this.button('Summarize', '', 'The main points as bullets', () => this.ask('summarize')),
      this.button('Copy as quote', '', 'Copy with the title and link', () => void this.copyQuote()),
    );
    const more = h('button', {
      type: 'button', class: 'lucid-more', 'data-action': 'more', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'More actions',
      onclick: () => {
        menu.hidden = !menu.hidden;
        more.setAttribute('aria-expanded', String(!menu.hidden));
      },
    }, 'More ▾');
    this.bar.dataset.mode = 'selection';
    delete this.bar.dataset.hl;
    this.bar.replaceChildren(
      this.button('Explain', 'e', 'Explain in context', () => this.ask('explain')),
      this.button('Simplify', 's', 'Rewrite in plain, easy words', () => this.ask('simplify')),
      this.button('Ask', 'a', 'Ask a question about this text', () => this.openAsk()),
      this.button('Translate', 't', 'Translate (language set in Options)', () => this.ask('translate')),
      this.button('Highlight', 'h', 'Highlight and save, with an optional note', () => void this.highlight()),
      this.button('Read aloud', 'r', 'Read aloud from here', () => this.readAloud()),
      h('span', { class: 'lucid-more-wrap' }, more, menu),
    );
    this.bar.hidden = false;
    this.placeBar();
  }

  // Actions for an existing highlight: color, note, read aloud, remove
  // (and Explain, when it was reached by selecting its text).
  private showMarkBar(id: string, selected = false): void {
    const whole = this.highlights.rangeOf(id);
    if (!whole) return;
    const hasNote = !!this.highlights.noteFor(id);
    const range = whole.cloneRange();
    range.collapse(true);
    const current = this.highlights.colorOf(id);
    const colors = h('span', { class: 'lucid-swatches', role: 'radiogroup', 'aria-label': 'Highlight color' }, ...TINTS.map((t) => {
      const b = h('button', {
        type: 'button', role: 'radio', class: `lucid-sw${t.id === current ? ' on' : ''}`, 'data-color': t.id, title: t.name, 'aria-label': t.name, 'aria-checked': String(t.id === current),
        onclick: () => { void this.highlights.setColor(id, t.id).then(() => this.showMarkBar(id, selected)); },
      });
      b.style.setProperty('--c', t.rgb);
      return b;
    }));
    this.bar.replaceChildren(
      colors,
      this.button(hasNote ? 'Edit note' : 'Add note', 'n', 'Attach a note to this highlight', () => this.editNote(id), 'note'),
      ...(selected && this.pending ? [this.button('Explain', 'e', 'Explain in context', () => this.ask('explain'))] : []),
      this.button('Read aloud', '', 'Read aloud from here', () => this.readAloud(range)),
      this.button('Remove highlight', '', 'Remove this highlight', () => { void this.highlights.remove(id); this.clearSelection(); this.pending = null; this.hideBar(); }, 'remove-highlight'),
    );
    this.bar.dataset.mode = 'mark';
    this.bar.dataset.hl = id;
    this.bar.hidden = false;
    this.placeBar(whole.getBoundingClientRect());
  }

  private placeBar(rect?: DOMRect): void {
    if (this.bar.hidden) return;
    const r = rect ?? (this.pending ? this.pending.range.getBoundingClientRect() : null);
    if (!r) return;
    const w = this.bar.offsetWidth || 320;
    // Above the selection; below it if there's no room; and always on screen,
    // even when the selection is taller than the window.
    let top = r.top - 44;
    if (top < 56) top = r.bottom + 8 < window.innerHeight - 48 && r.top >= 0 ? r.bottom + 8 : 56;
    top = Math.min(top, window.innerHeight - 52);
    this.bar.style.top = `${Math.max(8, top)}px`;
    this.bar.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  }

  private positionNear(el: HTMLElement, r: DOMRect, gap: number): void {
    const width = Math.min(420, window.innerWidth - 24);
    el.style.width = `${width}px`;
    el.style.left = `${Math.max(12, Math.min(window.innerWidth - width - 12, r.left))}px`;
    const below = r.bottom + gap;
    if (below + 220 < window.innerHeight) el.style.top = `${below}px`;
    else el.style.bottom = `${Math.max(12, window.innerHeight - r.top + gap)}px`;
  }
}

// Very long selections still get the toolbar; AI actions get the first part.
function clip(text: string): string {
  return text.length > MAX_SELECTION ? text.slice(0, MAX_SELECTION) + '…' : text;
}

// The block holding the selection, plus its neighbours, as plain text.
function contextFor(range: Range, body: HTMLElement): string {
  const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const block = start?.closest(BLOCK);
  if (!block || !body.contains(block)) return (range.commonAncestorContainer.textContent ?? '').slice(0, MAX_CONTEXT);
  const all = [...body.querySelectorAll(BLOCK)];
  const i = all.indexOf(block);
  const parts = [all[i - 1], block, all[i + 1]].filter(Boolean).map((el) => (el!.textContent ?? '').trim());
  return parts.join('\n\n').slice(0, MAX_CONTEXT);
}

// The word being read aloud, painted with the CSS Custom Highlight API.
type HighlightRegistry = { set(name: string, h: unknown): void; delete(name: string): void };
function setWord(r: Range | null): void {
  const g = globalThis as unknown as { CSS?: { highlights?: HighlightRegistry }; Highlight?: new (...r: Range[]) => unknown };
  const reg = g.CSS?.highlights;
  if (!reg || !g.Highlight) return;
  if (!r) { reg.delete('lucid-word'); return; }
  const hl = new g.Highlight(r) as { priority?: number };
  hl.priority = 10; // above saved highlights
  reg.set('lucid-word', hl);
}
