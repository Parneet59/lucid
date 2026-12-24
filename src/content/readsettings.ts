import { loadSettings, onSettingsChanged, updateSettings, type MotionChoice } from '../shared/settings';
import { LINK_STYLES, linkStyle, loadContent, onContentChanged, saveContent, type LinkStyle, type ReadingContent } from '../shared/reading';
import {
  HIGHLIGHTS, loadVoiceSettings, parseVoice, saveVoiceSettings, type VoiceHighlight,
} from '../shared/voices';
import { createSpeaker, shortName, type Speaker } from './speaker';
import { voiceChoices, type VoiceChoice } from './voicelist';
import { systemReducedMotion } from './motion';
import { h, iconNode } from './dom';
import { ICONS } from './icons';

export interface ReadingHooks {
  outlineOn: () => boolean;
  setOutline: (on: boolean) => void;
  applyContent: (c: ReadingContent) => void; // shows the change at once (it's saved too)
  openAllSettings: () => void;
  removed: () => number; // sections taken out of the article
  removeSections: () => void;
  lang: () => string;
}

type Fly = 'voice' | 'highlight';

const SAMPLE = 'This is how Lucid will read your articles aloud.';

// Reading settings, opened from the gear in reading view's header: what the
// article shows, how it's read aloud, and motion. Built like Appearance: rows,
// and a list beside the panel for the two choices with several options.
export function buildReadingSettings(hooks: ReadingHooks): {
  panel: HTMLElement; flyout: HTMLElement; refresh: () => void; setOnHide: (fn: () => void) => void; back: () => boolean;
} {
  const panel = h('div', { class: 'lucid-panel lucid-appearance lucid-reading-settings lucid-t2 lucid-slate', hidden: true, role: 'dialog', 'aria-label': 'Reading settings' });
  const flyout = h('div', { class: 'lucid-ap-fly lucid-rs-fly lucid-t2 lucid-slate', hidden: true });
  let onHide: (() => void) | undefined;
  let fly: Fly | null = null;
  let content: ReadingContent = { images: true, videos: true, links: true };
  let motion: MotionChoice = 'system';
  let underline = true;
  let bigCursor = false;
  let voice = '';
  let highlight: VoiceHighlight = 'word';
  let voices: VoiceChoice[] | null = null;
  let previewing: { value: string; speaker: Speaker } | null = null;
  let switchAt = 0;
  let later = 0;

  void Promise.all([loadContent(), loadSettings(), loadVoiceSettings()]).then(([c, s, v]) => {
    content = c; motion = s.motion; underline = s.underlineLinks; bigCursor = s.bigCursor; voice = v.voice; highlight = v.highlight;
    refresh();
  });
  onSettingsChanged((s) => { if (s.motion !== motion || s.underlineLinks !== underline || s.bigCursor !== bigCursor) { motion = s.motion; underline = s.underlineLinks; bigCursor = s.bigCursor; soon(); } });
  // Changed on the Settings page.
  onContentChanged((c) => { if ((Object.keys(c) as (keyof ReadingContent)[]).some((k) => c[k] !== content[k])) { content = c; soon(); } });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local' || !c.voice) return;
    void loadVoiceSettings().then((v) => { if (v.voice !== voice || v.highlight !== highlight) { voice = v.voice; highlight = v.highlight; refresh(); } });
  });

  const close = () => { panel.hidden = true; closeFly(false); stopPreview(); onHide?.(); };

  // ---------- the list beside the panel ----------

  const outside = (e: Event) => {
    const el = e.composedPath()[0] as Element;
    if (!fly || flyout.contains(el) || el.closest?.(`[data-k="${fly}"]`)) return;
    closeFly(false);
  };
  const openFly = (f: Fly, keyboard: boolean) => {
    if (!fly) panel.getRootNode().addEventListener('pointerdown', outside, true);
    fly = f;
    refresh();
    if (f === 'voice' && !voices) void loadVoices().then(() => { if (fly === 'voice') refresh(); });
    if (keyboard) flyout.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  };
  const closeFly = (focusRow = true) => {
    if (!fly) return;
    const was = fly;
    fly = null;
    stopPreview();
    panel.getRootNode().removeEventListener('pointerdown', outside, true);
    flyout.hidden = true;
    // Empty it only after it has faded out, so it fades with its content.
    window.setTimeout(() => { if (flyout.hidden) flyout.replaceChildren(); }, 220);
    panel.querySelectorAll('.lucid-ap-row.open').forEach((r) => { r.classList.remove('open'); r.setAttribute('aria-expanded', 'false'); });
    if (focusRow) panel.querySelector<HTMLElement>(`[data-k="${was}"]`)?.focus({ preventScroll: true });
  };
  const toggleFly = (f: Fly, e?: Event) => { if (fly === f) closeFly(); else openFly(f, !e || (e as MouseEvent).detail === 0); };
  panel.addEventListener('scroll', () => placeFly());
  flyout.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...flyout.querySelectorAll<HTMLElement>('.lucid-ap-choice')];
    const i = all.indexOf((flyout.getRootNode() as ShadowRoot).activeElement as HTMLElement);
    all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
  });

  function placeFly(): void {
    if (!fly || panel.hidden) return;
    const row = panel.querySelector<HTMLElement>(`[data-k="${fly}"]`);
    if (!row) return;
    const rr = row.getBoundingClientRect(), pr = panel.getBoundingClientRect();
    const w = flyout.offsetWidth, hgt = flyout.offsetHeight;
    let left = pr.left - w - 6, top = rr.top - 6;
    if (left < 8) { left = Math.max(8, pr.right - w - 12); top = rr.bottom + 2; }
    top = Math.max(8, Math.min(top, window.innerHeight - hgt - 8));
    flyout.style.left = `${Math.round(left)}px`;
    flyout.style.top = `${Math.round(top)}px`;
  }

  // ---------- voices ----------

  async function loadVoices(): Promise<void> {
    voices = await voiceChoices(hooks.lang(), voice);
  }

  function voiceName(): string {
    if (!voice) return 'Automatic';
    return voices?.find((v) => v.value === voice)?.name ?? shortName(parseVoice(voice).name);
  }

  function stopPreview(): void {
    previewing?.speaker.stop();
    previewing = null;
    flyout.querySelectorAll('.lucid-rs-play.on').forEach((b) => { b.classList.remove('on'); b.innerHTML = ICONS.play; b.setAttribute('aria-label', b.getAttribute('data-label') ?? 'Preview'); });
  }

  async function preview(value: string, btn: HTMLElement): Promise<void> {
    const same = previewing?.value === value;
    stopPreview();
    if (same) return;
    btn.classList.add('on');
    btn.innerHTML = ICONS.stopSq;
    btn.setAttribute('aria-label', 'Stop preview');
    try {
      const speaker = await createSpeaker(hooks.lang(), { voice: value });
      previewing = { value, speaker };
      await speaker.speak(SAMPLE);
    } catch { /* a voice that can't play just stops */ }
    if (previewing?.value === value) stopPreview();
  }

  // ---------- views ----------

  function head(): HTMLElement {
    const icon = h('span', { class: 'lucid-ap-icon', 'aria-hidden': 'true' });
    icon.innerHTML = ICONS.settings;
    return h('div', { class: 'lucid-panel-head lucid-ap-head' }, icon, h('strong', {}, 'Reading settings'),
      h('button', { type: 'button', class: 'lucid-panel-close lucid-x', 'data-k': 'close', 'aria-label': 'Close', title: 'Close (Esc)', onclick: close }, iconNode(ICONS.close)));
  }

  function iconEl(svg: string): HTMLElement {
    const el = h('span', { class: 'lucid-ap-icon', 'aria-hidden': 'true' });
    el.innerHTML = svg;
    return el;
  }

  // A row with a switch. The whole row is the label, so clicking anywhere on it toggles.
  function toggleRow(k: string, icon: string, label: string, note: string, on: boolean, change: (on: boolean) => void): HTMLElement {
    const box = h('input', { type: 'checkbox', checked: on, 'data-k': k, 'data-setting': k }) as HTMLInputElement;
    box.addEventListener('change', () => { switchAt = performance.now(); change(box.checked); });
    return h('label', { class: `lucid-ap-row lucid-rs-toggle${note ? ' lucid-rs-two' : ''}` }, iconEl(icon),
      h('span', { class: 'lucid-rs-text' }, h('span', { class: 'lucid-ap-label' }, label), ...(note ? [h('span', { class: 'lucid-rs-note' }, note)] : [])),
      box);
  }

  // Hidden, Color only or Underlined: radios, with a thumb that slides to the choice.
  function linksRow(): HTMLElement {
    const seg = h('div', { class: 'lucid-rs-seg', role: 'radiogroup', 'aria-labelledby': 'lucid-rs-links' }, h('span', { class: 'lucid-rs-thumb', 'aria-hidden': 'true' }));
    const at = (v: LinkStyle) => seg.style.setProperty('--i', String(LINK_STYLES.findIndex(([id]) => id === v)));
    const now = linkStyle(content.links, underline);
    at(now);
    for (const [id, name] of LINK_STYLES) {
      const box = h('input', { type: 'radio', name: 'lucid-links', value: id, checked: id === now, 'data-k': `links-${id}` }) as HTMLInputElement;
      box.addEventListener('change', () => {
        switchAt = performance.now();
        at(id);
        // Hidden leaves the underline choice as it was.
        if (id !== 'hidden' && underline !== (id === 'underline')) {
          underline = id === 'underline';
          void updateSettings((s) => { s.underlineLinks = id === 'underline'; });
        }
        setContent({ links: id !== 'hidden' });
      });
      seg.append(h('label', {}, box, h('span', {}, name)));
    }
    return h('div', { class: 'lucid-rs-links' },
      h('div', { class: 'lucid-ap-row lucid-rs-two' }, iconEl(ICONS.link),
        h('span', { class: 'lucid-rs-text' }, h('span', { class: 'lucid-ap-label', id: 'lucid-rs-links' }, 'Links'), h('span', { class: 'lucid-rs-note' }, 'Hidden shows them as plain text'))),
      seg);
  }

  // Starts Remove distractions and gets out of its way (here rather than on the toolbar: user, 2026-12-24).
  function removeRow(): HTMLElement {
    const n = hooks.removed();
    return h('button', { type: 'button', class: 'lucid-ap-row lucid-rs-two', 'data-k': 'remove', onclick: () => { close(); hooks.removeSections(); } }, iconEl(ICONS.broom),
      h('span', { class: 'lucid-rs-text' }, h('span', { class: 'lucid-ap-label' }, 'Remove distractions'), h('span', { class: 'lucid-rs-note' }, 'Click parts of the article to take them out')),
      ...(n ? [h('span', { class: 'lucid-ap-value' }, `${n} removed`)] : []));
  }

  function menuRow(k: Fly, icon: string, label: string, value: string): HTMLElement {
    const open = fly === k;
    const b = h('button', { type: 'button', class: `lucid-ap-row${open ? ' open' : ''}`, 'data-k': k, 'aria-haspopup': 'true', 'aria-expanded': String(open), onclick: (e: Event) => toggleFly(k, e) },
      iconEl(icon), h('span', { class: 'lucid-ap-label' }, label), h('span', { class: 'lucid-ap-value' }, value), h('span', { class: 'lucid-ap-chev', 'aria-hidden': 'true' }));
    (b.lastChild as HTMLElement).innerHTML = ICONS.chevronRight;
    return b;
  }

  function section(id: string, title: string, sub: string, ...rows: HTMLElement[]): HTMLElement {
    return h('section', { class: 'lucid-ap-section', 'aria-labelledby': id }, h('h3', { id }, title), ...(sub ? [h('p', { class: 'lucid-ap-sub' }, sub)] : []), ...rows);
  }

  const setContent = (patch: Partial<ReadingContent>) => {
    content = { ...content, ...patch };
    hooks.applyContent(content);
    void saveContent(patch);
  };

  function mainView(): Node[] {
    const reduced = motion === 'reduce' || (motion === 'system' && systemReducedMotion());
    const all = h('button', { type: 'button', class: 'lucid-link lucid-rs-all', 'data-k': 'all-settings', onclick: () => { close(); hooks.openAllSettings(); } }, 'All settings');
    return [
      head(),
      section('lucid-rs-content', 'Content', '',
        toggleRow('outline', ICONS.outline, 'Show outline', '', hooks.outlineOn(), (on) => hooks.setOutline(on)),
        toggleRow('images', ICONS.image, 'Show images', '', content.images, (on) => setContent({ images: on })),
        toggleRow('videos', ICONS.video, 'Show videos', '', content.videos, (on) => setContent({ videos: on })),
        removeRow(),
        linksRow(),
      ),
      // Voice and Voice highlighting moved to the read-aloud player's ⋯ menu (user, 2026-12-22).
      section('lucid-rs-a11y', 'Accessibility', '',
        toggleRow('cursor', ICONS.cursor, 'Big cursor', 'Larger pointer, easier to follow', bigCursor, (on) => {
          bigCursor = on;
          void updateSettings((s) => { s.bigCursor = on; });
        }),
        toggleRow('motion', ICONS.motion, 'Reduce motion', 'Turns off sliding and moving animations', reduced, (on) => {
          motion = on ? 'reduce' : 'full';
          void updateSettings((s) => { s.motion = motion; });
          soon();
        }),
      ),
      h('div', { class: 'lucid-rs-foot' }, all),
    ];
  }

  function choice(k: string, on: boolean, label: string, note: string, pick: () => void): HTMLElement {
    const tick = h('span', { class: 'lucid-ap-tick', 'aria-hidden': 'true' });
    if (on) tick.innerHTML = ICONS.check;
    return h('button', { type: 'button', role: 'radio', 'aria-checked': String(on), class: `lucid-ap-choice${on ? ' on' : ''}`, 'data-k': k, 'data-choice': k, onclick: pick },
      tick, h('span', { class: 'lucid-rs-text' }, h('span', { class: 'lucid-ap-choice-label' }, label), ...(note ? [h('span', { class: 'lucid-rs-note' }, note)] : [])));
  }

  function flyView(f: Fly): Node[] {
    if (f === 'highlight') {
      return [h('div', { class: 'lucid-ap-choices', role: 'radiogroup', 'aria-label': 'Voice highlighting' },
        ...HIGHLIGHTS.map(([id, name]) => choice(`hl-${id}`, highlight === id, name, '', () => {
          highlight = id;
          void saveVoiceSettings({ highlight: id });
          refresh();
        })))];
    }
    if (!voices) return [h('div', { class: 'lucid-rs-loading' }, 'Finding voices…')];
    return [h('div', { class: 'lucid-ap-choices', role: 'radiogroup', 'aria-label': 'Voice' }, ...voices.map((v) => {
      const pick = choice(`voice-${v.value || 'auto'}`, voice === v.value, v.name, '', () => {
        voice = v.value;
        void saveVoiceSettings({ voice: v.value });
        refresh();
      });
      const label = `Preview ${v.name}`;
      const play = h('button', { type: 'button', class: `lucid-rs-play${previewing?.value === v.value ? ' on' : ''}`, 'aria-label': label, 'data-label': label, title: 'Preview', 'data-preview': v.value || 'auto' });
      play.innerHTML = previewing?.value === v.value ? ICONS.stopSq : ICONS.play;
      play.addEventListener('click', () => void preview(v.value, play));
      return h('div', { class: 'lucid-rs-voice' }, pick, play);
    }))];
  }

  // A rebuild replaces the switches: one rebuilt mid-glide would snap. Right after a
  // switch flips, the rebuild waits until its thumb has arrived (user, 2026-12-13).
  // Redraws that follow a switch (its own save, or news from elsewhere) use soon().
  function soon(): void {
    const left = switchAt + 240 - performance.now();
    window.clearTimeout(later);
    if (left > 0) later = window.setTimeout(refresh, left);
    else refresh();
  }

  function refresh(): void {
    window.clearTimeout(later);
    const root = panel.getRootNode() as ShadowRoot | Document;
    const was = (root.activeElement as HTMLElement | null)?.dataset?.k;
    panel.replaceChildren(...mainView());
    if (fly && !panel.hidden) {
      const keepScroll = flyout.querySelector('.lucid-ap-choices')?.scrollTop ?? 0;
      flyout.replaceChildren(...flyView(fly));
      flyout.classList.toggle('lucid-rs-voices', fly === 'voice');
      flyout.hidden = false;
      const list = flyout.querySelector('.lucid-ap-choices');
      if (list) list.scrollTop = keepScroll;
      placeFly();
    } else if (fly) closeFly(false);
    const find = (k: string) => panel.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`) ?? flyout.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`);
    if (was) find(was)?.focus({ preventScroll: true });
  }

  refresh();
  return {
    panel,
    flyout,
    refresh: () => { if (!panel.hidden) soon(); else closeFly(false); },
    setOnHide: (fn) => { onHide = () => { closeFly(false); stopPreview(); fn(); }; },
    back: () => {
      if (fly && !panel.hidden) { closeFly(); return true; }
      return false;
    },
  };
}
