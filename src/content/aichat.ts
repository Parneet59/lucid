import { ph } from '../shared/hugeicons';
// One conversation card for every AI action on a selection (Explain, Define,
// Simplify, Summarize, Translate, Ask). The first answer comes from the action;
// after it, the reader can keep asking about the same selection without
// selecting it again. Ask is the same card, starting with an empty question.
import type { AiAction, AiTurn, ExplainEvent, ExplainRequest } from '../shared/explain';
import { LANGUAGES, LANGUAGE_CODES, builtInAiName, loadTranslateTo, saveTranslateTo } from '../shared/explain';
import { h, iconNode } from './dom';
import { msg, thinking } from './msg';
import { ICONS } from './icons';
import { createSpeaker, type Speaker } from './speaker';
import { createMic, type Mic } from './dictate';
import { aiSetup, aiStatus, confirmAiOnce, openAi, type AiStatus } from './aisetup';

// The same icons as the selection toolbar's buttons.
const CARD_ICON: Partial<Record<AiAction, string>> = {
  explain: 'lightbulb', define: 'book-open-text', simplify: 'text-align-left', summarize: 'list-bullets', ask: 'chat-circle-text', translate: 'translate',
};

export const AI_LABEL: Record<AiAction, string> = {
  explain: 'Explain', define: 'Define', simplify: 'Simplify', ask: 'Ask', translate: 'Translate', summarize: 'Summarize', keypoints: 'Summary',
};

// A few next steps after the first answer, for when the reader wants more.
// The first answer stays short; going deeper is the reader's choice.
const CHIPS: Partial<Record<AiAction, string[]>> = {
  explain: ['Explain more simply', 'Go deeper', 'Give an example'],
  define: ['Use it in a sentence'],
  simplify: ['Make it even simpler'],
  summarize: ['Why does it matter?'],
  translate: ['Explain the meaning'],
};

export interface ChatHooks {
  beforeListen?: () => void; // stop any other reading aloud first
}

export interface ChatSeed {
  action: AiAction;
  text: string;      // the selection
  context: string;   // text around it
  section?: string;  // its heading
  title: string;
  url: string;
}

// Plain text with "## " labels, "- " items and **bold**, built as DOM (never HTML).
export function renderRich(raw: string): Node[] {
  const out: Node[] = [];
  let list: HTMLElement | null = null;
  const inline = (s: string): Node[] => s.split(/(\*\*[^*]+\*\*)/g).filter(Boolean)
    .map((part) => (/^\*\*[^*]+\*\*$/.test(part) ? h('strong', {}, part.slice(2, -2)) : document.createTextNode(part)));
  for (const line of raw.replace(/\r/g, '').split('\n')) {
    const t = line.trim();
    if (!t) { list = null; continue; }
    const head = /^#{1,4}\s+(.+)$/.exec(t);
    const item = /^[-*•]\s+(.+)$/.exec(t);
    if (head) { list = null; out.push(h('h4', { class: 'lucid-ai-h' }, ...inline(head[1].replace(/\*\*/g, '')))); }
    else if (item) {
      if (!list) { list = h('ul', { class: 'lucid-ai-list' }); out.push(list); }
      list.append(h('li', {}, ...inline(item[1])));
    } else { list = null; out.push(h('p', {}, ...inline(t))); }
  }
  return out;
}

export class AiChat {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private thread: HTMLElement;
  private chips: HTMLElement;
  private form: HTMLFormElement;
  private input: HTMLInputElement;
  private turns: AiTurn[] = [];
  private firstQuestion: string | undefined;
  private port: chrome.runtime.Port | null = null;
  private language: string | undefined;
  private busy = false;
  private sendBtn!: HTMLButtonElement;
  private cancel: (() => void) | null = null;
  private regen: HTMLElement | null = null; // Regenerate sits on the latest answer only

  // Send turns into Stop while an answer streams in.
  private setBusy(on: boolean): void {
    this.busy = on;
    this.el?.classList.toggle('lucid-busy', on);
    const b = this.sendBtn;
    b.dataset.state = on ? 'stop' : 'send';
    b.replaceChildren(iconNode(on ? ph('stop-fill', 16) : ph('arrow-up', 16)));
    b.setAttribute('aria-label', on ? 'Stop generating' : 'Send');
    b.title = on ? 'Stop generating' : 'Send (Enter)';
  }

  stopGenerating(): void { this.cancel?.(); }

  constructor(private seed: ChatSeed, onClose: () => void, private hooks: ChatHooks = {}) {
    const { action, text } = seed;
    const label = AI_LABEL[action];
    const icon = h('span', { class: 'lucid-card-icon', 'aria-hidden': 'true' }, iconNode(ph(CARD_ICON[action] ?? 'sparkle', 18)));
    const head = h('div', { class: 'lucid-explain-head' }, icon, h('strong', {}, label));
    const close = h('button', { type: 'button', class: 'lucid-x', 'aria-label': 'Close', title: 'Close (Esc)', onclick: onClose }, iconNode(ICONS.close));
    // Translate shows the original and the translation together; the language is one click away.
    const quote = action === 'translate'
      ? h('div', { class: 'lucid-explain-quote lucid-original' }, h('span', { class: 'lucid-quote-label' }, 'Original'), h('div', {}, text))
      : h('blockquote', { class: 'lucid-explain-quote' }, text.length > 180 ? text.slice(0, 180) + '…' : text);
    if (action === 'translate') {
      const sel = h('select', { class: 'lucid-lang', 'aria-label': 'Translate to' }) as HTMLSelectElement;
      head.append(sel);
      void loadTranslateTo().then((cur) => {
        this.language = cur;
        const list = LANGUAGES.includes(cur) ? LANGUAGES : [cur, ...LANGUAGES];
        sel.replaceChildren(...list.map((l) => new Option(l, l, false, l === cur)));
      });
      sel.addEventListener('change', () => {
        this.language = sel.value;
        void saveTranslateTo(sel.value); // remembered for next time
        this.restart();
      });
    }
    head.append(close);
    this.thread = h('div', { class: 'lucid-thread', 'aria-live': 'polite' });
    this.chips = h('div', { class: 'lucid-chips', hidden: true });
    this.input = h('input', {
      type: 'text', class: 'lucid-ask-input', 'data-keep': '', 'aria-label': action === 'ask' ? 'Your question' : 'Follow-up question',
      placeholder: action === 'ask' ? 'Ask about this text…' : 'Ask a follow-up question…',
    }) as HTMLInputElement;
    // Send, or Stop while an answer is coming in (like any chat app).
    const send = h('button', { type: 'submit', class: 'lucid-send', 'aria-label': 'Send', title: 'Send (Enter)' }, iconNode(ph('arrow-up', 16))) as HTMLButtonElement;
    this.sendBtn = send;
    this.mic = createMic(this.input, () => { this.stopListening(); this.hooks.beforeListen?.(); });
    this.form = h('form', { class: 'lucid-ask-form' }, this.input, ...(this.mic ? [this.mic.button] : []), send) as HTMLFormElement;
    // The whole box is the question box: a click beside the text goes to it too.
    this.form.addEventListener('mousedown', (e) => { if (e.target === this.form) { e.preventDefault(); this.input.focus({ preventScroll: true }); } });
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      // While busy the button is Stop; Enter in the box doesn't stop anything.
      if (this.busy) { if ((e as SubmitEvent).submitter === this.sendBtn) this.stopGenerating(); return; }
      const q = this.input.value.trim();
      if (!q || this.busy) return;
      this.mic?.cancel();
      this.input.value = '';
      this.followUp(q);
    });
    // The answer scrolls on its own; the header stays at the top and the question box at the bottom.
    this.body = h('div', { class: 'lucid-card-body' }, quote, this.thread, this.chips);
    this.el = h('div', { class: 'lucid-explain-card lucid-chat-card', role: 'dialog', 'aria-label': label }, head, this.body, this.form, ...(this.mic ? [this.mic.note] : []));
    this.el.dataset.action = action;
  }

  // Explain and the rest answer straight away; Ask waits for the question.
  // Chrome's built-in AI is used on its own when it's ready. Which AI answered is
  // said once, after its first answer (and again only when the AI changes).
  start(): void {
    void aiStatus().then((st) => {
      if (st.ready) { this.ai = st; this.begin(); return; }
      this.showSetup(st.builtIn);
    });
  }

  private ai: AiStatus | null = null;
  private mic: Mic | null = null;

  private begin(): void {
    if (this.seed.action === 'ask') { this.input.focus(); return; }
    // Translate needs the remembered language first.
    if (this.seed.action === 'translate' && !this.language) {
      void loadTranslateTo().then((l) => { this.language ??= l; this.request(); });
      return;
    }
    this.request();
  }

  // No AI ready: a short notice in the card (download Chrome's AI, or go to Settings).
  private showSetup(builtIn: Parameters<typeof aiSetup>[0], retry?: () => void): void {
    this.form.hidden = true;
    this.chips.hidden = true;
    const panel = aiSetup(builtIn, (label) => {
      panel.remove();
      this.form.hidden = false;
      // The AI is ready now; ask again so the confirmation names it.
      void aiStatus().then((st) => { this.ai = st.ready ? st : { ...st, using: label, onDevice: label === builtInAiName() }; });
      if (retry) retry(); else this.begin();
    });
    this.thread.append(panel);
  }

  focusInput(): void { this.input.focus(); }

  stop(): void {
    this.port?.disconnect();
    this.port = null;
    this.cancel = null;
    if (this.busy) this.setBusy(false);
    this.stopListening();
    this.mic?.cancel();
  }

  private restart(): void {
    this.stop();
    this.turns = [];
    this.thread.replaceChildren();
    this.chips.hidden = true;
    this.request();
  }

  private followUp(q: string): void {
    this.chips.hidden = true;
    this.thread.append(h('p', { class: 'lucid-ask-q' }, q));
    if (this.seed.action === 'ask' && this.firstQuestion === undefined) this.firstQuestion = q;
    else {
      // Keep turns alternating: a question whose answer failed is replaced,
      // and a first answer that failed still leaves a turn to answer after.
      if (this.turns.at(-1)?.role === 'user') this.turns.pop();
      if (!this.turns.length) this.turns.push({ role: 'assistant', content: '(No answer.)' });
      this.turns.push({ role: 'user', content: q });
    }
    this.request();
  }

  // Sends the conversation so far and streams the answer into a new bubble.
  private request(): void {
    this.stop();
    const answer = h('div', { class: 'lucid-explain-text' });
    this.thread.append(answer);
    const req: ExplainRequest = {
      action: this.seed.action, selection: this.seed.text, context: this.seed.context, section: this.seed.section,
      title: this.seed.title, url: this.seed.url, question: this.firstQuestion, language: this.language,
      turns: this.turns.length ? [...this.turns] : undefined,
    };
    this.stream(req, answer);
  }

  private stream(req: ExplainRequest, answer: HTMLElement): void {
    this.setBusy(true);
    this.regen?.remove(); // only the newest answer can be regenerated
    this.regen = null;
    // A quiet shimmer over the word while it works (beUI's Thinking Shimmer, in plain CSS).
    answer.replaceChildren(thinking());
    const port = chrome.runtime.connect({ name: 'lucid-explain' });
    this.port = port;
    let raw = '';
    const finish = () => {
      this.setBusy(false);
      this.cancel = null;
      port.disconnect();
      if (this.port === port) this.port = null;
    };
    const done = () => {
      this.turns.push({ role: 'assistant', content: raw });
      answer.after(this.answerTools(raw, req, answer));
      if (this.turns.length === 1 && this.ai) void confirmAiOnce(this.body, this.ai.aiKey, this.ai.using, this.ai.onDevice);
      // Suggestions only after the first answer, so the card stays calm.
      const chips = CHIPS[this.seed.action];
      if (chips && this.turns.length === 1) {
        this.chips.replaceChildren(...chips.map((c) => h('button', { type: 'button', class: 'lucid-chip', onclick: () => this.followUp(c) }, c)));
        this.chips.hidden = false;
      }
    };
    // Stop: keep what came so far (it can be regenerated); nothing yet leaves a quiet note.
    this.cancel = () => {
      if (this.port !== port) return;
      finish();
      if (!raw.trim()) { answer.replaceChildren(h('span', { class: 'lucid-stopped' }, 'Stopped')); raw = '(Stopped before answering.)'; }
      done();
    };
    port.onMessage.addListener((e: ExplainEvent) => {
      if (this.port !== port) return;
      if (e.type === 'text') {
        raw += e.text;
        answer.replaceChildren(...renderRich(raw));
        this.keepInView(answer);
      } else if (e.type === 'done') {
        finish();
        if (!raw.trim()) { this.fail(answer, req, 'No answer came back.'); return; }
        done();
      } else if (e.type === 'error') {
        finish();
        this.fail(answer, req, e.error, e.needsKey, raw);
      }
    });
    port.onDisconnect.addListener(() => {
      if (this.port !== port || !this.busy) return;
      finish();
      this.fail(answer, req, 'The connection closed before the answer finished.', false, raw);
    });
    port.postMessage(req);
  }

  // A clear error with a way forward: Retry, or Open options when a key is missing.
  // What already arrived stays above the message.
  private fail(answer: HTMLElement, req: ExplainRequest, text: string, needsKey?: boolean, partial = ''): void {
    const offline = !navigator.onLine && !needsKey;
    const box = msg('err', offline ? "You're offline. Connect to the internet and try again." : partial.trim() ? `The answer stopped partway. ${text}` : text);
    box.classList.add('lucid-error');
    const act = (el: Node) => box.append(h('span', { class: 'lucid-msg-actions' }, el));
    answer.replaceChildren(...(partial.trim() ? renderRich(partial) : []), box);
    if (needsKey) {
      // No AI ready: the short notice, then try again. A key that stopped working: Settings.
      void aiStatus().then(({ ready, builtIn }) => {
        if (ready) {
          act(h('button', { type: 'button', class: 'lucid-link', onclick: openAi }, 'Open Settings'));
          return;
        }
        answer.remove();
        this.showSetup(builtIn, () => this.request());
      });
    } else {
      act(h('button', { type: 'button', class: 'lucid-retry', onclick: () => this.stream(req, answer) }, 'Try again'));
    }
  }

  // Copy, Listen and (on the newest answer) Regenerate under each finished answer, on the right.
  private answerTools(raw: string, req: ExplainRequest, answer: HTMLElement): HTMLElement {
    const text = plain(raw);
    const iconBtn = (icon: string, label: string, act: string, fn: (b: HTMLButtonElement) => void) => {
      const b = h('button', { type: 'button', class: 'lucid-atool', 'data-act': act, 'aria-label': label, title: label }) as HTMLButtonElement;
      b.innerHTML = icon;
      b.addEventListener('click', () => fn(b));
      return b;
    };
    const copy = iconBtn(ICONS.copy, 'Copy', 'copy', (b) => {
      void copyText(text).then((ok) => {
        b.innerHTML = ok ? ICONS.check : ICONS.copy;
        b.title = ok ? 'Copied' : "Couldn't copy";
        b.setAttribute('aria-label', b.title);
        b.classList.toggle('done', ok);
        window.setTimeout(() => { b.innerHTML = ICONS.copy; b.title = 'Copy'; b.setAttribute('aria-label', 'Copy'); b.classList.remove('done'); }, 1500);
      });
    });
    const listen = iconBtn(ICONS.sound, 'Read aloud', 'listen', (b) => {
      if (this.listening?.button === b) { this.stopListening(); return; }
      void this.listen(text, b);
    });
    const regen = iconBtn(ICONS.restart, 'Regenerate', 'regenerate', () => {
      if (this.busy) return;
      this.stopListening();
      tools.remove();
      if (this.turns.at(-1)?.role === 'assistant') this.turns.pop();
      this.chips.hidden = true;
      this.stream({ ...req, turns: this.turns.length ? [...this.turns] : undefined, fresh: true }, answer);
    });
    this.regen = regen;
    const tools = h('div', { class: 'lucid-answer-tools' }, copy, listen, regen);
    return tools;
  }

  private listening: { button: HTMLButtonElement; speaker: Speaker | null; token: number } | null = null;
  private listenToken = 0;

  // Reads one answer aloud with the voice chosen in Settings (a translation in its own language).
  private async listen(text: string, b: HTMLButtonElement): Promise<void> {
    this.stopListening();
    this.hooks.beforeListen?.();
    const token = ++this.listenToken;
    this.listening = { button: b, speaker: null, token };
    this.setListenButton(b, true);
    const lang = (this.seed.action === 'translate' && this.language && LANGUAGE_CODES[this.language])
      || document.documentElement.lang || navigator.language;
    try {
      const speaker = await createSpeaker(lang);
      if (this.listenToken !== token) { speaker.stop(); return; }
      this.listening.speaker = speaker;
      await speaker.speak(text);
    } catch (err) {
      if (this.listenToken !== token) return;
      this.listening = null;
      this.setListenButton(b, false);
      // Say why instead of going quiet (no voices, a premium key that stopped working).
      const note = msg('err', (err as Error).message || "Couldn't read aloud.");
      note.classList.add('lucid-listen-err');
      b.parentElement?.after(note);
      window.setTimeout(() => note.remove(), 5000);
      return;
    }
    if (this.listenToken === token) { this.listening = null; this.setListenButton(b, false); }
  }

  stopListening(): void {
    const cur = this.listening;
    if (!cur) return;
    this.listenToken++;
    this.listening = null;
    cur.speaker?.stop();
    this.setListenButton(cur.button, false);
  }

  private setListenButton(b: HTMLButtonElement, on: boolean): void {
    b.innerHTML = on ? ICONS.stopSq : ICONS.sound;
    b.title = on ? 'Stop reading aloud' : 'Read aloud';
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('on', on);
  }

  private keepInView(el: HTMLElement): void {
    const box = this.body;
    if (box.scrollHeight <= box.clientHeight) return;
    const past = el.getBoundingClientRect().bottom + 60 - box.getBoundingClientRect().bottom;
    if (past > 0) box.scrollTop += past;
  }
}

// The answer as plain text: no ** markers, list items as lines.
function plain(raw: string): string {
  return raw.replace(/\r/g, '').split('\n')
    .map((l) => l.trim().replace(/^#{1,4}\s+/, '').replace(/^[*•]\s+/, '- ').replace(/\*\*([^*]+)\*\*/g, '$1'))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* page may block the clipboard API */ }
  const ta = h('textarea', { style: 'position:fixed;opacity:0;top:0;left:0' }) as HTMLTextAreaElement;
  ta.value = text;
  document.documentElement.append(ta); // not in <body>: it's inert while Reader View is open
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}
