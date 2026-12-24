import { ph } from '../shared/hugeicons';
import type { AiAction } from '../shared/explain';
import { loadTranslateTo } from '../shared/explain';
import { AiChat } from './aichat';
import { scrollBehavior, leave } from './motion';
import { removeHighlight } from './undo';
import { letterKeysOn } from './letterkeys';
import { h, hasTypedText, iconNode } from './dom';
import { Highlights, type MarkStore } from './highlights';
import { createSpeaker, SpeakError, type Speaker } from './speaker';
import { voiceMenuButton, closeVoiceMenu } from './voicemenu';
import { warmAi } from './warm';
import { loadVoiceSettings, RATES, saveVoiceSettings, sentenceAt, type VoiceHighlight } from '../shared/voices';
import { ICONS } from './icons';
import { TINTS } from '../shared/settings';
import { aiOn, onAiChange, markAiHintSeen } from './aiswitch';
import { popupOpened, uiChanged } from './events';
import { pauseGuide } from './ruler';

const MAX_SELECTION = 6000;
const MAX_CONTEXT = 1500; // less to read = a quicker first word
// A stretch to read aloud: its text, its block, and where in the DOM it starts
// (the selection point for the first one; the block's start otherwise).
type QueueItem = { text: string; block: HTMLElement | null; from?: Range };

const BLOCK = 'p, li, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, td, th, figcaption, pre';

// What counts as a selection worth a toolbar, a single word (Define instead
// of Explain), and a passage long enough to be worth summarizing.
const WORDISH = /[\p{L}\p{N}]/u;
const SUMMARY_WORDS = 60;
const singleWord = (t: string) => /^[\p{L}\p{N}][\p{L}\p{N}'’\-]*$/u.test(t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''));
const wordCount = (t: string) => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

// Toolbar icons: Phosphor Regular, 16px, beside each label.
const TOOL_ICONS = {
  explain: ph('lightbulb', 16),
  define: ph('book-open-text', 16),
  simplify: ph('text-align-left', 16),
  summarize: ph('list-bullets', 16),
  ask: ph('chat-circle-text', 16),
  listen: ph('speaker-high', 16),
  highlight: ph('highlighter', 16),
  translate: ph('translate', 16),
  note: ph('notepad', 18),
  remove: ph('eraser', 18),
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
  topInset?: () => number; // space at the top the toolbar shouldn't go under (reading view's header)
  leftInset?: () => number; // space at the left a card shouldn't go under (reading view's open side panel)
  scrollTarget: HTMLElement | Window;
  active?: () => boolean;           // false: ignore selections (e.g. reading view is over the page)
  readRoot?: () => HTMLElement;     // Listen reads the blocks in here (default: body)
  headline?: () => HTMLElement | null; // read first by Listen (the info line under it is skipped)
}

// The toolbar that appears over selected text, in reading view and on the page.
// Always the same six, in the same order: Explain, Simplify, Ask, Listen,
// Highlight, Translate. Two slots change with the selection: one word gets
// Define in Explain's place, and a long passage gets Summarize in Simplify's. Copying is
// left to the browser (the toolbar never takes the selection away).
export class SelectionTools<S extends MarkStore = MarkStore> {
  private bar: HTMLElement;
  private card: HTMLElement | null = null;
  private chat: AiChat | null = null;
  private translateTo = '';
  private pending: { text: string; range: Range } | null = null;
  // The selection an answer card is about. The toolbar stays open with the card (user, 2026-12-22),
  // so its buttons keep working on this text after a click elsewhere drops the selection.
  private cardSel: { text: string; range: Range } | null = null;
  private barWithCard = false;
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
      scrollTop: () => scroller.scrollTop, scrollTarget: scroller, topInset: () => 56,
      leftInset: () => { const s = root.querySelector<HTMLElement>('.lucid-side'); if (!s || s.hidden) return 0; return s.getBoundingClientRect().right; },
      headline: () => scroller.querySelector<HTMLElement>('.lucid-title'),
    });
  }

  constructor(private setup: ToolsSetup<S>) {
    this.root = setup.selRoot;
    this.ui = setup.ui;
    this.body = setup.body;
    this.title = setup.title;
    this.highlights = setup.highlights;
    this.bar = h('div', { class: 'lucid-selbar', role: 'toolbar', 'aria-label': 'Selection tools', hidden: true });
    // AI tools switched off: close any AI answer and redraw the toolbar without the AI actions.
    this.cleanup.push(onAiChange((on) => {
      if (!on && this.card && !this.card.classList.contains('lucid-note-card')) this.closeCard();
      if (!this.bar.hidden && this.bar.dataset.mode === 'selection') this.showSelectionBar();
      else if (!this.bar.hidden && this.bar.dataset.hl) this.showMarkBar(this.bar.dataset.hl);
    }));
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
    // Page scrolls (the reader's scroller, the window, or any scrolling box the
    // article sits in) and window resizes: one update per frame at most.
    let frame = 0;
    const onMove = (e: Event) => {
      // Scrolling inside the card itself moves nothing else.
      if (this.card && e.composedPath().includes(this.card)) return;
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; this.followPage(e.type === 'resize'); });
    };
    on(setup.scrollTarget, 'scroll', onMove, { passive: true });
    on(document, 'scroll', onMove, { passive: true, capture: true });
    on(window, 'resize', onMove);
    this.cleanup.push(() => cancelAnimationFrame(frame));
    // The answer card stays until its × or Esc (user, 2026-12-11): clicks elsewhere, scrolling,
    // a new selection and other popups leave it alone, so an answer is never lost while it's thinking.
    // Arrow keys move between the toolbar's buttons once one has focus.
    on(this.bar, 'keydown', (e) => {
      const k = (e as KeyboardEvent).key;
      if (k !== 'ArrowRight' && k !== 'ArrowLeft' && k !== 'Home' && k !== 'End') return;
      const btns = [...this.bar.querySelectorAll<HTMLButtonElement>('button')];
      const i = btns.indexOf(this.root.activeElement as HTMLButtonElement);
      const next = k === 'Home' ? 0 : k === 'End' ? btns.length - 1 : (i + (k === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length;
      btns[next]?.focus();
      e.preventDefault();
    });
    // Translate's tooltip names the language you chose last.
    void loadTranslateTo().then((l) => { this.translateTo = l; });
    void loadVoiceSettings().then((v) => { this.hl = v.highlight; this.voice = v.voice; });
    const onStore = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      if (changes.translateTo) this.translateTo = String(changes.translateTo.newValue ?? '');
      if (changes.voice) void loadVoiceSettings().then((v) => {
        const voiceChanged = v.voice !== this.voice;
        // Speed changed elsewhere (the popup's player, the header pill): follow it.
        if (this.speaker && RATES.includes(v.rate)) this.setRate(v.rate);
        this.voice = v.voice;
        if (v.highlight !== this.hl) { this.hl = v.highlight; this.repaintHighlight(); }
        // A new voice takes over from the paragraph being read.
        if (voiceChanged && this.playing) { this.runToken++; this.speaker?.stop(); this.speaker = null; this.runPlayer(); }
      });
    };
    chrome.storage.onChanged.addListener(onStore);
    this.cleanup.push(() => chrome.storage.onChanged.removeListener(onStore));
  }

  hasCard(): boolean { return this.card !== null; }
  isSpeaking(): boolean { return this.speaking !== null; }
  hasSelection(): boolean { return this.target() !== null; }
  // What the toolbar's tools work on: the selected text, or the highlight that was clicked.
  private target(): { text: string; range: Range } | null { return this.pending ?? (this.barWithCard ? this.cardSel : null) ?? (this.bar.hidden ? null : this.markSel); }
  barShown(): boolean { return !this.bar.hidden; }

  // Esc: put the selection toolbar away (and drop the selection) if it's up.
  dismissBar(): boolean {
    if (this.bar.hidden) return false;
    this.clearSelection();
    this.pending = null;
    this.hideBar();
    return true;
  }

  // Keyboard shortcuts while text is selected (the same letters the toolbar's tooltips show).
  handleKey(key: string): boolean {
    const sel = this.target();
    if (!sel || !letterKeysOn()) return false;
    const map: Record<string, () => void> = {
      e: () => this.explain(), d: () => this.explain(), s: () => this.ask('simplify'), a: () => this.openAsk(),
      l: () => this.readAloud(), r: () => this.readAloud(), h: () => void this.highlight(), t: () => this.ask('translate'),
    };
    if (wordCount(sel.text) >= SUMMARY_WORDS) map.u = () => this.ask('summarize');
    if (!aiOn()) for (const k of ['e', 'd', 's', 'a', 't', 'u']) delete map[k];
    if (this.bar.dataset.mode === 'mark' && this.bar.dataset.hl) {
      const id = this.bar.dataset.hl;
      map.h = () => {}; // already highlighted
      map.n = () => this.editNote(id);
      if (!this.pending) { delete map.l; delete map.r; }
    }
    const fn = map[key];
    if (!fn) return false;
    fn();
    return true;
  }

  // Explain, or Define when the selection is a single word.
  explain(): void {
    const sel = this.target() ?? this.cardSel;
    if (!sel) return;
    this.ask(singleWord(sel.text) ? 'define' : 'explain');
  }

  // Opens the conversation card for the current selection. The selection stays
  // marked on the page while the card is open, so follow-ups have something to point at.
  // The toolbar stays open on the other side of the text, with this action marked; picking
  // another action swaps the answer in the same place (user, 2026-12-22).
  ask(action: AiAction): void {
    const sel = this.target() ?? this.cardSel;
    if (!sel) return;
    const { text, range } = sel;
    const keepSide = this.card && this.cardSel?.text === text ? this.cardAnchor?.side : undefined;
    this.closeCard(true);
    this.cardSel = { text, range };
    if (this.bar.hidden || !this.barRange) {
      this.pending = { text, range };
      this.showSelectionBar(true);
    }
    this.barWithCard = !this.bar.hidden;
    this.markBarAction(action);
    const chat = new AiChat({ action, text: clip(text), context: contextFor(range, this.body), section: sectionFor(range, this.body), title: this.title, url: location.href },
      () => this.closeCard(), { beforeListen: () => this.stopReading() });
    this.chat = chat;
    this.card = chat.el;
    chat.el.dataset.text = text;
    popupOpened('card');
    this.syncGuide();
    this.ui.append(chat.el);
    this.anchorCard(chat.el, range, keepSide);
    setActive(range);
    chat.start();
  }

  // Ask: the same card, starting with an empty question box.
  openAsk(): void {
    this.ask('ask');
  }

  async highlight(): Promise<void> {
    if (!this.pending) return;
    const range = this.pending.range;
    const existing = this.highlights.idCovering(range);
    if (existing) { this.showMarkBar(existing); return; }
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
    area.dataset.keep = '';
    area.dataset.initial = area.value;
    const save = async () => { await this.highlights.setNote(id, area.value); this.closeCard(); };
    const card = h('div', { class: 'lucid-explain-card lucid-note-card', role: 'dialog', 'aria-label': 'Note' },
      h('div', { class: 'lucid-explain-head' },
        h('strong', {}, 'Note'),
        h('button', { type: 'button', class: 'lucid-x', 'aria-label': 'Close', onclick: () => this.closeCard() }, iconNode(ICONS.close)),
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
    this.syncGuide();
    this.ui.append(card);
    this.anchorCard(card, mark);
    area.focus();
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
  listen(fromStart = false): void {
    const blocks = this.articleBlocks();
    const top = 80;
    let i = blocks.findIndex((b) => b.getBoundingClientRect().bottom > top);
    if (fromStart || i < 0 || this.setup.scrollTop() < 120) i = 0;
    const queue = blocks.slice(i).map((b) => ({ text: (b.textContent ?? '').replace(/\s+/g, ' ').trim(), block: b as HTMLElement | null })).filter((q) => q.text);
    if (queue.length) this.startPlayer(queue);
  }

  // Start from the beginning: the headline, then the body. Keeps playing (or starts).
  restart(): void { this.listen(true); }

  // The headline (when it isn't already part of the article), then the article's blocks.
  private articleBlocks(): HTMLElement[] {
    const blocks = this.allBlocks(this.setup.readRoot?.());
    const head = this.setup.headline?.();
    if (head && head.textContent?.trim() && !blocks.includes(head)) {
      // Only if it comes before the article (a page's own h1 can sit anywhere).
      const first = blocks[0];
      if (!first || (head.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)) blocks.unshift(head);
    }
    return blocks;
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
  private playerUi: { label: HTMLElement; toggle: HTMLButtonElement; speed: HTMLSelectElement; voice: HTMLButtonElement } | null = null;

  private startPlayer(queue: QueueItem[]): void {
    this.stopReading();
    this.chat?.stopListening(); // one voice at a time
    this.clearSelection();
    this.queue = queue;
    this.index = 0;
    const icon = (svg: string, label: string, act: string, fn: () => void) => {
      const b = h('button', { type: 'button', class: 'lucid-pbtn', 'data-act': act, 'aria-label': label, title: label, onclick: fn }) as HTMLButtonElement;
      b.innerHTML = svg;
      return b;
    };
    // Only for errors (no voices, a bad key): the bar says nothing while it reads.
    const label = h('span', { class: 'lucid-ptext', hidden: true });
    // Voice, highlighting and your own voice key, in one menu (user, 2026-12-22; voicemenu.ts).
    // A new voice takes over from the paragraph being read (the storage listener above).
    const voice = voiceMenuButton('lucid-pbtn lucid-pmore', { 'data-act': 'more' }, () => document.documentElement.lang || navigator.language);
    const speed = h('select', { class: 'lucid-speed', 'aria-label': 'Speed', title: 'Speed' }) as HTMLSelectElement;
    for (const r of RATES) speed.append(h('option', { value: String(r) }, `${r}x`));
    speed.addEventListener('change', () => {
      const rate = Number(speed.value);
      this.speaker?.setRate(rate);
      void saveVoiceSettings({ rate });
    });
    const toggle = icon(ICONS.pauseCircle, 'Pause', 'toggle', () => this.togglePause());
    const toast = h('div', { class: 'lucid-toast lucid-speaking lucid-player', role: 'region', 'aria-label': 'Read aloud' },
      icon(ICONS.restart, 'Start from the beginning', 'restart', () => this.restart()),
      icon(ICONS.prev, 'Previous paragraph', 'prev', () => this.skip(-1)),
      toggle,
      icon(ICONS.next, 'Next paragraph', 'next', () => this.skip(1)),
      label,
      speed,
      voice,
      // × stops reading and closes the bar (user, 2026-12-17: replaces the "Stop" text button).
      icon(ICONS.close, 'Stop and close', 'stop', () => this.stopReading()),
    );
    toast.dataset.queue = String(queue.length);
    this.speaking = toast;
    this.playerUi = { label, toggle, speed, voice };
    this.ui.append(toast);
    void loadVoiceSettings().then(async (v) => {
      speed.value = String(RATES.includes(v.rate) ? v.rate : 1);
    });
    this.runPlayer();
  }

  private updatePlayer(): void {
    const ui = this.playerUi;
    if (!ui || !this.speaking) return;
    this.speaking.dataset.pos = `${this.index + 1} of ${this.queue.length}`;
    ui.toggle.innerHTML = this.playing ? ICONS.pauseCircle : ICONS.playCircle;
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
    this.updatePlayer();
  }

  skipParagraph(d: number): void { this.skip(d); }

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
      try { speaker = await createSpeaker(lang); } catch (err) { this.readFailed(toast, label, err); return; }
      if (this.runToken !== token || this.speaking !== toast) { speaker.stop(); return; }
      this.speaker = speaker;
      toast.dataset.voice = speaker.label;
      for (let i = this.index; i < this.queue.length; i++) {
        if (this.runToken !== token) return;
        if (this.queue[i].block?.closest('.lucid-removed')) continue; // taken out since it started (remove.ts)
        this.index = i;
        this.markReading(this.queue[i].block);
        this.updatePlayer();
        try {
          await speaker.speak(this.queue[i].text, this.queue[i + 1]?.text, this.wordFollower(this.queue[i], token));
        } catch (err) {
          if (this.runToken !== token) return;
          speaker.stop();
          this.speaker = null;
          this.readFailed(toast, label, err);
          return;
        }
      }
      if (this.runToken === token && this.speaking === toast) this.stopReading();
    })();
  }

  // Says why reading stopped (no voice, a key that doesn't work, offline) and stays until closed
  // (the bar's ×), with the next step: Open voice settings when it's the voice setup, else Try again.
  private readFailed(toast: HTMLElement, label: HTMLElement, err: unknown): void {
    this.playing = false;
    this.updatePlayer();
    const offline = !navigator.onLine;
    const text = offline ? "You're offline. Connect to the internet, or pick a voice on this computer." : (err as Error)?.message || "Couldn't read aloud.";
    const setup = err instanceof SpeakError && err.needsKey;
    const act = setup
      ? h('button', { type: 'button', class: 'lucid-plink', onclick: () => chrome.runtime.sendMessage({ type: 'lucid:openOptions', pane: 'voice' }) }, 'Open voice settings')
      : h('button', { type: 'button', class: 'lucid-plink', onclick: () => { label.hidden = true; delete toast.dataset.error; this.runPlayer(); } }, 'Try again');
    label.replaceChildren(text, ' ', act);
    label.setAttribute('role', 'alert');
    label.hidden = false;
    toast.dataset.error = '1'; // shown even where the header's pill is the player
  }

  private allBlocks(within: HTMLElement = this.body): HTMLElement[] {
    // On the original page, skip what isn't shown (menus, hidden text) and Lucid's own UI.
    return [...within.querySelectorAll<HTMLElement>(BLOCK)].filter((el) => !el.parentElement?.closest(BLOCK) && !el.closest('.lucid-removed')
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
      if (this.runToken !== token || this.hl === 'off') return;
      map ??= build();
      if (!map[start]) return;
      let from = start, to = Math.min(start + len, map.length) - 1;
      if (this.hl === 'sentence') {
        // The sentence around the word, within its own paragraph (a quote or list item can hold several).
        const own = (k: number) => map![k].node.parentElement?.closest(BLOCK);
        const el = own(start);
        let lo = start, hi = start + 1;
        while (lo > 0 && own(lo - 1) === el) lo--;
        while (hi < map.length && own(hi) === el) hi++;
        const [s, e] = sentenceAt(map.slice(lo, hi).map((m) => m.node.data[m.off]).join(''), start - lo);
        from = lo + s;
        to = lo + e - 1;
      }
      const a = map[from], b = map[to];
      if (!a || !b) return;
      const r = document.createRange();
      r.setStart(a.node, a.off);
      r.setEnd(b.node, b.off + 1);
      if (this.hl === 'sentence') setSentence(r); else setWord(r);
      // A long paragraph: keep the word on screen.
      const rect = r.getBoundingClientRect();
      if (rect.height && (rect.bottom > window.innerHeight - 40 || rect.top < 60)) a.node.parentElement?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
    };
  }

  // Reading settings → Voice highlighting.
  private hl: VoiceHighlight = 'word';
  private voice = '';

  private repaintHighlight(): void {
    setWord(null);
    setSentence(null);
  }

  private markReading(block: HTMLElement | null): void {
    setWord(null);
    setSentence(null);
    this.reading?.removeAttribute('data-lucid-reading'); // a marker only (tests, scrolling); nothing is tinted
    this.reading = block;
    if (!block) return;
    block.setAttribute('data-lucid-reading', '');
    const r = block.getBoundingClientRect();
    if (r.top < 60 || r.bottom > window.innerHeight - 60) block.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
  }

  stopReading(): void {
    setWord(null);
    setSentence(null);
    this.runToken++;
    this.playing = false;
    this.speaker?.stop();
    this.speaker = null;
    const was = !!this.speaking;
    if (this.speaking) {
      speechSynthesis.cancel();
      if (this.playerUi?.voice.getAttribute('aria-expanded') === 'true') closeVoiceMenu();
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

  // Closing the answer (its ×, Esc) puts the toolbar that came with it away too. keepBar: the card
  // is being replaced by another answer.
  closeCard(keepBar = false): void {
    if (!keepBar && this.barWithCard) {
      this.barWithCard = false;
      this.cardSel = null;
      this.clearSelection();
    }
    if (!keepBar) this.markBarAction(null);
    this.chat?.stop();
    this.chat = null;
    if (this.card) { if (keepBar) this.card.remove(); else leave(this.card); } // another answer takes its place at once
    this.card = null;
    this.cardAnchor = null;
    this.cardObserver?.disconnect();
    this.cardObserver = null;
    setActive(null);
    this.syncGuide();
  }

  // The reading guide fades out while the toolbar or a card is open (see ruler.ts pauseGuide).
  private syncGuide(): void {
    pauseGuide(this, !this.bar.hidden || !!this.card);
  }

  destroy(): void {
    this.closeCard();
    this.stopReading();
    for (const fn of this.cleanup) fn();
    this.cleanup = [];
    this.bar.remove();
    pauseGuide(this, false);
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
    this.barRange = null;
    this.markSel = null;
    this.barWithCard = false;
    delete this.bar.dataset.away;
    this.syncGuide();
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

    // A stray click-drag (a letter or two, only punctuation) isn't a selection to act on.
    if (!text || !range || text.length < 2 || !WORDISH.test(text)) {
      this.pending = null;
      // A click on an existing highlight offers its actions.
      const id = target ? this.highlights.idAt(target, pt?.x ?? -1, pt?.y ?? -1) : null;
      if (id) this.showMarkBar(id);
      else if (!(this.barWithCard && this.card)) this.hideBar(); // the toolbar stays with its answer
      return;
    }
    this.pending = { text, range };
    if (this.card && this.cardSel?.text !== text) { this.barWithCard = false; this.markBarAction(null); }
    // Selecting text that's already highlighted: offer that highlight's
    // actions (color, note, remove), not Highlight again.
    const hid = this.highlights.idCovering(range);
    if (hid && this.highlights.rangeOf(hid)) this.showMarkBar(hid);
    else this.showSelectionBar();
  }

  // An icon and a label; the tooltip names the shortcut letter.
  private button(label: string, key: string, title: string, fn: () => void, action?: string, icon?: string): HTMLButtonElement {
    const b = h('button', {
      type: 'button', title: key ? `${title} (${key.toUpperCase()})` : title, ...(key ? { 'aria-keyshortcuts': key } : {}),
      'data-action': action ?? label.toLowerCase().replace(/\s+/g, '-'), onclick: fn,
    }) as HTMLButtonElement;
    if (icon) b.insertAdjacentHTML('afterbegin', icon);
    b.append(h('span', {}, label));
    return b;
  }

  // Just the icon: its name is the tooltip, and what a screen reader says.
  private iconButton(label: string, key: string, fn: () => void, action: string, icon: string): HTMLButtonElement {
    const b = this.button(label, key, label, fn, action, icon);
    b.querySelector('span')!.remove();
    b.classList.add('lucid-ic');
    b.setAttribute('aria-label', label);
    return b;
  }

  // The toolbar button for the open answer shows as on.
  private markBarAction(action: string | null): void {
    const want = action === 'define' ? ['define', 'explain'] : action === 'explain' ? ['explain', 'define'] : [action];
    for (const b of this.bar.querySelectorAll<HTMLButtonElement>('button[data-action]')) {
      const on = !!action && b.dataset.action === want[0];
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-pressed', 'true'); else b.removeAttribute('aria-pressed');
    }
  }

  private showSelectionBar(force = false): void {
    const text = this.pending?.text ?? '';
    // The card for this very selection is open and its toolbar is up already.
    if (!force && this.card && this.card.dataset.text === text && this.barWithCard && !this.bar.hidden) return;
    this.bar.dataset.mode = 'selection';
    delete this.bar.dataset.hl;
    this.markSel = null;
    markAiHintSeen();
    const listen = this.button('Read aloud', 'l', 'Read aloud from here', () => this.readAloud(), 'listen', TOOL_ICONS.listen);
    const mark = this.button('Highlight', 'h', 'Highlight; add a note if you like', () => void this.highlight(), 'highlight', TOOL_ICONS.highlight);
    // AI tools off: only the two actions that don't need AI.
    const [explain, shorter, ask, translate] = this.aiButtons(text);
    if (!explain) this.bar.replaceChildren(listen, mark);
    else this.bar.replaceChildren(explain, shorter, ask, listen, mark, translate);
    if (aiOn()) warmAi();
    this.bar.hidden = false;
    this.syncGuide();
    this.placeBar();
  }

  // The tools for a piece of text, the same on new text and on a highlight. None with AI tools off.
  private aiButtons(text: string): HTMLButtonElement[] {
    if (!aiOn()) return [];
    return [
      singleWord(text)
        ? this.button('Define', 'd', 'What this word means here', () => this.explain(), 'define', TOOL_ICONS.define)
        : this.button('Explain', 'e', 'Explain in context, with follow-up questions', () => this.explain(), 'explain', TOOL_ICONS.explain),
      // A long passage: Summarize takes Simplify's place, so the row keeps six buttons (S still simplifies).
      wordCount(text) >= SUMMARY_WORDS
        ? this.button('Summarize', 'u', 'The main idea of this passage', () => this.ask('summarize'), 'summarize', TOOL_ICONS.summarize)
        : this.button('Simplify', 's', 'Rewrite in shorter, clearer sentences', () => this.ask('simplify'), 'simplify', TOOL_ICONS.simplify),
      this.button('Ask', 'a', 'Ask your own question about this text', () => this.openAsk(), 'ask', TOOL_ICONS.ask),
      this.button('Translate', 't', this.translateTo ? `Translate to ${this.translateTo}` : 'Translate', () => this.ask('translate'), 'translate', TOOL_ICONS.translate),
    ];
  }

  // The highlight whose toolbar is up: what its tools work on when it was clicked, not selected.
  private markSel: { text: string; range: Range } | null = null;

  // Actions for an existing highlight (user, 2026-12-24): its colors, then note and remove as icons, then the
  // tools for its text. No Read aloud here.
  private showMarkBar(id: string): void {
    const whole = this.highlights.rangeOf(id);
    if (!whole) return;
    const hasNote = !!this.highlights.noteFor(id);
    const current = this.highlights.colorOf(id);
    this.markSel = { text: whole.toString().replace(/\s+/g, ' ').trim(), range: whole };
    const text = (this.pending ?? this.markSel).text;
    const colors = h('span', { class: 'lucid-swatches', role: 'radiogroup', 'aria-label': 'Highlight color' }, ...TINTS.map((t) => {
      const b = h('button', {
        type: 'button', role: 'radio', class: `lucid-sw${t.id === current ? ' on' : ''}`, 'data-color': t.id, title: t.name, 'aria-label': t.name, 'aria-checked': String(t.id === current),
        onclick: () => { void this.highlights.setColor(id, t.id).then(() => this.showMarkBar(id)); },
      });
      b.style.setProperty('--c', t.rgb);
      return b;
    }));
    const tools = this.aiButtons(text);
    this.bar.replaceChildren(
      colors,
      h('span', { class: 'lucid-bar-group' },
        this.iconButton(hasNote ? 'Edit note' : 'Add note', 'n', () => this.editNote(id), 'note', TOOL_ICONS.note),
        this.iconButton('Remove highlight', '', () => { this.closeCard(); void removeHighlight(this.highlights, id, { focus: !!this.bar.querySelector(':focus-visible') }); this.clearSelection(); this.pending = null; this.hideBar(); }, 'remove-highlight', TOOL_ICONS.remove)),
      ...(tools.length ? [h('span', { class: 'lucid-bar-group lucid-bar-tools' }, ...tools)] : []),
    );
    this.bar.dataset.mode = 'mark';
    this.bar.dataset.hl = id;
    // An open answer about this text keeps its button marked; one about other text is on its own now.
    if (this.card && this.barWithCard && this.cardSel?.text === text) this.markBarAction(this.card.dataset.action ?? null);
    else this.barWithCard = false;
    if (tools.length) warmAi();
    this.bar.hidden = false;
    this.syncGuide();
    this.placeBar(whole);
  }

  // The toolbar sits above the selection's first line, centered on it; below
  // the last line when there's no room above; always inside the window.
  private barRange: Range | null = null;
  private barTop = 0;

  private placeBar(range?: Range): void {
    if (this.bar.hidden) return;
    const r = range ?? this.pending?.range;
    if (!r) return;
    this.barRange = r;
    const { first, last, all } = lineRects(r);
    if (!all) return;
    // Measure at the left edge, so the old spot doesn't squeeze it onto two rows.
    this.bar.style.left = '0px';
    // Layout size, unaffected by the pop-in animation's scale (border-box, so padding included).
    const cs = getComputedStyle(this.bar);
    const w = parseFloat(cs.width) || 320;
    const hgt = parseFloat(cs.height) || 40;
    const vw = window.innerWidth, vh = window.innerHeight;
    const topInset = this.setup.topInset?.() ?? BAR_EDGE;
    let top = first.top - hgt - BAR_GAP;
    let line = first;
    const below = last.bottom + BAR_GAP;
    // An answer above the text: the toolbar goes under it, on the other side (user, 2026-12-22).
    const under = this.barWithCard && this.cardAnchor?.side === 'above';
    if (under && below + hgt <= vh - BAR_EDGE) { top = below; line = last; }
    else if (top < topInset) {
      // No room above: below the last line, if that's on screen; else at the top.
      if (below + hgt <= vh - BAR_EDGE) { top = below; line = last; } else top = topInset;
    }
    top = Math.max(BAR_EDGE, Math.min(top, vh - hgt - BAR_EDGE));
    const left = Math.max(BAR_EDGE, Math.min(vw - w - BAR_EDGE, line.left + line.width / 2 - w / 2));
    this.bar.style.top = `${top}px`;
    this.bar.style.left = `${left}px`;
    this.barTop = all.top;
  }

  // The page moved under the toolbar or the card.
  private followPage(resized: boolean): void {
    // The toolbar goes away once the page scrolls (a small nudge doesn't count); on a resize it follows.
    if (!this.bar.hidden && this.barRange) {
      const moved = Math.abs(this.barRange.getBoundingClientRect().top - this.barTop);
      if (this.barWithCard && this.card) {
        // With an answer open, the toolbar moves with the text and waits out of sight while it's scrolled away.
        this.placeBar(this.barRange);
        const r = this.barRange?.getBoundingClientRect();
        const away = !r || r.bottom <= (this.setup.topInset?.() ?? 0) || r.top >= window.innerHeight;
        if (away) this.bar.dataset.away = ''; else delete this.bar.dataset.away;
      } else if (!resized && moved > BAR_SCROLL_SLACK) this.hideBar();
      else this.placeBar(this.barRange);
    }
    if (this.card && this.cardAnchor) {
      this.placeCard(); // follows its text; pinned to the window's edge once the text scrolls away
    }
  }

  // Cards sit next to the text they're about and move with it as you scroll,
  // like a margin note. Below the text when there's room, else above; never
  // taller than the space there (the answer scrolls inside, the question box
  // stays at the bottom), inside the window sideways, and clear of the dock.
  private cardAnchor: { range: Range; side: 'below' | 'above' } | null = null;
  private cardObserver: ResizeObserver | null = null;

  private anchorCard(el: HTMLElement, range: Range, keepSide?: 'below' | 'above'): void {
    const r = range.getBoundingClientRect();
    const roomBelow = window.innerHeight - r.bottom - CARD_GAP - CARD_EDGE;
    const roomAbove = r.top - CARD_GAP - CARD_EDGE - (this.setup.topInset?.() ?? 0);
    // Below unless there's clearly more room above. A swapped answer keeps its place.
    const side = keepSide ?? (roomBelow >= CARD_COMFORT || roomBelow >= roomAbove ? 'below' : 'above');
    this.cardAnchor = { range, side };
    el.dataset.side = side;
    this.placeBar(this.barRange ?? undefined); // the toolbar takes the other side
    this.placeCard();
    // What happens in the card stays in the card: the page's own key and click
    // handlers never see it. Esc closes it from anywhere inside.
    for (const type of ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'wheel', 'touchstart', 'contextmenu']) {
      el.addEventListener(type, (e) => {
        if (type === 'keydown' && (e as KeyboardEvent).key === 'Escape') { e.preventDefault(); this.closeCard(); }
        e.stopPropagation();
      }, type === 'wheel' || type === 'touchstart' ? { passive: true } : undefined);
    }
    // An answer streaming in changes the card's height; keep it placed.
    this.cardObserver?.disconnect();
    this.cardObserver = new ResizeObserver(() => this.placeCard());
    this.cardObserver.observe(el);
  }

  private placeCard(): void {
    const el = this.card;
    const a = this.cardAnchor;
    if (!el || !a) return;
    const t = a.range.getBoundingClientRect();
    if (!t.width && !t.height) return;
    // The toolbar that came with the card counts as part of the text, so the card never covers it.
    let r: { left: number; top: number; bottom: number } = t;
    if (this.barWithCard && !this.bar.hidden && t.bottom > 0 && t.top < window.innerHeight) {
      const b = this.bar.getBoundingClientRect();
      if (b.height && b.bottom > t.top - 1 && a.side === 'below') r = { left: t.left, top: t.top, bottom: Math.max(t.bottom, b.bottom) };
      if (b.height && b.top < t.bottom + 1 && a.side === 'above') r = { left: t.left, top: Math.min(t.top, b.top), bottom: t.bottom };
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(CARD_WIDTH, vw - CARD_EDGE * 2);
    el.style.width = `${width}px`;
    // Beside the open side panel, never over it.
    const leftMin = Math.max(CARD_EDGE, (this.setup.leftInset?.() ?? 0) + CARD_EDGE);
    let left = Math.max(leftMin, Math.min(vw - width - CARD_EDGE, r.left));
    // Room for the card: the space on its side of the text, but always enough to be usable.
    // If the text is taller than the window, the card overlaps it rather than leave the screen.
    // Above the text, the room ends at reading view's header, so the card never slides down over its text.
    const headerMin = Math.max(CARD_EDGE, (this.setup.topInset?.() ?? 0) + 8);
    let room = a.side === 'below' ? vh - r.bottom - CARD_GAP - CARD_EDGE : r.top - CARD_GAP - headerMin;
    const visible = t.bottom > 0 && t.top < vh;
    el.style.maxHeight = `${Math.max(CARD_MIN, Math.min(room, vh * CARD_MAX_VH))}px`;
    if (a.side === 'below') {
      let top = r.bottom + CARD_GAP;
      if (visible && room < CARD_MIN) top = Math.max(CARD_EDGE, vh - CARD_MIN - CARD_EDGE);
      el.style.top = `${top}px`;
      el.style.bottom = '';
    } else {
      let bottom = vh - r.top + CARD_GAP;
      if (visible && room < CARD_MIN) bottom = Math.max(CARD_EDGE, vh - CARD_MIN - CARD_EDGE);
      el.style.bottom = `${bottom}px`;
      el.style.top = '';
    }
    // Keep clear of the dock on the page. In Reader View the dock is the header (.rail), which the card
    // already stays under; dodging it pushed cards into the side panel's gap (user, 2026-12-22).
    const dock = document.getElementById('lucid-dock-host')?.shadowRoot?.querySelector<HTMLElement>('.dock:not(.rail)');
    const d = dock?.getBoundingClientRect();
    if (d && d.width) {
      const c = el.getBoundingClientRect();
      const overlaps = c.left < d.right + 8 && c.right > d.left - 8 && c.top < d.bottom + 8 && c.bottom > d.top - 8;
      if (overlaps) {
        // Move beside the dock; in a narrow window, also narrow the card to fit there.
        const dockLeft = d.left + d.width / 2 < vw / 2;
        const space = dockLeft ? vw - d.right - 12 - CARD_EDGE : d.left - 12 - CARD_EDGE;
        const w = Math.min(width, space);
        if (w >= CARD_MIN_WIDTH) {
          el.style.width = `${w}px`;
          left = dockLeft ? Math.min(vw - w - CARD_EDGE, Math.max(left, d.right + 12)) : Math.max(CARD_EDGE, Math.min(left, d.left - w - 12));
        }
      }
    }
    el.style.left = `${left}px`;
    // The text has scrolled out of the window: the card waits at the nearest edge instead of leaving.
    const c = el.getBoundingClientRect();
    const away = t.bottom <= 0 || t.top >= vh;
    el.dataset.pinned = away ? (t.bottom <= 0 ? 'top' : 'bottom') : '';
    const topMin = Math.max(CARD_EDGE, (this.setup.topInset?.() ?? 0) + 8); // under reading view's header
    if (away) el.style.maxHeight = `${Math.round(Math.min(vh * CARD_MAX_VH, vh - topMin - CARD_EDGE))}px`;
    if (c.top < topMin || (away && t.bottom <= 0)) { el.style.top = `${topMin}px`; el.style.bottom = ''; }
    else if (c.bottom > vh - CARD_EDGE || away) { el.style.top = ''; el.style.bottom = `${CARD_EDGE}px`; }
  }
}

const CARD_WIDTH = 400;
const CARD_MAX_VH = 0.7;  // never taller than 70% of the window
const BAR_GAP = 8;
const BAR_EDGE = 8;
const BAR_SCROLL_SLACK = 24; // px the page can move before the toolbar goes away
const CARD_GAP = 8;      // between the text and the card
const CARD_EDGE = 12;    // between the card and the window's edge
const CARD_MIN = 200;    // the card is never squeezed smaller than this
const CARD_MIN_WIDTH = 260;
const CARD_COMFORT = 320; // room below that's plenty, even if there's more above

// The first and last line boxes of a range (a multi-line selection's union box
// is much wider and taller than either), plus the whole box.
function lineRects(r: Range): { first: DOMRect; last: DOMRect; all: DOMRect | null } {
  const all = r.getBoundingClientRect();
  const lines = [...r.getClientRects()].filter((x) => x.width > 1 && x.height > 1);
  if (!lines.length) return { first: all, last: all, all: all.width || all.height ? all : null };
  let first = lines[0], last = lines[0];
  for (const x of lines) {
    if (x.top < first.top - 1 || (Math.abs(x.top - first.top) <= 1 && x.left < first.left)) first = x;
    if (x.bottom > last.bottom + 1 || (Math.abs(x.bottom - last.bottom) <= 1 && x.right > last.right)) last = x;
  }
  return { first, last, all };
}

// Very long selections still get the toolbar; AI actions get the first part.
function clip(text: string): string {
  return text.length > MAX_SELECTION ? text.slice(0, MAX_SELECTION) + '…' : text;
}

// The blocks the selection covers, plus one before and one after, as plain
// text: enough to say how the selection fits the paragraph and the argument.
function contextFor(range: Range, body: HTMLElement): string {
  const blockOf = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest(BLOCK) ?? null;
  const first = blockOf(range.startContainer);
  const last = blockOf(range.endContainer) ?? first;
  if (!first || !body.contains(first)) return (range.commonAncestorContainer.textContent ?? '').slice(0, MAX_CONTEXT);
  const all = [...body.querySelectorAll(BLOCK)];
  const i = all.indexOf(first);
  const j = last && body.contains(last) ? Math.max(i, all.indexOf(last)) : i;
  // The paragraph(s) the selection is in. A short one also gets the paragraph before
  // it, so a line like "This changed everything." still has something to refer to.
  const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const own = all.slice(i, j + 1).map(text).filter(Boolean);
  const parts = own.join(' ').length < 400 && i > 0 ? [text(all[i - 1]), ...own].filter(Boolean) : own;
  let out = parts.join('\n\n');
  // A very long stretch: keep the start, where the selection is.
  if (out.length > MAX_CONTEXT) out = out.slice(0, MAX_CONTEXT) + '…';
  return out;
}

// The heading the selection sits under, if any.
function sectionFor(range: Range, body: HTMLElement): string | undefined {
  const heads = [...body.querySelectorAll<HTMLElement>('h1, h2, h3, h4')];
  let found: HTMLElement | undefined;
  for (const hd of heads) {
    if (range.comparePoint(hd, 0) < 0) found = hd; else break;
  }
  return found?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 200) || undefined;
}

// The selection a card is about, kept marked while the card is open (focusing
// the question box would otherwise clear the browser's own selection).
function setActive(r: Range | null): void {
  const g = globalThis as unknown as { CSS?: { highlights?: HighlightRegistry }; Highlight?: new (...r: Range[]) => unknown };
  const reg = g.CSS?.highlights;
  if (!reg || !g.Highlight) return;
  if (!r) { reg.delete('lucid-active'); return; }
  reg.set('lucid-active', new g.Highlight(r.cloneRange()));
}

// The sentence being read aloud (Voice highlighting → Sentence).
function setSentence(r: Range | null): void {
  const g = globalThis as unknown as { CSS?: { highlights?: HighlightRegistry }; Highlight?: new (...r: Range[]) => unknown };
  const reg = g.CSS?.highlights;
  if (!reg || !g.Highlight) return;
  if (!r) { reg.delete('lucid-sentence'); return; }
  const hl = new g.Highlight(r) as { priority?: number };
  hl.priority = 9;
  reg.set('lucid-sentence', hl);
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
