import {
  BUILT_IN_PRESETS, FONTS, FONT_STACKS, LIMITS, saveTypography,
  type FontFamily, type SaveScope, type Settings, type Typography,
} from '../shared/settings';
import {
  BUILT_IN_THEMES, DEFAULT_APPEARANCE, THEME_ORDER, contrast, contrastVerdict, hexToHsv, hsvToHex, isHex, resolveTheme,
  type Appearance, type ColorTheme, type ThemeColors,
} from '../shared/colors';
import { h, iconNode } from './dom';
import { toneIcon } from './msg';
import { DEFAULT_ICON } from '../shared/tone';
import { ICONS } from './icons';
import { EASE, GLIDE, reducedMotion } from './motion';
import { showRow } from '../shared/rowmotion';
import { glideOnPress } from '../shared/press';
import type { Spot } from './themeswap';
import { showUndo } from './undo';
import type { ContentSection } from './contentrows';

export interface ControlsState {
  settings: Settings;
  presetId: string;      // preset the text settings started from
  typography: Typography; // what's on screen; changes apply at once
  host: string;
  pageKey: string;        // this article
  source: SaveScope | null; // where the text settings on screen are saved, if they are
}

export interface AppearanceHooks {
  get: () => Appearance;
  // Applies at once and saves. smooth: another theme, so the colors spread from `from` (or fade in).
  set: (a: Appearance, from?: Spot | null, smooth?: boolean) => void;
}

// Text size: 100% is the standard size; − and + move 10% at a time.
const BASE_SIZE = 20;
const SIZE_STEP = 10;
import { LINE_HEIGHTS, LETTER_SPACINGS, PAGE_WIDTHS } from '../shared/settings';
export { LINE_HEIGHTS, LETTER_SPACINGS, PAGE_WIDTHS };

type Fly = 'font' | 'lineHeight' | 'letterSpacing' | 'pageWidth';

// The Appearance panel, opened from the sun in reading view's header.
// Three parts that don't touch each other: Color theme (colors only), Typography (font, size,
// spacing) and Content (what the article shows). Everything applies at once and is kept.
export function buildControls(
  state: ControlsState,
  apply: (t: Typography) => void,
  look: AppearanceHooks,
  content: ContentSection,
): { panel: HTMLElement; flyout: HTMLElement; refresh: () => void; setOnHide: (fn: () => void) => void; back: () => boolean; persist: (now?: boolean) => void } {
  const panel = h('div', { class: 'lucid-panel lucid-appearance lucid-t2 lucid-slate', hidden: true, role: 'dialog', 'aria-label': 'Appearance' });
  // Font, Line height, Letter spacing and Page width open beside the panel.
  const flyout = h('div', { class: 'lucid-ap-fly lucid-t2 lucid-slate', hidden: true }); // .lucid-t2 shadcn-style component styles, .lucid-slate Clean Slate tokens
  let fly: Fly | null = null;
  let onHide: (() => void) | undefined;
  let colorPop: 'bg' | 'fg' | 'accent' | null = null; // Custom: the color whose picker is open
  let folding: HTMLElement | null = null; // Custom's colors on their way out, after another theme was picked
  let unfolding: HTMLElement | null = null; // and on their way in

  const close = () => { panel.hidden = true; closeFly(false); onHide?.(); };

  // A click outside the list and its row closes it.
  const outside = (e: Event) => {
    const el = e.composedPath()[0] as Element;
    if (!fly || flyout.contains(el) || el.closest?.(`[data-k="${fly}"]`)) return;
    if (el.closest?.('.lucid-ap-row[aria-haspopup]')) return; // that row's own list takes this one's place
    closeFly(false);
  };
  // From the keyboard, focus moves into the list; with the mouse it stays put.
  const openFly = (f: Fly, keyboard: boolean) => {
    if (!fly) panel.getRootNode().addEventListener('pointerdown', outside, true);
    const was = fly && fly !== f && !flyout.hidden ? flyout.getBoundingClientRect() : null;
    fly = f;
    refresh();
    if (was && !flyout.hidden) slideFly(was);
    if (keyboard) flyout.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  };
  const closeFly = (focusRow = true) => {
    if (!fly) return;
    const was = fly;
    fly = null;
    panel.getRootNode().removeEventListener('pointerdown', outside, true);
    flyout.hidden = true;
    // Empty it only after it has faded out, so it fades with its content.
    window.setTimeout(() => { if (flyout.hidden) { flyout.replaceChildren(); } }, 220);
    panel.querySelectorAll('.lucid-ap-row.open').forEach((r) => { r.classList.remove('open'); r.setAttribute('aria-expanded', 'false'); });
    if (focusRow) panel.querySelector<HTMLElement>(`[data-k="${was}"]`)?.focus({ preventScroll: true });
  };
  panel.addEventListener('scroll', () => placeFly());
  flyout.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const all = [...flyout.querySelectorAll<HTMLElement>('button')];
      const i = all.indexOf((flyout.getRootNode() as ShadowRoot).activeElement as HTMLElement);
      all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
    }
  });

  // One list takes another's place: it glides from the old row to the new one, resizing on the way.
  function slideFly(was: DOMRect): void {
    const now = flyout.getBoundingClientRect();
    const inner = [...flyout.children] as HTMLElement[];
    for (const el of inner) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reducedMotion() ? 150 : 240, easing: EASE });
    if (reducedMotion()) return;
    flyout.animate([
      { transform: `translate(${was.right - now.right}px, ${was.top - now.top}px)`, height: `${was.height}px`, overflow: 'clip' },
      { transform: 'none', height: `${now.height}px`, overflow: 'clip' },
    ], { duration: 280, easing: GLIDE });
  }
  // Beside the panel, level with its row; over the panel when there's no room beside it.
  function placeFly(): void {
    if (!fly || panel.hidden) return;
    const row = panel.querySelector<HTMLElement>(`[data-k="${fly}"]`);
    if (!row) return;
    const rr = row.getBoundingClientRect(), pr = panel.getBoundingClientRect();
    const w = flyout.offsetWidth, hgt = flyout.offsetHeight;
    let left = pr.left - w - 6, top = rr.top - 6;
    if (left < 8) { left = Math.max(8, pr.right - w - 12); top = rr.bottom + 2; }
    // Never above the panel's own top (the reading view's header sits above it).
    top = Math.max(Math.max(8, pr.top), Math.min(top, window.innerHeight - hgt - 8));
    flyout.style.left = `${Math.round(left)}px`;
    flyout.style.top = `${Math.round(top)}px`;
  }

  // Another theme chosen: its ring grows and its tick pops in, while the old ring fades.
  let shownTheme: string | null = null;
  function moveRing(from: string, to: string): void {
    if (reducedMotion()) return;
    const dot = (id: string) => panel.querySelector<HTMLElement>(`[data-k="theme-${CSS.escape(id)}"] .lucid-sw-dot`);
    const on = dot(to), off = dot(from);
    const ring = on ? getComputedStyle(on).boxShadow : '';
    const shut = '0 0 0 0 transparent, 0 0 0 0 transparent';
    if (on) on.animate([{ boxShadow: shut }, { boxShadow: ring }], { duration: 300, easing: GLIDE });
    if (off && ring) off.animate([{ boxShadow: ring }, { boxShadow: shut }], { duration: 200, easing: EASE });
    pop(on?.querySelector('.lucid-sw-check'));
  }
  function pop(el: Element | null | undefined): void {
    if (el && !reducedMotion()) el.animate([{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: 'cubic-bezier(.34,1.4,.64,1)' });
  }

  // Rebuilds the panel, keeping keyboard focus on the same control.
  const refresh = () => {
    const root = panel.getRootNode() as ShadowRoot | Document;
    const was = (root.activeElement as HTMLElement | null)?.dataset?.k;
    const chosen = appearance().theme;
    const seen = shownTheme !== null && !panel.hidden;
    const old = panel.querySelector<HTMLElement>('.lucid-ap-cust');
    const hadColors = !!old && old !== folding, hasColors = isOwn();
    // Leaving Custom: its colors stay until they have folded away.
    if (hasColors) folding = null;
    else if (hadColors) folding = seen ? old : null;
    if (!hasColors) { unfolding = null; colorPop = null; }
    // Content stays where it is while the rest is redrawn around it, so its switches finish their glide.
    const views = mainView(), at = views.indexOf(content.el);
    for (const el of [...panel.children]) if (el !== content.el) el.remove();
    if (content.el.parentNode !== panel) panel.append(content.el);
    content.el.before(...views.slice(0, at));
    content.el.after(...views.slice(at + 1));
    if (seen && shownTheme !== chosen) moveRing(shownTheme!, chosen);
    shownTheme = chosen;
    const now = panel.querySelector<HTMLElement>('.lucid-ap-cust');
    if (hasColors && !hadColors && seen && now) {
      unfolding = now;
      now.hidden = true;
      showRow(now, true, !reducedMotion(), () => { if (unfolding === now) unfolding = null; });
      if (reducedMotion()) now.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' });
    } else if (!hasColors && hadColors && folding) {
      const gone = folding;
      showRow(gone, false, !reducedMotion(), () => { gone.remove(); if (folding === gone) folding = null; });
    }
    if (fly && !panel.hidden) {
      flyout.replaceChildren(...flyView(fly));
      flyout.hidden = false;
      placeFly();
    } else if (fly) closeFly(false);
    const find = (k: string) => panel.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`) ?? flyout.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`);
    if (was) find(was)?.focus({ preventScroll: true });
  };

  // ---------- typography ----------

  let saveTimer = 0;
  const setTypo = (patch: Partial<Typography>, rebuild = true) => {
    state.typography = { ...state.typography, ...patch };
    apply(state.typography);
    if (rebuild) {
      const was = flyout.querySelector<HTMLElement>('.lucid-ap-choice.on')?.dataset.k;
      refresh();
      const now = flyout.querySelector<HTMLElement>('.lucid-ap-choice.on');
      if (was && now && now.dataset.k !== was) pop(now.querySelector('.lucid-ap-tick'));
    }
    persist();
  };
  // Kept where the text settings on screen came from (this page, this site), else everywhere.
  // now = save at once if a save is waiting (the reader is closing).
  const persist = (now = false) => {
    if (now && !saveTimer) return;
    window.clearTimeout(saveTimer);
    const save = async () => {
      saveTimer = 0;
      const scope = state.source ?? 'everywhere';
      state.settings = await saveTypography(scope, state.typography, state.host, state.pageKey);
      state.source = scope;
    };
    if (now) void save();
    else saveTimer = window.setTimeout(save, 300);
  };

  const pct = () => Math.round((state.typography.fontSize / BASE_SIZE) * 100);
  const sizeTo = (p: number) => Math.max(LIMITS.fontSize.min, Math.min(LIMITS.fontSize.max, Math.round((BASE_SIZE * p) / 100)));
  const nameOf = (list: [string, number][], v: number) => list.find(([, x]) => Math.abs(x - v) < 0.005)?.[0] ?? 'Custom';

  // ---------- colors ----------

  const appearance = () => look.get();
  // Custom, or a theme saved from it: its colors show under the themes.
  const isOwn = () => { const a = appearance(); return a.theme === 'draft' || a.custom.some((c) => c.id === a.theme); };
  const setLook = (a: Appearance) => { look.set(a); };
  // Another theme: the colors spread from what was clicked, and the ring and tick move to it.
  const switchLook = (a: Appearance, from?: Element | null) => {
    const r = from?.getBoundingClientRect();
    look.set(a, r?.width ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null, true);
  };
  const pickTheme = (id: string) => {
    const now = appearance();
    if (id === now.theme) return;
    // Custom starts from the colors on screen the first time, and keeps its own from then on.
    const { bg, fg, accent } = resolveTheme(now);
    const draft = now.draft ?? (id === 'draft' ? { bg, fg, accent } : undefined);
    switchLook({ ...now, theme: id, ...(draft ? { draft } : {}) }, panel.querySelector(`[data-k="theme-${CSS.escape(id)}"] .lucid-sw-dot`));
    refresh();
  };

  // Everything in this panel back to how Lucid comes: Auto colors, the standard text and all content. Saved
  // themes stay in the list, and Undo brings the whole look back.
  const standard = (): Typography => ({ ...BUILT_IN_PRESETS[0].typography });
  const isStandard = () => {
    const d = standard(), t = state.typography;
    return appearance().theme === DEFAULT_APPEARANCE.theme && content.isStandard() && (Object.keys(d) as (keyof Typography)[]).every((k) => k === 'theme' || d[k] === t[k]);
  };
  const resetAll = (e: Event) => {
    const btn = e.currentTarget as HTMLElement;
    const byKey = btn.matches(':focus-visible');
    const was = { look: appearance(), type: { ...state.typography } };
    const put = (l: Appearance, t: Typography) => { closeFly(false); switchLook(l, btn.isConnected ? btn : null); setTypo(t); };
    const contentBack = content.reset();
    put({ theme: DEFAULT_APPEARANCE.theme, custom: was.look.custom }, standard());
    showUndo('Appearance reset to default', () => {
      contentBack();
      // Themes saved or deleted since stay as they are now.
      const custom = appearance().custom;
      const there = was.look.theme === 'draft' || BUILT_IN_THEMES.some((x) => x.id === was.look.theme) || custom.some((x) => x.id === was.look.theme);
      put({ ...was.look, theme: there ? was.look.theme : DEFAULT_APPEARANCE.theme, custom }, was.type);
      if (byKey) panel.querySelector<HTMLElement>('[data-k="reset-all"]')?.focus({ preventScroll: true });
    }, byKey);
  };

  // ---------- views ----------

  function head(title: string, icon: string): HTMLElement {
    const left = h('span', { class: 'lucid-ap-icon', 'aria-hidden': 'true' });
    left.innerHTML = icon;
    return h('div', { class: 'lucid-panel-head lucid-ap-head' },
      left,
      h('strong', {}, title),
      h('button', { type: 'button', class: 'lucid-panel-close lucid-x', 'data-k': 'close', 'aria-label': 'Close', title: 'Close (Esc)', onclick: close }, iconNode(ICONS.close)),
    );
  }

  function swatch(id: string, name: string, colors: ThemeColors, active: boolean): HTMLElement {
    const dot = h('span', { class: 'lucid-sw-dot', 'aria-hidden': 'true' });
    dot.style.background = colors.bg;
    dot.style.color = colors.fg;
    // Auto: half Light, half Dark.
    if (id === 'default') { const d = BUILT_IN_THEMES.find((x) => x.id === 'dark')!; dot.style.background = `linear-gradient(135deg, ${colors.bg} 50%, ${d.bg} 50%)`; dot.classList.add('lucid-sw-auto'); }
    if (id === 'draft' && !appearance().draft) dot.classList.add('lucid-sw-new'); // not used yet: a color wheel
    dot.append(h('span', { class: 'lucid-sw-a' }, 'A')); // the theme's own text on its own background
    if (active) dot.insertAdjacentHTML('beforeend', `<span class="lucid-sw-check">${ICONS.check}</span>`);
    return h('button', {
      type: 'button', role: 'radio', class: `lucid-theme-sw${active ? ' on' : ''}`, 'aria-checked': String(active),
      'data-theme-choice': id, 'data-k': `theme-${id}`, title: name, onclick: () => pickTheme(id),
    }, dot, h('span', { class: 'lucid-sw-name' }, name));
  }

  function row(k: string, icon: string, label: string, value: string, onclick: (e: Event) => void, menu = false): HTMLElement {
    const open = menu && fly === k;
    const b = h('button', { type: 'button', class: `lucid-ap-row${open ? ' open' : ''}`, 'data-k': k, onclick, ...(menu ? { 'aria-haspopup': 'true', 'aria-expanded': String(open) } : {}) },
      h('span', { class: 'lucid-ap-icon', 'aria-hidden': 'true' }), h('span', { class: 'lucid-ap-label' }, label),
      h('span', { class: 'lucid-ap-value' }, value), h('span', { class: 'lucid-ap-chev', 'aria-hidden': 'true' }));
    (b.firstChild as HTMLElement).innerHTML = icon;
    (b.lastChild as HTMLElement).innerHTML = ICONS.chevronRight;
    return b;
  }

  function toggleFly(f: Fly, e?: Event): void {
    if (fly === f) closeFly();
    else openFly(f, !e || (e as MouseEvent).detail === 0);
  }

  function mainView(): Node[] {
    const a = appearance();
    const t = state.typography;
    const builtIn = THEME_ORDER.map(({ id, name }) => swatch(id, name, BUILT_IN_THEMES.find((x) => x.id === id)!, a.theme === id));
    const mine = a.custom.map((c) => swatch(c.id, c.name, c, a.theme === c.id));
    // Always there, last of the ten (user, 2026-12-24); picking it opens its colors underneath.
    const own = swatch('draft', 'Custom', a.draft ?? resolveTheme(a), a.theme === 'draft');
    const minus = h('button', { type: 'button', class: 'lucid-step', 'data-k': 'size-', 'data-step': 'size-', 'aria-label': 'Smaller text', disabled: t.fontSize <= LIMITS.fontSize.min, onclick: () => setTypo({ fontSize: sizeTo(pct() - SIZE_STEP) }) }, '−');
    const plus = h('button', { type: 'button', class: 'lucid-step', 'data-k': 'size+', 'data-step': 'size+', 'aria-label': 'Larger text', disabled: t.fontSize >= LIMITS.fontSize.max, onclick: () => setTypo({ fontSize: sizeTo(pct() + SIZE_STEP) }) }, '+');
    const sizeIcon = h('span', { class: 'lucid-ap-icon', 'aria-hidden': 'true' });
    sizeIcon.innerHTML = ICONS.textSize;
    return [
      head('Appearance', ICONS.sun),
      h('section', { class: 'lucid-ap-section', 'aria-labelledby': 'lucid-ap-colors' },
        h('h3', { id: 'lucid-ap-colors', class: 'lucid-ap-h-icon' }, h('span', { class: 'lucid-ap-icon', 'aria-hidden': 'true' }, iconNode(ICONS.swatch)), 'Color theme'),
        h('div', { class: 'lucid-themes-grid', role: 'radiogroup', 'aria-label': 'Color theme' }, ...builtIn, own, ...mine),
        ...(isOwn() ? [unfolding ?? h('div', { class: 'lucid-ap-cust', role: 'group', 'aria-label': 'Custom colors' }, ...colorsBody())] : folding ? [folding] : []),
      ),
      h('section', { class: 'lucid-ap-section lucid-ap-type', 'aria-label': 'Typography' },
        h('div', { class: 'lucid-ap-row lucid-ap-size' },
          sizeIcon, h('span', { class: 'lucid-ap-label', id: 'lucid-size-label' }, 'Text size'),
          h('div', { class: 'lucid-stepper', role: 'group', 'aria-label': `Text size ${pct()}%`, title: `${pct()}%` }, minus, plus),
          h('button', { type: 'button', class: 'lucid-reset', 'data-k': 'size-reset', disabled: t.fontSize === BASE_SIZE, onclick: () => setTypo({ fontSize: BASE_SIZE }) }, 'Reset'),
        ),
        row('font', ICONS.fontBox, 'Font', FONTS.find(([f]) => f === t.font)?.[1] ?? 'Serif', (e) => toggleFly('font', e), true),
        row('lineHeight', ICONS.lineHeight, 'Line height', nameOf(LINE_HEIGHTS, t.lineHeight), (e) => toggleFly('lineHeight', e), true),
        row('letterSpacing', ICONS.letterSpacing, 'Letter spacing', nameOf(LETTER_SPACINGS, t.letterSpacing), (e) => toggleFly('letterSpacing', e), true),
        row('pageWidth', ICONS.pageWidth, 'Page width', nameOf(PAGE_WIDTHS, t.width), (e) => toggleFly('pageWidth', e), true),
      ),
      content.el,
      h('div', { class: 'lucid-ap-foot' },
        h('button', { type: 'button', class: 'lucid-reset lucid-reset-all', 'data-k': 'reset-all', disabled: isStandard(), title: 'Colors, text and content go back to how Lucid comes', onclick: resetAll }, iconNode(ICONS.restart), 'Reset to default')),
    ];
  }

  // Font, Line height, Letter spacing: names (fonts in their own face) and icons, a tick on the one in use.
  function flyView(f: Fly): Node[] {
    const t = state.typography;
    const item = (k: string, label: string, on: boolean, pick: () => void, icon?: string, style?: string) => {
      const tick = h('span', { class: 'lucid-ap-tick', 'aria-hidden': 'true' });
      if (on) tick.innerHTML = ICONS.check;
      const ic = icon ? [h('span', { class: 'lucid-ap-fly-icon', 'aria-hidden': 'true' })] : [];
      if (icon) ic[0].innerHTML = icon;
      return h('button', { type: 'button', role: 'radio', 'aria-checked': String(on), class: `lucid-ap-choice${on ? ' on' : ''}`, 'data-k': k, 'data-choice': k, onclick: pick },
        tick, ...ic, h('span', { class: 'lucid-ap-choice-label', ...(style ? { style } : {}) }, label));
    };
    const LH_ICONS = [ICONS.lh1, ICONS.lh2, ICONS.lh3];
    const LS_ICONS = [ICONS.ls1, ICONS.ls2, ICONS.ls3];
    const PW_ICONS = [ICONS.pw1, ICONS.pw2, ICONS.pw3, ICONS.pw4];
    let title = '', items: HTMLElement[] = [];
    if (f === 'font') {
      title = 'Font';
      items = FONTS.map(([id, label]) => item(`font-${id}`, label, t.font === id, () => setTypo({ font: id as FontFamily }), undefined, `font-family: ${FONT_STACKS[id]}`));
    } else if (f === 'lineHeight') {
      title = 'Line height';
      items = LINE_HEIGHTS.map(([label, x], i) => item(`lh-${x}`, label, Math.abs(t.lineHeight - x) < 0.005, () => setTypo({ lineHeight: x }), LH_ICONS[i]));
    } else if (f === 'pageWidth') {
      title = 'Page width';
      items = PAGE_WIDTHS.map(([label, x], i) => item(`pw-${x}`, label, t.width === x, () => setTypo({ width: x }), PW_ICONS[i]));
    } else {
      title = 'Letter spacing';
      items = LETTER_SPACINGS.map(([label, x], i) => item(`ls-${x}`, label, Math.abs(t.letterSpacing - x) < 0.005, () => setTypo({ letterSpacing: x }), LS_ICONS[i]));
    }
    return [h('div', { class: 'lucid-ap-choices', role: 'radiogroup', 'aria-label': title }, ...items)];
  }

  // Custom: background, text and links, kept as you change them. It can also be saved under a name
  // as a theme of its own, which then shows the same colors when it's the one in use.
  function colorsBody(): Node[] {
    const a = appearance();
    const current = resolveTheme(a);
    const mine: ColorTheme | undefined = a.custom.find((c) => c.id === a.theme);
    const colors: ThemeColors = { bg: current.bg, fg: current.fg, accent: current.accent };
    const verdictBox = h('div', { class: 'lucid-ap-verdict' });
    const showVerdict = (c: ThemeColors) => {
      verdictBox.replaceChildren(...contrastVerdict(c).map((v) => h('p', { class: `lucid-tone-${v.tone}`, 'data-tone': v.tone, role: 'status' }, toneIcon(DEFAULT_ICON[v.tone]), h('span', {}, v.text))));
    };
    showVerdict(colors);

    let pending = 0;
    const change = (key: keyof ThemeColors, value: string, rebuild: boolean) => {
      if (!isHex(value)) return;
      colors[key] = value.toLowerCase();
      showVerdict(colors);
      const now = appearance();
      if (mine) {
        setLook({ ...now, custom: now.custom.map((c) => (c.id === mine.id ? { ...c, ...colors } : c)) });
      } else {
        setLook({ ...now, theme: 'draft', draft: { ...colors } });
      }
      window.clearTimeout(pending);
      if (rebuild) pending = window.setTimeout(() => refresh(), 0);
    };

    // One compact row per color: swatch, name, color code, and a button that opens
    // suggested colors with an exact color picker underneath.
    const SUGGESTED: Record<keyof ThemeColors, [string, string][]> = {
      bg: [['#ffffff', 'White'], ['#f5f5f4', 'Off-white'], ['#fef3c7', 'Soft yellow'], ['#fee2e2', 'Soft pink'], ['#dcfce7', 'Soft green'], ['#dbeafe', 'Soft blue'], ['#ede9fe', 'Soft lavender'], ['#111827', 'Night']],
      fg: [['#111111', 'Black'], ['#1f2937', 'Charcoal'], ['#374151', 'Dark gray'], ['#1e3a8a', 'Navy'], ['#14532d', 'Dark green'], ['#7c2d12', 'Brown'], ['#4c1d95', 'Purple'], ['#e5e7eb', 'Light gray']],
      accent: [['#4f46e5', 'Indigo'], ['#2563eb', 'Blue'], ['#0f766e', 'Teal'], ['#15803d', 'Green'], ['#c2410c', 'Orange'], ['#b91c1c', 'Red'], ['#be185d', 'Pink'], ['#7c3aed', 'Violet']],
    };
    const closePop = (key: keyof ThemeColors, focus = true) => closeColorPop(key, focus);
    const colorRow = (key: keyof ThemeColors, label: string): Node[] => {
      const id = `lucid-c-${key}`;
      const open = colorPop === key;
      // The color code, then a swatch that opens the picker.
      const chip = h('button', { type: 'button', class: `lucid-cchip${open ? ' open' : ''}`, 'data-k': `cpop-${key}`, 'aria-expanded': String(open), 'aria-controls': `lucid-cpop-${key}`,
        'aria-label': `${label} color, ${colors[key]}. Open picker`, title: 'Open color picker', onclick: () => {
          if (open) { closePop(key); return; }
          colorPop = key; refresh();
          const pop = findEl(`#lucid-cpop-${key}`);
          if (pop?.parentElement) { keepInView(pop.parentElement); animateBox(pop.parentElement, true); }
          pop?.querySelector<HTMLElement>('.lucid-sv')?.focus({ preventScroll: true });
        } });
      chip.style.setProperty('--c', colors[key]);
      const hex = h('input', { type: 'text', id, class: 'lucid-hex', value: colors[key].replace('#', ''), 'data-k': `hex-${key}`, maxlength: 7, spellcheck: false, autocomplete: 'off', 'aria-label': `${label} color code` }) as HTMLInputElement;
      let sync: (v: string) => void = () => {};
      const set = (v: string) => { chip.style.setProperty('--c', v); hex.value = v.replace('#', ''); change(key, v, false); sync(v); };
      hex.addEventListener('input', () => {
        if (hex.value.startsWith('#')) hex.value = hex.value.slice(1);
        const v = `#${hex.value.trim()}`;
        hex.classList.toggle('bad', !isHex(v));
        hex.setAttribute('aria-invalid', String(!isHex(v)));
        if (isHex(v)) { chip.style.setProperty('--c', v); change(key, v, false); sync(v.toLowerCase()); }
      });
      hex.addEventListener('blur', () => { hex.value = colors[key].replace('#', ''); hex.classList.remove('bad'); hex.removeAttribute('aria-invalid'); });
      const row = h('div', { class: `lucid-crow${open ? ' open' : ''}` }, h('label', { for: id }, label), h('div', { class: 'lucid-cfield', 'data-cfield': key }, hex, chip));
      if (!open) return [row];

      // Picker: saturation/brightness area and a hue slider, then suggested colors.
      let [hh, ss, vv] = hexToHsv(colors[key]);
      const sv = h('div', { class: 'lucid-sv', tabindex: '0', role: 'slider', 'aria-label': `${label}: saturation and brightness`, 'aria-valuetext': colors[key] });
      const svThumb = h('span', { class: 'lucid-sv-thumb' });
      sv.append(svThumb);
      const hue = h('input', { type: 'range', class: 'lucid-hue', min: '0', max: '359', step: '1', value: String(Math.round(hh)), 'aria-label': `${label}: hue`, 'data-k': `hue-${key}` }) as HTMLInputElement;
      const paint = () => {
        sv.style.setProperty('--h', String(hh));
        svThumb.style.left = `${ss * 100}%`; svThumb.style.top = `${(1 - vv) * 100}%`;
        hue.style.setProperty('--h', String(hh));
      };
      const fromPicker = () => { const v = hsvToHex(hh, ss, vv); sv.setAttribute('aria-valuetext', v); svThumb.style.background = v; chip.style.setProperty('--c', v); hex.value = v.replace('#', ''); change(key, v, false); markSuggested(v); };
      sync = (v) => { [hh, ss, vv] = hexToHsv(v); hue.value = String(Math.round(hh)); svThumb.style.background = v; sv.setAttribute('aria-valuetext', v); paint(); markSuggested(v); };
      const moveTo = (e: PointerEvent) => {
        const r = sv.getBoundingClientRect();
        ss = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        vv = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
        paint(); fromPicker();
      };
      glideOnPress(sv, sv); // before the handlers below, so the knob is ready to glide
      sv.addEventListener('pointerdown', (e) => { sv.setPointerCapture(e.pointerId); moveTo(e); });
      sv.addEventListener('pointermove', (e) => { if (sv.hasPointerCapture(e.pointerId)) moveTo(e); });
      sv.addEventListener('keydown', (e) => {
        const d = e.shiftKey ? 0.1 : 0.02;
        if (e.key === 'ArrowLeft') ss = Math.max(0, ss - d); else if (e.key === 'ArrowRight') ss = Math.min(1, ss + d);
        else if (e.key === 'ArrowUp') vv = Math.min(1, vv + d); else if (e.key === 'ArrowDown') vv = Math.max(0, vv - d);
        else return;
        e.preventDefault(); e.stopPropagation(); paint(); fromPicker();
      });
      hue.addEventListener('input', () => { hh = Number(hue.value); paint(); fromPicker(); });
      hue.addEventListener('keydown', (e) => { if (e.key.startsWith('Arrow')) e.stopPropagation(); });
      svThumb.style.background = colors[key];
      paint();

      const sw: HTMLElement[] = SUGGESTED[key].map(([c, name]) => {
        const b = h('button', { type: 'button', role: 'radio', 'aria-checked': 'false', tabindex: '-1', class: 'lucid-cs', 'data-k': `sw-${key}-${c}`, 'data-c': c, title: name, 'aria-label': name,
          onclick: () => { set(c); closePop(key); } });
        b.style.background = c;
        b.style.color = (() => { const n = parseInt(c.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.6 ? '#111827' : '#ffffff'; })();
        return b;
      });
      function markSuggested(v: string): void {
        let any = false;
        for (const b of sw) {
          const on = b.dataset.c === v.toLowerCase();
          any ||= on;
          b.setAttribute('aria-checked', String(on)); b.classList.toggle('on', on); b.tabIndex = on ? 0 : -1;
          b.innerHTML = on ? ICONS.check : '';
        }
        if (!any) sw[0].tabIndex = 0;
      }
      markSuggested(colors[key]);
      const group = h('div', { class: 'lucid-cs-row', role: 'radiogroup', 'aria-label': `Suggested ${label.toLowerCase()} colors` }, ...sw);
      group.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault(); e.stopPropagation();
        const i = sw.indexOf((group.getRootNode() as ShadowRoot).activeElement as HTMLElement);
        sw[(i + step + sw.length) % sw.length].focus();
      });
      const x = h('button', { type: 'button', class: 'lucid-cpop-x', 'data-k': `cpop-x-${key}`, 'aria-label': 'Close color picker', title: 'Close', onclick: () => closePop(key) });
      x.append(iconNode(ICONS.close));
      const pop = h('div', { class: 'lucid-cpop', id: `lucid-cpop-${key}`, role: 'group', 'aria-label': `${label} color picker` },
        h('div', { class: 'lucid-cpop-head' }, x), sv, hue,
        h('div', { class: 'lucid-cpop-sugg' }, group));
      pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(key); } });
      return [row, h('div', { class: 'lucid-cpop-wrap' }, pop)];
    };

    const nameInput = h('input', { type: 'text', class: 'lucid-input lucid-theme-name', 'data-k': 'theme-name', 'aria-label': 'Theme name', maxlength: 40, value: mine?.name ?? '', placeholder: 'Name this theme', 'data-keep': '', 'data-initial': mine?.name ?? '' }) as HTMLInputElement;
    let footer: Node[];
    if (mine) {
      const rename = () => {
        const name = nameInput.value.trim();
        if (!name || name === mine.name) { nameInput.value = mine.name; return; }
        const now = appearance();
        setLook({ ...now, custom: now.custom.map((c) => (c.id === mine.id ? { ...c, name } : c)) });
        refresh();
      };
      nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); rename(); } });
      nameInput.addEventListener('change', rename);
      footer = [
        h('div', { class: 'lucid-ap-save' }, nameInput),
        h('button', { type: 'button', class: 'lucid-link lucid-danger', 'data-k': 'delete-theme', onclick: (e: Event) => {
          const byKey = (e.currentTarget as Element).matches(':focus-visible');
          const now = appearance();
          const at = now.custom.findIndex((c) => c.id === mine.id);
          const gone = now.custom[at];
          switchLook({ ...now, theme: 'default', custom: now.custom.filter((c) => c.id !== mine.id) });
          refresh();
          showUndo(`Theme “${gone.name}” deleted`, () => {
            const cur = appearance();
            // Back in its place, and in use again unless another theme was picked meanwhile.
            switchLook({ ...cur, theme: cur.theme === 'default' ? gone.id : cur.theme, custom: [...cur.custom.slice(0, at), gone, ...cur.custom.slice(at)] });
            refresh();
            if (byKey) panel.querySelector<HTMLElement>(`[data-k="theme-${CSS.escape(appearance().theme)}"]`)?.focus({ preventScroll: true });
          }, byKey);
        } }, 'Delete this theme'),
      ];
    } else if (a.theme === 'draft') {
      const save = () => {
        const name = nameInput.value.trim() || 'My theme';
        const now = appearance();
        const id = `c${Date.now().toString(36)}`;
        setLook({ theme: id, custom: [...now.custom, { id, name, ...colors }] });
        refresh();
      };
      nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
      footer = [
        h('div', { class: 'lucid-ap-save' }, nameInput,
          h('button', { type: 'button', class: 'lucid-save', 'data-k': 'save-theme', 'data-act': 'save-theme', onclick: save }, 'Save theme')),
      ];
    } else {
      footer = [];
    }

    return [
      h('div', { class: 'lucid-ap-colors' }, ...colorRow('bg', 'Background'), ...colorRow('fg', 'Text'), ...colorRow('accent', 'Links')),
      verdictBox,
      ...footer,
    ];
  }

  // Custom: the picker slides open and closed. It closes from its swatch,
  // Esc, picking a suggested color, or a click anywhere outside it.
  function findEl(sel: string): HTMLElement | null { return panel.querySelector<HTMLElement>(sel); }
  function animateBox(el: HTMLElement, open: boolean, done?: () => void): void {
    if (typeof el.animate !== 'function') { done?.(); return; }
    if (reducedMotion()) {
      // Reduce motion: no height change, only a quick fade.
      const fade = el.animate(open ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease-out', fill: open ? 'none' : 'forwards' });
      fade.finished.then(() => done?.(), () => done?.());
      return;
    }
    // el wraps the picker, so only the wrapper's height moves and the picker keeps its layout.
    const full = { height: `${el.offsetHeight}px`, opacity: 1 };
    const none = { height: '0px', opacity: 0 };
    el.style.overflow = 'hidden';
    const anim = el.animate(open ? [none, full] : [full, none], { duration: open ? 280 : 200, easing: 'cubic-bezier(.32,.72,0,1)', fill: open ? 'none' : 'forwards' });
    anim.finished.then(() => { el.style.overflow = ''; done?.(); }, () => done?.());
  }
  // A picker about to open past the panel's bottom edge: the panel scrolls along, its row staying in view.
  function keepInView(el: HTMLElement): void {
    const pr = panel.getBoundingClientRect(), row = el.previousElementSibling?.getBoundingClientRect();
    const over = el.getBoundingClientRect().bottom + 12 - pr.bottom;
    const room = row ? row.top - pr.top - (panel.querySelector<HTMLElement>('.lucid-ap-head')?.offsetHeight ?? 0) - 8 : over;
    const by = Math.min(over, room);
    if (by <= 0) return;
    const to = panel.scrollTop + by;
    if (reducedMotion()) { panel.scrollTop = to; return; }
    // In step with the picker, whose height grows meanwhile (a smooth scrollBy would stop at the old end).
    const t0 = performance.now(), start = panel.scrollTop;
    const step = () => {
      const t = Math.min(1, (performance.now() - t0) / 280);
      panel.scrollTop = start + (to - start) * (1 - (1 - t) ** 3);
      if (t < 1 && el.isConnected) requestAnimationFrame(step); else if (el.isConnected) panel.scrollTop = to;
    };
    requestAnimationFrame(step);
  }
  function closeColorPop(key: 'bg' | 'fg' | 'accent', focus: boolean): void {
    const finish = () => {
      if (colorPop !== key) return;
      colorPop = null;
      refresh();
      if (focus) findEl(`[data-k="cpop-${key}"]`)?.focus({ preventScroll: true });
    };
    const pop = findEl(`#lucid-cpop-${key}`);
    if (!pop) { finish(); return; }
    pop.style.pointerEvents = 'none';
    findEl(`[data-k="cpop-${key}"]`)?.setAttribute('aria-expanded', 'false');
    findEl(`[data-cfield="${key}"]`)?.closest('.lucid-crow')?.classList.remove('open');
    if (focus) findEl(`[data-k="cpop-${key}"]`)?.focus({ preventScroll: true });
    animateBox(pop.parentElement ?? pop, false, finish);
  }
  document.addEventListener('pointerdown', (e) => {
    if (!colorPop || panel.hidden) return;
    const k = colorPop;
    const inside = e.composedPath().some((n) => n instanceof HTMLElement && (n.classList.contains('lucid-cpop') || n.dataset.cfield === k));
    if (!inside) closeColorPop(k, false);
  }, true);

  content.onChange(() => { const b = findEl('[data-k="reset-all"]') as HTMLButtonElement | null; if (b) b.disabled = isStandard(); });
  refresh();
  return {
    panel,
    flyout,
    refresh: () => { refresh(); content.refresh(); },
    setOnHide: (fn: () => void) => { onHide = fn; },
    // Esc: from a list back to the main view (true), or nothing to step back from (false).
    back: () => {
      if (colorPop && !panel.hidden) { closeColorPop(colorPop, true); return true; }
      if (fly && !panel.hidden) { closeFly(); return true; }
      closeFly(false);
      return false;
    },
    persist,
  };
}

export function typographyVars(t: Typography): string {
  return [
    `--lucid-font: ${FONT_STACKS[t.font] ?? FONT_STACKS.serif}`,
    `--lucid-size: ${t.fontSize}px`,
    `--lucid-lh: ${t.lineHeight}`,
    `--lucid-width: ${t.width > 0 ? `${t.width}ch` : 'none'}`,
    `--lucid-ls: ${t.letterSpacing}em`,
    `--lucid-ws: ${t.wordSpacing}em`,
    `--lucid-ps: ${t.paraSpacing ?? 1}em`,
  ].join('; ');
}
