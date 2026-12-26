// "Highlight deleted · Undo": shown after something is deleted, so one stray click
// never loses it. It has its own shadow host, so it works on the original page and
// over Reader View alike, and only the latest delete can be undone.
import { h } from './dom';
import type { HighlightStore } from './highlights';
import { leave, MOTION_CSS, watchMotion } from './motion';

const HOST_ID = 'lucid-undo-host';
const SHOW_MS = 10000; // counts only while the pointer and the keyboard are elsewhere

const CSS = `
:host { all: initial; }
.bar { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); box-sizing: border-box; max-width: calc(100vw - 32px);
  display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 16px; border-radius: 16px; corner-shape: squircle;
  background: #1e293b; color: #f8fafc; border: 1px solid #475569; box-shadow: 0 10px 30px rgba(0,0,0,.25);
  font: 500 13px/20px 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif; animation: in .2s cubic-bezier(.22,.61,.36,1); }
@keyframes in { from { opacity: 0; translate: 0 3px; } to { opacity: 1; translate: none; } }
.text { min-width: 0; overflow-wrap: anywhere; }
button { all: unset; box-sizing: border-box; flex: none; padding: 6px 10px; border-radius: 13px; corner-shape: squircle; cursor: pointer; color: #c7d2fe; font-weight: 600; }
button:hover { background: rgba(255,255,255,.12); }
button:focus-visible { outline: 2px solid #c7d2fe; outline-offset: -2px; }
button.x { padding: 6px 8px; color: #f8fafc; font-weight: 500; }
`;

let host: HTMLElement | null = null;
let timer = 0;

export function dismissUndo(): void {
  window.clearTimeout(timer);
  if (host) leave(host);
  host = null;
}

// focus: move the keyboard to Undo (the button that was pressed is gone).
export function showUndo(text: string, undo: () => void | Promise<void>, focus = false): void {
  dismissUndo();
  const own = document.createElement('div');
  host = own;
  own.id = HOST_ID;
  own.style.cssText = 'all: initial; position: fixed; inset: auto 0 0 0; height: 0; z-index: 2147483647;';
  const root = own.attachShadow({ mode: 'open' });
  watchMotion(own);
  const label = h('span', { class: 'text', role: 'status' });
  const btn = h('button', { type: 'button', 'aria-label': `Undo: ${text}`, onclick: () => { dismissUndo(); void undo(); } }, 'Undo');
  const bar = h('div', { class: 'bar' }, label, btn);
  root.append(Object.assign(document.createElement('style'), { textContent: CSS + MOTION_CSS }), bar);
  for (const type of ['keyup', 'keypress', 'mousedown', 'mouseup', 'click', 'pointerdown', 'pointerup']) own.addEventListener(type, (e) => e.stopPropagation());
  // Never over the floating toolbar: under it in the stack, and above it on screen if they'd meet.
  const dockHost = document.getElementById('lucid-dock-host');
  if (dockHost) dockHost.before(own); else document.documentElement.appendChild(own);
  const dock = dockHost?.shadowRoot?.querySelector('.dock:not(.rail)')?.getBoundingClientRect();
  const r = bar.getBoundingClientRect();
  if (dock?.width && dock.left < r.right + 8 && dock.right > r.left - 8 && dock.bottom > r.top - 8 && dock.top < r.bottom + 8) bar.style.bottom = `${Math.round(window.innerHeight - dock.top + 12)}px`;
  // Filled in once it's on the page, so screen readers announce it.
  requestAnimationFrame(() => { label.textContent = text; });
  const arm = () => {
    window.clearTimeout(timer);
    if (host === own && !bar.matches(':hover') && !root.activeElement) timer = window.setTimeout(dismissUndo, SHOW_MS);
  };
  const hold = () => window.clearTimeout(timer);
  bar.addEventListener('pointerenter', hold);
  bar.addEventListener('pointerleave', () => window.setTimeout(arm, 0));
  bar.addEventListener('focusin', hold);
  bar.addEventListener('focusout', () => window.setTimeout(arm, 0));
  if (focus) btn.focus({ preventScroll: true });
  arm();
}

// A problem that needs reading: it stays until closed (×), or until its action runs.
export function showNotice(text: string, action?: { label: string; run: () => void }): void {
  dismissUndo();
  const own = document.createElement('div');
  host = own;
  own.id = HOST_ID;
  own.style.cssText = 'all: initial; position: fixed; inset: auto 0 0 0; height: 0; z-index: 2147483647;';
  const root = own.attachShadow({ mode: 'open' });
  watchMotion(own);
  const label = h('span', { class: 'text', role: 'alert' });
  const btns: HTMLElement[] = [];
  if (action) btns.push(h('button', { type: 'button', onclick: () => { dismissUndo(); action.run(); } }, action.label));
  btns.push(h('button', { type: 'button', class: 'x', 'aria-label': 'Close', title: 'Close', onclick: dismissUndo }, '\u00d7'));
  const bar = h('div', { class: 'bar notice' }, label, ...btns);
  root.append(Object.assign(document.createElement('style'), { textContent: CSS + MOTION_CSS }), bar);
  for (const type of ['keyup', 'keypress', 'mousedown', 'mouseup', 'click', 'pointerdown', 'pointerup']) own.addEventListener(type, (e) => e.stopPropagation());
  const dockHost = document.getElementById('lucid-dock-host');
  if (dockHost) dockHost.before(own); else document.documentElement.appendChild(own);
  requestAnimationFrame(() => { label.textContent = text; });
}

export const NO_ARTICLE = "Lucid couldn't find an article here. Open the article itself, or try Reader View on its page.";

// Deletes a highlight (and its note) and offers it back.
export async function removeHighlight(store: HighlightStore, id: string, opts: { focus?: boolean; undone?: () => void } = {}): Promise<void> {
  const note = !!store.noteFor(id);
  const undo = await store.remove(id);
  if (undo) showUndo(note ? 'Highlight and note deleted' : 'Highlight deleted', async () => { await undo(); opts.undone?.(); }, opts.focus);
}
