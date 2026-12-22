// The read-aloud player's "More" menu (user, 2026-12-22): the voice, how the text is
// highlighted while it's read, and a way to add your own voice key (OpenAI or ElevenLabs,
// in Settings → Voice). Shared by Reader View's header player and the web page's player;
// these two choices no longer sit in Reading settings.
import { HIGHLIGHTS, loadVoiceSettings, saveVoiceSettings, ttsKeysSet, type VoiceHighlight } from '../shared/voices';
import { ph } from '../shared/hugeicons';
import { voiceChoices } from './voicelist';
import { h } from './dom';

const CSS = `
.lucid-vmenu {
  --vm-bg: #ffffff; --vm-fg: #1e293b; --vm-muted: #5d6573; --vm-border: #d1d5db; --vm-hover: #eef2ff; --vm-accent: #4f46e5; --vm-soft: #e0e7ff;
  position: fixed; z-index: 2147483647; width: 264px; box-sizing: border-box; padding: 6px; border-radius: 8px;
  background: var(--vm-bg); color: var(--vm-fg); border: 1px solid var(--vm-border); color-scheme: light;
  box-shadow: 0 12px 32px rgba(15,23,42,.16), 0 2px 6px rgba(15,23,42,.08);
  font: 400 13px/1.4 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif; -webkit-font-smoothing: antialiased; text-align: left;
  animation: lucid-vm-in .16s cubic-bezier(.22,.61,.36,1);
}
@keyframes lucid-vm-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .lucid-vmenu { animation: none; } }
@media (prefers-color-scheme: dark) {
  .lucid-vmenu { --vm-bg: #1e293b; --vm-fg: #e2e8f0; --vm-muted: #9ca3af; --vm-border: #475569; --vm-hover: #273449; --vm-accent: #a5b4fc; --vm-soft: #334155; color-scheme: dark;
    box-shadow: 0 12px 32px rgba(0,0,0,.45); }
}
.lucid-vmenu * { box-sizing: border-box; }
.lucid-vmenu h4 { margin: 6px 8px 4px; font: 600 11px/1.3 inherit; font-family: inherit; letter-spacing: .06em; text-transform: uppercase; color: var(--vm-muted); }
.lucid-vmenu .vm-list { max-height: 216px; overflow-y: auto; scrollbar-width: thin; overscroll-behavior: contain; }
.lucid-vmenu button { all: unset; box-sizing: border-box; cursor: pointer; }
.lucid-vmenu .vm-voice { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 32px; padding: 6px 8px; border-radius: 6px; }
.lucid-vmenu .vm-voice:hover { background: var(--vm-hover); }
.lucid-vmenu .vm-voice .tick { width: 16px; height: 16px; flex: none; color: var(--vm-accent); }
.lucid-vmenu .vm-voice .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lucid-vmenu .vm-voice .note { flex: none; font-size: 11.5px; color: var(--vm-muted); }
.lucid-vmenu .vm-voice[aria-checked="true"] .name { font-weight: 600; }
.lucid-vmenu .vm-seg { display: flex; gap: 2px; margin: 0 8px 4px; padding: 2px; border-radius: 6px; background: var(--vm-hover); }
.lucid-vmenu .vm-seg button { flex: 1; height: 28px; display: grid; place-items: center; border-radius: 5px; font-weight: 500; color: var(--vm-muted); }
.lucid-vmenu .vm-seg button:hover { color: var(--vm-fg); }
.lucid-vmenu .vm-seg button[aria-checked="true"] { background: var(--vm-bg); color: var(--vm-fg); box-shadow: 0 1px 2px rgba(15,23,42,.12), 0 0 0 1px var(--vm-border); }
.lucid-vmenu .vm-sep { height: 1px; margin: 6px 2px; background: var(--vm-border); }
.lucid-vmenu .vm-key { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 32px; padding: 6px 8px; border-radius: 6px; color: var(--vm-accent); font-weight: 500; }
.lucid-vmenu .vm-key:hover { background: var(--vm-hover); }
.lucid-vmenu .vm-key svg { flex: none; }
.lucid-vmenu .vm-key .t { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.lucid-vmenu .vm-key small { font-size: 11.5px; font-weight: 400; color: var(--vm-muted); }
.lucid-vmenu .vm-loading { padding: 8px; color: var(--vm-muted); }
.lucid-vmenu :focus-visible { outline: 2px solid var(--vm-accent); outline-offset: -2px; }
`;

let open: { el: HTMLElement; anchor: HTMLElement; off: () => void } | null = null;

export function isVoiceMenuOpen(): boolean { return !!open; }

export function closeVoiceMenu(focusAnchor = false): void {
  if (!open) return;
  const { el, anchor, off } = open;
  open = null;
  off();
  el.remove();
  anchor.setAttribute('aria-expanded', 'false');
  if (focusAnchor && anchor.isConnected) anchor.focus();
}

// Opens the menu beside `anchor` (or closes it, if it's open from there). `container` is
// where it goes (a shadow root's element). `lang` picks the browser voices that fit the text.
export function toggleVoiceMenu(anchor: HTMLElement, container: HTMLElement | ShadowRoot, lang: string): void {
  if (open && open.anchor === anchor) { closeVoiceMenu(); return; }
  closeVoiceMenu();
  const el = h('div', { class: 'lucid-vmenu', role: 'dialog', 'aria-label': 'Read aloud options' });
  const style = h('style', {});
  style.textContent = CSS;
  container.append(style, el);
  anchor.setAttribute('aria-expanded', 'true');

  let voice = '';
  let highlight: VoiceHighlight = 'word';
  let voices: { value: string; name: string; note: string }[] | null = null;
  let hasKey = false;

  const place = () => {
    const a = anchor.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const left = Math.max(8, Math.min(vw - r.width - 8, a.right - r.width));
    // Below the button when it fits (the header player), else above it (the page player at the bottom).
    const top = a.bottom + 6 + r.height <= vh - 8 ? a.bottom + 6 : Math.max(8, a.top - 6 - r.height);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  };

  const render = () => {
    const keep = el.querySelector('.vm-list')?.scrollTop ?? 0;
    const list = h('div', { class: 'vm-list', role: 'radiogroup', 'aria-label': 'Voice' });
    if (!voices) list.append(h('div', { class: 'vm-loading' }, 'Finding voices…'));
    else for (const v of voices) {
      const on = v.value === voice;
      const b = h('button', { type: 'button', class: 'vm-voice', role: 'radio', 'aria-checked': String(on), 'data-voice': v.value || 'auto', title: v.note || v.name },
        h('span', { class: 'tick', 'aria-hidden': 'true' }), h('span', { class: 'name' }, v.name));
      if (on) (b.firstChild as HTMLElement).innerHTML = ph('check', 16);
      if (v.note === 'OpenAI' || v.note === 'ElevenLabs') b.append(h('span', { class: 'note' }, v.note));
      b.addEventListener('click', () => { voice = v.value; void saveVoiceSettings({ voice: v.value }); render(); });
      list.append(b);
    }
    const seg = h('div', { class: 'vm-seg', role: 'radiogroup', 'aria-label': 'Highlight while reading' },
      ...HIGHLIGHTS.map(([id, name]) => {
        const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(highlight === id), 'data-highlight': id }, name);
        b.addEventListener('click', () => { highlight = id; void saveVoiceSettings({ highlight: id }); render(); });
        return b;
      }));
    const key = h('button', { type: 'button', class: 'vm-key', 'data-act': 'voice-key' });
    key.innerHTML = ph('key', 16);
    key.append(h('span', { class: 't' }, h('span', {}, hasKey ? 'Your voice keys' : 'Add your own voice key'), h('small', {}, 'For OpenAI or ElevenLabs voices')));
    key.addEventListener('click', () => { closeVoiceMenu(); void chrome.runtime.sendMessage({ type: 'lucid:openOptions', pane: 'voice' }); });
    el.replaceChildren(h('h4', {}, 'Voice'), list, h('h4', {}, 'Highlight while reading'), seg, h('div', { class: 'vm-sep' }), key);
    const l = el.querySelector('.vm-list');
    if (l) l.scrollTop = keep;
    place();
  };

  // Clicks outside, Esc, and the window changing size close it.
  const onDown = (e: Event) => { const path = e.composedPath(); if (!path.includes(el) && !path.includes(anchor)) closeVoiceMenu(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && open) { e.stopImmediatePropagation(); e.preventDefault(); closeVoiceMenu(true); } };
  const onResize = () => closeVoiceMenu();
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);
  const onStore = (c: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && c.voice) void loadVoiceSettings().then((v) => { if (open?.el === el && (v.voice !== voice || v.highlight !== highlight)) { voice = v.voice; highlight = v.highlight; render(); } });
  };
  chrome.storage.onChanged.addListener(onStore);
  open = { el, anchor, off: () => {
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    chrome.storage.onChanged.removeListener(onStore);
    style.remove();
  } };

  render();
  void Promise.all([loadVoiceSettings(), ttsKeysSet()]).then(async ([v, keys]) => {
    voice = v.voice; highlight = v.highlight; hasKey = !!(keys.openai || keys.elevenlabs);
    if (open?.el !== el) return;
    render();
    voices = await voiceChoices(lang, v.voice);
    if (open?.el !== el) return;
    render();
    // The chosen voice in view.
    const l = el.querySelector<HTMLElement>('.vm-list'), on = el.querySelector<HTMLElement>('.vm-voice[aria-checked="true"]');
    if (l && on) l.scrollTop = Math.max(0, on.offsetTop - l.offsetTop - l.clientHeight / 2 + on.offsetHeight / 2);
  });
}

// The "More" button both players use.
// `where`: the layer the menu goes in, when it isn't the button's own (it must sit above Reader View).
export function voiceMenuButton(cls: string, attrs: Record<string, string>, lang: () => string, where?: () => ShadowRoot | null | undefined): HTMLButtonElement {
  const b = h('button', { type: 'button', class: cls, 'aria-label': 'Voice and highlighting', title: 'Voice and highlighting', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', ...attrs }) as HTMLButtonElement;
  b.innerHTML = ph('dots-three', 18);
  // A player that redraws itself (the header's) hands the open menu to its new button, once the
  // new one is in place and the old one gone.
  if (open && attrs['data-dock'] && open.anchor.dataset.dock === attrs['data-dock']) {
    const was = open;
    queueMicrotask(() => {
      if (open === was && !was.anchor.isConnected && b.isConnected) { was.anchor = b; b.setAttribute('aria-expanded', 'true'); }
    });
  }
  b.addEventListener('click', () => toggleVoiceMenu(b, where?.() ?? (b.getRootNode() instanceof ShadowRoot ? b.getRootNode() as ShadowRoot : document.body), lang()));
  return b;
}
