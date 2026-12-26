import { ICONS } from './icons';
import { beforeShow } from './events';
// Summary: "In brief" plus 4–6 bullets for skimming the whole article.
// Uses the reader's own AI key (like Explain). Each bullet jumps to the
// paragraph it comes from. Saved per article, so it costs one call.
import type { ExplainEvent } from '../shared/explain';
import { glideHeight, reducedMotion, scrollBehavior } from './motion';
import { showRow } from '../shared/rowmotion';
import { h, iconNode } from './dom';
import { aiSetup, aiStatus, openSettings } from './aisetup';
import { msg, thinking } from './msg';
import { readingBlocks } from './aids';
import { articleKey, flash } from './nav';
import { copyText } from './aichat';
import { createSpeaker, type Speaker } from './speaker';

const KEY = 'keypoints';
const MAX_SAVED = 100;
const MAX_CHARS = 40000;

interface Saved { brief: string; points: { text: string; para: number }[]; at: number }

function parse(raw: string): Omit<Saved, 'at'> {
  let brief = '';
  const points: Saved['points'] = [];
  for (const line of raw.split('\n')) {
    const t = line.trim();
    const b = t.match(/^in brief:\s*(.+)$/i);
    if (b) { brief = b[1]; continue; }
    const m = t.match(/^[-•*]\s+(.+?)(?:\s*\[(\d+)\])?\.?$/);
    if (m) points.push({ text: m[1].replace(/\s*\[\d+(?:[,-]\s*\d+)*\]\s*/g, ' ').trim(), para: m[2] ? Number(m[2]) : 0 });
  }
  return { brief, points };
}

async function loadSaved(): Promise<Record<string, Saved>> {
  return ((await chrome.storage.local.get(KEY))[KEY] as Record<string, Saved>) ?? {};
}

async function save(entry: Saved): Promise<void> {
  const all = await loadSaved();
  all[articleKey()] = entry;
  const keys = Object.keys(all);
  if (keys.length > MAX_SAVED) keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - MAX_SAVED).forEach((k) => delete all[k]);
  await chrome.storage.local.set({ [KEY]: all });
}

export class KeyPoints {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private port: chrome.runtime.Port | null = null;
  private blocks: HTMLElement[];

  // jumpTo: how a bullet takes you to its paragraph (the page itself scrolls the window).
  constructor(private scroller: HTMLElement, body: HTMLElement, private title: string, private jumpTo?: (el: HTMLElement) => void) {
    this.blocks = readingBlocks(body);
    this.list = h('div', { class: 'lucid-kp-body' });
    this.el = h('section', { class: 'lucid-keypoints', 'aria-label': 'Summary', hidden: true },
      h('div', { class: 'lucid-kp-head' },
        h('strong', {}, 'Summary'),
        h('button', { type: 'button', class: 'lucid-x', 'aria-label': 'Close summary', onclick: () => this.toggle(false) }, iconNode(ICONS.close)),
      ),
      this.list,
    );
  }

  private open = false;
  isOpen(): boolean { return this.open; }

  toggle(force?: boolean): void {
    const open = force ?? !this.open;
    this.open = open;
    showRow(this.el, open, !reducedMotion()); // the article below makes room for it
    if (!open) { this.port?.disconnect(); this.port = null; this.stopListening(); return; }
    void this.show();
  }

  private async show(): Promise<void> {
    const saved = (await loadSaved())[articleKey()];
    if (saved && saved.points.length) { this.render(saved, true); return; }
    this.generate();
  }

  private articleText(): string {
    let out = '';
    this.blocks.forEach((b, i) => {
      if (out.length > MAX_CHARS) return;
      const t = b.closest('.lucid-removed') ? '' : (b.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (t) out += `[${i + 1}] ${t}\n`;
    });
    return out.slice(0, MAX_CHARS);
  }

  // How much of the article fits in what Summary sends.
  private fullLength(): number { return this.blocks.reduce((n, b) => n + (b.textContent ?? '').replace(/\s+/g, ' ').trim().length + 6, 0); }
  private long(): boolean { return this.fullLength() > MAX_CHARS; }
  private coverage(): number { return Math.max(1, Math.min(99, Math.floor((MAX_CHARS / this.fullLength()) * 100))); }

  // New contents: the box grows or shrinks to fit, and the article below moves with it.
  private fill(...nodes: Node[]): void { glideHeight(this.list, () => this.list.replaceChildren(...nodes)); }

  // Something went wrong: say so, with a way to try again.
  private failMsg(text: string): HTMLElement {
    const m = msg('err', text, h('button', { type: 'button', class: 'lucid-link lucid-retry', onclick: () => this.generate() }, 'Try again'));
    m.classList.add('lucid-error');
    return m;
  }

  private generate(fresh = false): void {
    this.port?.disconnect();
    this.fill(h('p', { class: 'lucid-kp-wait' }, thinking('Reading the article')));
    const port = chrome.runtime.connect({ name: 'lucid-explain' });
    this.port = port;
    let raw = '';
    port.onMessage.addListener((e: ExplainEvent) => {
      if (this.port !== port) return;
      if (e.type === 'text') {
        raw += e.text;
        const p = parse(raw);
        if (p.brief || p.points.length) this.render({ ...p, at: 0 }, false);
      } else if (e.type === 'done') {
        port.disconnect();
        this.port = null;
        const p = parse(raw);
        if (!p.points.length) { this.fill(this.failMsg("Couldn't summarize this article.")); return; }
        const entry = { ...p, at: Date.now() };
        this.render(entry, true);
        void save(entry);
      } else if (e.type === 'error') {
        // No AI ready: the short built-in AI notice. A key that stopped working: Settings.
        if (e.needsKey) void aiStatus().then(({ ready, builtIn }) => {
          if (ready) this.fill(msg('err', e.error, h('button', { type: 'button', class: 'lucid-link', onclick: openSettings }, 'Open Settings')));
          else this.fill(aiSetup(builtIn, () => this.generate()));
        });
        else if (parse(raw).points.length) this.list.append(this.failMsg(`The summary stopped partway. ${e.error}`)); // keep what came
        else this.fill(this.failMsg(!navigator.onLine ? "You're offline. Connect to the internet and try again." : e.error));
        port.disconnect();
        this.port = null;
      }
    });
    port.postMessage({ action: 'keypoints', selection: this.articleText(), context: '', title: this.title, url: location.href, fresh });
  }

  private render(s: Saved, done: boolean): void {
    const items = s.points.map((pt) => {
      const target = pt.para > 0 ? this.blocks[pt.para - 1] : undefined;
      return h('li', {},
        target
          ? h('button', { type: 'button', class: 'lucid-kp-point', title: 'Go to this part of the article', onclick: () => this.jump(target) }, pt.text)
          : h('span', {}, pt.text));
    });
    this.fill(
      ...(s.brief ? [h('p', { class: 'lucid-kp-brief' }, h('strong', {}, 'In brief: '), s.brief)] : []),
      h('ul', {}, ...items),
      ...(done ? [this.tools(s), h('p', { class: 'lucid-kp-foot' }, this.long() ? `This article is long, so the summary covers about the first ${this.coverage()}% of it. Made by AI; may miss nuance.` : 'Made by AI from this article; may miss nuance.')] : []),
    );
  }

  // Copy, Listen and Regenerate, the same three icons as under an AI answer.
  private tools(s: Saved): HTMLElement {
    const text = [s.brief, ...s.points.map((p) => `- ${p.text}`)].filter(Boolean).join('\n');
    const btn = (icon: string, label: string, act: string, fn: (b: HTMLButtonElement) => void) => {
      const b = h('button', { type: 'button', class: 'lucid-atool', 'data-act': act, 'aria-label': label, title: label }) as HTMLButtonElement;
      b.innerHTML = icon;
      b.addEventListener('click', () => fn(b));
      return b;
    };
    const copy = btn(ICONS.copy, 'Copy', 'copy', (b) => {
      void copyText(text).then((ok) => {
        b.innerHTML = ok ? ICONS.check : ICONS.copy;
        b.title = ok ? 'Copied' : "Couldn't copy";
        b.setAttribute('aria-label', b.title);
        b.classList.toggle('done', ok);
        window.setTimeout(() => { b.innerHTML = ICONS.copy; b.title = 'Copy'; b.setAttribute('aria-label', 'Copy'); b.classList.remove('done'); }, 1500);
      });
    });
    const listen = btn(ICONS.sound, 'Read aloud', 'listen', (b) => {
      if (this.speaking) { this.stopListening(); return; }
      void this.listen([s.brief, ...s.points.map((p) => p.text)].filter(Boolean).join('. '), b);
    });
    const regen = btn(ICONS.restart, 'Regenerate', 'regenerate', () => { this.stopListening(); this.generate(true); });
    return h('div', { class: 'lucid-answer-tools lucid-kp-tools' }, copy, listen, regen);
  }

  private speaking: { speaker: Speaker | null; button: HTMLButtonElement; token: number } | null = null;
  private listenToken = 0;

  private setListen(b: HTMLButtonElement, on: boolean): void {
    b.innerHTML = on ? ICONS.stopSq : ICONS.sound;
    b.title = on ? 'Stop reading aloud' : 'Read aloud';
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('on', on);
  }

  private async listen(text: string, b: HTMLButtonElement): Promise<void> {
    const token = ++this.listenToken;
    this.speaking = { speaker: null, button: b, token };
    this.setListen(b, true);
    try {
      const speaker = await createSpeaker(document.documentElement.lang || navigator.language);
      if (this.listenToken !== token) { speaker.stop(); return; }
      this.speaking.speaker = speaker;
      await speaker.speak(text);
    } catch (err) {
      if (this.listenToken !== token) return;
      const note = msg('err', (err as Error).message || "Couldn't read aloud.");
      note.classList.add('lucid-listen-err');
      b.parentElement?.after(note);
      window.setTimeout(() => note.remove(), 5000);
    }
    if (this.listenToken === token) { this.speaking = null; this.setListen(b, false); }
  }

  stopListening(): void {
    const cur = this.speaking;
    if (!cur) return;
    this.listenToken++;
    this.speaking = null;
    cur.speaker?.stop();
    this.setListen(cur.button, false);
  }

  private jump(el: HTMLElement): void {
    beforeShow(el);
    if (this.jumpTo) { this.jumpTo(el); window.setTimeout(() => flash(el), 350); return; }
    const top = el.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top + this.scroller.scrollTop - 80;
    this.scroller.scrollTo({ top, behavior: scrollBehavior() });
    window.setTimeout(() => flash(el), 350);
  }

  destroy(): void {
    this.stopListening();
    this.port?.disconnect();
    this.port = null;
  }
}
