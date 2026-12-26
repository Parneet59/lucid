import { loadSettings, onSettingsChanged, updateSettings } from '../shared/settings';
import { DEFAULT_CONTENT, LINK_STYLES, linkStyle, loadContent, onContentChanged, saveContent, type LinkStyle, type ReadingContent } from '../shared/reading';
import { h } from './dom';
import { ICONS } from './icons';

export interface ContentHooks {
  outlineOn: () => boolean;
  setOutline: (on: boolean) => void;
  applyContent: (c: ReadingContent) => void; // shows the change at once (it's saved too)
  removed: () => number; // sections taken out of the article
  removeSections: () => void; // closes the panel and starts Remove distractions
}

export interface ContentSection {
  el: HTMLElement;
  refresh: () => void;
  onChange: (fn: () => void) => void; // what isStandard() says may have changed
  isStandard: () => boolean;
  reset: () => () => void; // back to how Lucid comes; what it returns puts it back as it was
  destroy: () => void;
}

// Appearance's Content section (user, 2026-12-24: it was in a Reading settings panel of its own): what the article
// shows. Big cursor and Reduce motion, the rest of that panel, are in Settings under Accessibility.
export function buildContentSection(hooks: ContentHooks): ContentSection {
  const el = h('section', { class: 'lucid-ap-section lucid-ap-content', 'aria-labelledby': 'lucid-ap-content' });
  let content: ReadingContent = { ...DEFAULT_CONTENT };
  let underline = true;
  let switchAt = 0;
  let later = 0;
  let changed = () => {};

  void Promise.all([loadContent(), loadSettings()]).then(([c, s]) => { content = c; underline = s.underlineLinks; draw(); changed(); });
  // Changed in Settings, or in another tab.
  const off = [
    onSettingsChanged((s) => { if (s.underlineLinks !== underline) { underline = s.underlineLinks; soon(); changed(); } }),
    onContentChanged((c) => { if ((Object.keys(c) as (keyof ReadingContent)[]).some((k) => c[k] !== content[k])) { content = c; soon(); changed(); } }),
  ];

  const setContent = (patch: Partial<ReadingContent>) => {
    content = { ...content, ...patch };
    hooks.applyContent(content);
    void saveContent(patch);
    changed();
  };
  const setUnderline = (on: boolean) => {
    if (underline === on) return;
    underline = on;
    void updateSettings((s) => { s.underlineLinks = on; });
  };

  function iconEl(svg: string): HTMLElement {
    const icon = h('span', { class: 'lucid-ap-icon', 'aria-hidden': 'true' });
    icon.innerHTML = svg;
    return icon;
  }

  // A row with a switch. The whole row is the label, so clicking anywhere on it toggles.
  function toggleRow(k: string, icon: string, label: string, on: boolean, change: (on: boolean) => void): HTMLElement {
    const box = h('input', { type: 'checkbox', checked: on, 'data-k': k, 'data-setting': k }) as HTMLInputElement;
    box.addEventListener('change', () => { switchAt = performance.now(); change(box.checked); });
    return h('label', { class: 'lucid-ap-row lucid-rs-toggle' }, iconEl(icon), h('span', { class: 'lucid-rs-text' }, h('span', { class: 'lucid-ap-label' }, label)), box);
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
        switchAt = performance.now() + 100; // its thumb goes further than a switch's
        at(id);
        if (id !== 'hidden') setUnderline(id === 'underline'); // Hidden leaves the underline choice as it was
        setContent({ links: id !== 'hidden' });
      });
      seg.append(h('label', {}, box, h('span', {}, name)));
    }
    return h('div', { class: 'lucid-rs-links' },
      h('div', { class: 'lucid-ap-row lucid-rs-two' }, iconEl(ICONS.link),
        h('span', { class: 'lucid-rs-text' }, h('span', { class: 'lucid-ap-label', id: 'lucid-rs-links' }, 'Links'), h('span', { class: 'lucid-rs-note' }, 'Hidden shows them as plain text'))),
      seg);
  }

  // Starts Remove distractions (here rather than on the toolbar: user, 2026-12-24).
  function removeRow(): HTMLElement {
    const n = hooks.removed();
    return h('button', { type: 'button', class: 'lucid-ap-row lucid-rs-two', 'data-k': 'remove', onclick: hooks.removeSections }, iconEl(ICONS.broom),
      h('span', { class: 'lucid-rs-text' }, h('span', { class: 'lucid-ap-label' }, 'Remove distractions'), h('span', { class: 'lucid-rs-note' }, 'Click parts of the article to take them out')),
      ...(n ? [h('span', { class: 'lucid-ap-value' }, `${n} removed`)] : []));
  }

  // Keeps the keyboard on the same control.
  function draw(): void {
    window.clearTimeout(later);
    const was = ((el.getRootNode() as ShadowRoot | Document).activeElement as HTMLElement | null)?.dataset?.k;
    const inside = !!was && !!el.querySelector(`[data-k="${CSS.escape(was)}"]`);
    el.replaceChildren(
      h('h3', { id: 'lucid-ap-content' }, 'Content'),
      toggleRow('outline', ICONS.outline, 'Show outline', hooks.outlineOn(), (on) => hooks.setOutline(on)),
      toggleRow('images', ICONS.image, 'Show images', content.images, (on) => setContent({ images: on })),
      toggleRow('videos', ICONS.video, 'Show videos', content.videos, (on) => setContent({ videos: on })),
      removeRow(),
      linksRow(),
    );
    if (inside) el.querySelector<HTMLElement>(`[data-k="${CSS.escape(was)}"]`)?.focus({ preventScroll: true });
  }

  // Redrawing replaces the switches: one replaced mid-glide would snap. Right after a switch flips, it waits
  // until the thumb has arrived (user, 2026-12-13).
  function soon(): void {
    const left = switchAt + 240 - performance.now();
    window.clearTimeout(later);
    if (left > 0) later = window.setTimeout(draw, left);
    else draw();
  }

  const put = (c: ReadingContent, u: boolean) => { setUnderline(u); setContent({ ...c }); soon(); };
  draw();
  return {
    el,
    refresh: soon,
    onChange: (fn) => { changed = fn; },
    isStandard: () => underline && (Object.keys(DEFAULT_CONTENT) as (keyof ReadingContent)[]).every((k) => content[k] === DEFAULT_CONTENT[k]),
    reset: () => {
      const was = { ...content }, u = underline;
      put(DEFAULT_CONTENT, true);
      return () => put(was, u);
    },
    destroy: () => { window.clearTimeout(later); for (const f of off) f(); },
  };
}
