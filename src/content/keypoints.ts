import { ICONS } from './icons';
// Summary: "In brief" plus 4–6 bullets for skimming the whole article.
// Uses the reader's own AI key (like Explain). Each bullet jumps to the
// paragraph it comes from. Saved per article, so it costs one call.
import type { ExplainEvent } from '../shared/explain';
import { scrollBehavior } from './motion';
import { h, iconNode } from './dom';
import { aiSetup, aiStatus, openSettings } from './aisetup';
import { msg } from './msg';
import { readingBlocks } from './aids';
import { articleKey, flash } from './nav';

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

  isOpen(): boolean { return !this.el.hidden; }

  toggle(force?: boolean): void {
    const open = force ?? this.el.hidden;
    this.el.hidden = !open;
    if (!open) { this.port?.disconnect(); this.port = null; return; }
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
      const t = (b.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (t) out += `[${i + 1}] ${t}\n`;
    });
    return out.slice(0, MAX_CHARS);
  }

  // Something went wrong: say so, with a way to try again.
  private failMsg(text: string): HTMLElement {
    const m = msg('err', text, h('button', { type: 'button', class: 'lucid-link lucid-retry', onclick: () => this.generate() }, 'Try again'));
    m.classList.add('lucid-error');
    return m;
  }

  private generate(): void {
    this.port?.disconnect();
    this.list.replaceChildren(h('p', { class: 'lucid-muted' }, 'Reading the article…'));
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
        if (!p.points.length) { this.list.replaceChildren(this.failMsg("Couldn't summarize this article.")); return; }
        const entry = { ...p, at: Date.now() };
        this.render(entry, true);
        void save(entry);
      } else if (e.type === 'error') {
        // No AI ready: the short built-in AI notice. A key that stopped working: Settings.
        if (e.needsKey) void aiStatus().then(({ ready, builtIn }) => {
          if (ready) this.list.replaceChildren(msg('err', e.error, h('button', { type: 'button', class: 'lucid-link', onclick: openSettings }, 'Open Settings')));
          else this.list.replaceChildren(aiSetup(builtIn, () => this.generate()));
        });
        else this.list.replaceChildren(this.failMsg(e.error));
        port.disconnect();
        this.port = null;
      }
    });
    port.postMessage({ action: 'keypoints', selection: this.articleText(), context: '', title: this.title, url: location.href });
  }

  private render(s: Saved, done: boolean): void {
    const items = s.points.map((pt) => {
      const target = pt.para > 0 ? this.blocks[pt.para - 1] : undefined;
      return h('li', {},
        target
          ? h('button', { type: 'button', class: 'lucid-kp-point', title: 'Go to this part of the article', onclick: () => this.jump(target) }, pt.text)
          : h('span', {}, pt.text));
    });
    this.list.replaceChildren(
      ...(s.brief ? [h('p', { class: 'lucid-kp-brief' }, h('strong', {}, 'In brief: '), s.brief)] : []),
      h('ul', {}, ...items),
      ...(done ? [h('p', { class: 'lucid-kp-foot' },
        'Made by AI from this article; may miss nuance. ',
        h('button', { type: 'button', class: 'lucid-kp-redo', onclick: () => this.generate() }, 'Redo'))] : []),
    );
  }

  private jump(el: HTMLElement): void {
    if (this.jumpTo) { this.jumpTo(el); window.setTimeout(() => flash(el), 350); return; }
    const top = el.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top + this.scroller.scrollTop - 80;
    this.scroller.scrollTo({ top, behavior: scrollBehavior() });
    window.setTimeout(() => flash(el), 350);
  }

  destroy(): void {
    this.port?.disconnect();
    this.port = null;
  }
}
