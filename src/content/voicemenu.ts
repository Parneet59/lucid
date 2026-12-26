// The read-aloud player's "More" menu (user, 2026-12-22): the voice, how the text is
// highlighted while it's read, and a way to add your own voice key (OpenAI or ElevenLabs,
// in Settings → Voice). Shared by Reader View's header player and the web page's player;
// these two choices no longer sit in a settings panel.
import { HIGHLIGHTS, loadVoiceSettings, saveVoiceSettings, ttsKeysSet, type VoiceHighlight } from '../shared/voices';
import { ph } from '../shared/hugeicons';
import { voiceChoices } from './voicelist';
import { h } from './dom';
import { leave } from './motion';
import { openSettings } from './settingslink';

const CSS = `
.lucid-vmenu {
  /* Lucid's slate panel colors, as in Appearance (styles.ts .lucid-t2.lucid-slate). */
  --vm-bg: oklch(1 0 0); --vm-fg: oklch(0.2795 0.0368 260.0310); --vm-muted: oklch(0.5510 0.0234 264.3637);
  --vm-border: oklch(0.8717 0.0093 258.3382); --vm-hover: oklch(0.9299 0.0334 272.7879); --vm-track: oklch(0.9670 0.0029 264.5419);
  --vm-accent: oklch(0.5106 0.2301 276.9656);
  --vm-shadow: 0 4px 8px -1px hsl(0 0% 0% / .10), 0 2px 4px -2px hsl(0 0% 0% / .10), 0 12px 28px -8px hsl(0 0% 0% / .12);
  position: fixed; z-index: 2147483647; width: 320px; max-width: calc(100vw - 16px); box-sizing: border-box; padding: 0 0 8px; border-radius: 20px; corner-shape: squircle;
  background: var(--vm-bg); color: var(--vm-fg); border: 1px solid var(--vm-border); color-scheme: light; box-shadow: var(--vm-shadow);
  font: 400 14px/1.4 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif; -webkit-font-smoothing: antialiased; text-align: left;
  transform-origin: var(--vm-origin, top right); animation: lucid-vm-in .26s cubic-bezier(.32,.72,0,1);
}
@keyframes lucid-vm-in { from { opacity: 0; transform: translateY(var(--vm-from, -8px)); } to { opacity: 1; transform: none; } }
@media (prefers-color-scheme: dark) {
  .lucid-vmenu { --vm-bg: oklch(0.2795 0.0368 260.0310); --vm-fg: oklch(0.9288 0.0126 255.5078); --vm-muted: oklch(0.7137 0.0192 261.3246);
    --vm-border: oklch(0.4461 0.0263 256.8018); --vm-hover: oklch(0.3729 0.0306 259.7328); --vm-track: oklch(0.2427 0.0381 259.9437);
    --vm-accent: oklch(0.6801 0.1583 276.9349); --vm-shadow: 0 4px 8px -1px hsl(0 0% 0% / .35), 0 2px 4px -2px hsl(0 0% 0% / .35), 0 12px 28px -8px hsl(0 0% 0% / .4); color-scheme: dark; }
}
.lucid-vmenu * { box-sizing: border-box; }
.lucid-vmenu button { all: unset; box-sizing: border-box; cursor: pointer; }
/* Header: the same as Appearance's (icon, 15px title, close, a line under it). */
.lucid-vmenu .vm-head { display: flex; align-items: center; gap: 10px; padding: 12px 12px 12px 16px; border-bottom: 1px solid var(--vm-border); }
.lucid-vmenu .vm-head .ic { display: grid; place-items: center; color: var(--vm-fg); }
.lucid-vmenu .vm-head .ic svg { width: 20px; height: 20px; }
.lucid-vmenu .vm-head strong { flex: 1; font-size: 15px; font-weight: 650; line-height: 1.3; }
.lucid-vmenu .vm-x { width: 28px; height: 28px; border-radius: 16px; corner-shape: squircle; display: grid; place-items: center; color: var(--vm-muted); }
.lucid-vmenu .vm-x:hover { background: var(--vm-hover); color: var(--vm-fg); }
.lucid-vmenu .vm-x svg { width: 18px; height: 18px; }
/* Sections: the same padding and titles as the other panels' sections. */
.lucid-vmenu section { padding: 14px 16px 12px; }
.lucid-vmenu section + section, .lucid-vmenu .vm-foot { border-top: 1px solid var(--vm-border); }
.lucid-vmenu h3 { margin: 0 0 8px; font-size: 14px; font-weight: 650; line-height: 1.3; color: var(--vm-fg); }
.lucid-vmenu .vm-list { max-height: 200px; overflow-y: auto; margin: 0 -8px; padding: 0 8px; scrollbar-width: thin; overscroll-behavior: contain; }
.lucid-vmenu .vm-voice { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 40px; padding: 8px; border-radius: 13px; corner-shape: squircle; transition: background-color .15s ease; }
.lucid-vmenu .vm-voice + .vm-voice { margin-top: 2px; }
.lucid-vmenu .vm-voice:hover { background: var(--vm-hover); }
.lucid-vmenu .vm-voice .tick { width: 16px; height: 16px; flex: none; display: grid; place-items: center; color: var(--vm-accent); opacity: 0; transform: scale(.6); transition: opacity .18s ease, transform .22s cubic-bezier(.34,1.56,.64,1); }
.lucid-vmenu .vm-voice[aria-checked="true"] .tick { opacity: 1; transform: none; }
.lucid-vmenu .vm-voice .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.lucid-vmenu .vm-voice[aria-checked="true"] .name { font-weight: 600; color: var(--vm-accent); }
.lucid-vmenu .vm-voice .note { flex: none; font-size: 12.5px; color: var(--vm-muted); }
/* Highlight while reading: a segmented control whose white thumb slides to the choice. */
.lucid-vmenu .vm-seg { position: relative; display: grid; grid-template-columns: repeat(3, 1fr); padding: 3px; border-radius: 16px; corner-shape: squircle; background: var(--vm-track); box-shadow: inset 0 0 0 1px var(--vm-border); }
.lucid-vmenu .vm-thumb { position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc((100% - 6px) / 3); border-radius: 13px; corner-shape: squircle; background: var(--vm-bg);
  box-shadow: 0 1px 2px hsl(0 0% 0% / .08), 0 0 0 1px var(--vm-border); transform: translateX(calc(var(--i, 0) * 100%));
  transition: transform .32s cubic-bezier(.32,.72,0,1); will-change: transform; }
.lucid-vmenu .vm-seg button { position: relative; z-index: 1; height: 32px; display: grid; place-items: center; border-radius: 13px; corner-shape: squircle; font-weight: 500; color: var(--vm-muted); transition: color .2s ease; }
.lucid-vmenu .vm-seg button:hover { color: var(--vm-fg); }
.lucid-vmenu .vm-seg button[aria-checked="true"] { color: var(--vm-fg); font-weight: 600; }
/* Footer: your own voice key. */
.lucid-vmenu .vm-foot { padding: 8px 8px 0; }
.lucid-vmenu .vm-key { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px; border-radius: 13px; corner-shape: squircle; transition: background-color .15s ease; }
.lucid-vmenu .vm-key:hover { background: var(--vm-hover); }
.lucid-vmenu .vm-key > svg { flex: none; width: 18px; height: 18px; color: var(--vm-accent); }
.lucid-vmenu .vm-key .t { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.lucid-vmenu .vm-key .t > span { font-weight: 500; color: var(--vm-accent); }
.lucid-vmenu .vm-key small { font-size: 12.5px; line-height: 1.35; color: var(--vm-muted); }
.lucid-vmenu .vm-loading { padding: 8px; color: var(--vm-muted); }
.lucid-vmenu :focus-visible { outline: 2px solid var(--vm-accent); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) { .lucid-vmenu, .lucid-vmenu * { animation: none !important; transition: none !important; } }
`;

let open: { el: HTMLElement; style: HTMLElement; anchor: HTMLElement; off: () => void } | null = null;

export function isVoiceMenuOpen(): boolean { return !!open; }

export function closeVoiceMenu(focusAnchor = false): void {
  if (!open) return;
  const { el, style, anchor, off } = open;
  open = null;
  off();
  leave(el, () => style.remove());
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
    const r = { width: el.offsetWidth, height: el.offsetHeight }; // its real size, not the opening animation's scaled one
    const vw = window.innerWidth, vh = window.innerHeight;
    const left = Math.max(8, Math.min(vw - r.width - 8, a.right - r.width));
    // Below the button when it fits (the header player), else above it (the page player at the bottom).
    const gap = anchor.closest('.rail') ? 16 : 6; // clear of the header's bottom line
    const top = a.bottom + gap + r.height <= vh - 8 ? a.bottom + gap : Math.max(8, a.top - 6 - r.height);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    const above = top < a.top;
    el.style.setProperty('--vm-origin', above ? 'bottom right' : 'top right');
    el.style.setProperty('--vm-from', above ? '8px' : '-8px');
  };

  // Built once; picking a voice or a highlight updates it in place, so the thumb and the tick glide.
  const list = h('div', { class: 'vm-list', role: 'radiogroup', 'aria-label': 'Voice' });
  const thumb = h('span', { class: 'vm-thumb', 'aria-hidden': 'true' });
  const seg = h('div', { class: 'vm-seg', role: 'radiogroup', 'aria-label': 'Highlight while reading' }, thumb,
    ...HIGHLIGHTS.map(([id, name]) => {
      const b = h('button', { type: 'button', role: 'radio', 'aria-checked': 'false', 'data-highlight': id }, name);
      b.addEventListener('click', () => { highlight = id; void saveVoiceSettings({ highlight: id }); paint(); });
      return b;
    }));
  const keyLabel = h('span', {}, 'Add your own voice key');
  const key = h('button', { type: 'button', class: 'vm-key', 'data-act': 'voice-key' });
  key.innerHTML = ph('key', 18);
  key.append(h('span', { class: 't' }, keyLabel, h('small', {}, 'For OpenAI or ElevenLabs voices')));
  key.addEventListener('click', () => { const back = open?.anchor; closeVoiceMenu(); openSettings('voice', back); });
  const x = h('button', { type: 'button', class: 'vm-x', 'aria-label': 'Close', title: 'Close' });
  x.innerHTML = ph('x', 18);
  x.addEventListener('click', () => closeVoiceMenu(true));
  const ic = h('span', { class: 'ic', 'aria-hidden': 'true' });
  ic.innerHTML = ph('waveform', 20);
  el.append(
    h('div', { class: 'vm-head' }, ic, h('strong', {}, 'Read aloud'), x),
    h('section', { 'aria-label': 'Voice' }, h('h3', {}, 'Voice'), list),
    h('section', { 'aria-label': 'Highlight while reading' }, h('h3', {}, 'Highlight while reading'), seg),
    h('div', { class: 'vm-foot' }, key));

  const fillVoices = () => {
    if (!voices) { list.replaceChildren(h('div', { class: 'vm-loading' }, 'Finding voices…')); return; }
    list.replaceChildren(...voices.map((v) => {
      const tick = h('span', { class: 'tick', 'aria-hidden': 'true' });
      tick.innerHTML = ph('check', 16);
      const b = h('button', { type: 'button', class: 'vm-voice', role: 'radio', 'aria-checked': 'false', 'data-voice': v.value || 'auto', title: v.note || v.name },
        tick, h('span', { class: 'name' }, v.name));
      if (v.note === 'OpenAI' || v.note === 'ElevenLabs') b.append(h('span', { class: 'note' }, v.note));
      b.addEventListener('click', () => { voice = v.value; void saveVoiceSettings({ voice: v.value }); paint(); });
      return b;
    }));
  };
  const paint = () => {
    list.querySelectorAll<HTMLElement>('.vm-voice').forEach((b) => b.setAttribute('aria-checked', String((b.dataset.voice === 'auto' ? '' : b.dataset.voice) === voice)));
    HIGHLIGHTS.forEach(([id], i) => {
      const on = id === highlight;
      seg.querySelector(`[data-highlight="${id}"]`)?.setAttribute('aria-checked', String(on));
      if (on) thumb.style.setProperty('--i', String(i));
    });
    keyLabel.textContent = hasKey ? 'Your voice keys' : 'Add your own voice key';
  };
  const render = () => { fillVoices(); paint(); place(); };

  // Clicks outside, Esc, and the window changing size close it.
  const onDown = (e: Event) => { const path = e.composedPath(); if (!path.includes(el) && !path.includes(anchor)) closeVoiceMenu(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && open) { e.stopImmediatePropagation(); e.preventDefault(); closeVoiceMenu(true); } };
  const onResize = () => closeVoiceMenu();
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);
  const onStore = (c: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && c.voice) void loadVoiceSettings().then((v) => { if (open?.el === el && (v.voice !== voice || v.highlight !== highlight)) { voice = v.voice; highlight = v.highlight; paint(); } });
  };
  chrome.storage.onChanged.addListener(onStore);
  open = { el, style, anchor, off: () => {
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    chrome.storage.onChanged.removeListener(onStore);
  } };

  render();
  void Promise.all([loadVoiceSettings(), ttsKeysSet()]).then(async ([v, keys]) => {
    voice = v.voice; highlight = v.highlight; hasKey = !!(keys.openai || keys.elevenlabs);
    if (open?.el !== el) return;
    paint();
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
