import {
  COMFY_LINE, FONT_STACKS, LIMITS, THEMES, forgetTypography, presetById, sameTypography, saveTypography, updateSettings,
  type FontFamily, type SaveScope, type Settings, type Theme, type Typography,
} from '../shared/settings';
import { h } from './dom';
import { isRulerOn, setRuler } from './ruler';
import { RULER_LIMITS, type RulerSettings } from '../shared/settings';

export interface ControlsState {
  settings: Settings;
  presetId: string;      // preset last chosen (what's on screen may be adjusted from it)
  typography: Typography; // what's on screen; changes apply at once
  host: string;
  pageKey: string;        // this article, for "Save … for this page"
  source: SaveScope | null; // where the settings on screen were saved, if they were
}

// Builds the typography (Aa) panel, opened from the dock.
// `apply` pushes typography to the page; `refresh` rebuilds this UI.
export function buildControls(
  state: ControlsState,
  apply: (t: Typography) => void,
  lineChars: () => number = () => 0,
): { panel: HTMLElement; refresh: () => void; setOnHide: (fn: () => void) => void } {
  const panel = h('div', { class: 'lucid-panel', hidden: true, role: 'dialog', 'aria-label': 'Text settings' });

  const refresh = () => {
    panel.replaceChildren(h('div', { class: 'lucid-panel-head' },
      h('strong', {}, 'Text settings'),
      h('button', { type: 'button', class: 'lucid-panel-close lucid-x', 'aria-label': 'Close', onclick: () => { panel.hidden = true; onHide?.(); } }, '×'),
    ), ...panelContents());
  };
  let onHide: (() => void) | undefined;

  let asking = false;  // "Save these preferences" is asking where
  let justSaved: SaveScope | null = null;

  const setTypo = (patch: Partial<Typography>) => {
    state.typography = { ...state.typography, ...patch };
    justSaved = null;
    apply(state.typography);
    refresh();
  };

  const choosePreset = (id: string) => {
    const p = presetById(state.settings, id);
    if (!p) return;
    state.presetId = id;
    state.typography = { ...p.typography };
    justSaved = null;
    apply(state.typography);
    refresh();
  };

  function slider(label: string, key: 'fontSize' | 'lineHeight' | 'width' | 'letterSpacing' | 'wordSpacing' | 'paraSpacing', fmt: (v: number) => string, after?: () => void): HTMLElement {
    const lim = LIMITS[key];
    const out = h('output', {}, fmt(state.typography[key] ?? 1));
    const input = h('input', {
      type: 'range', min: String(lim.min), max: String(lim.max), step: String(lim.step),
      value: String(state.typography[key] ?? 1), 'data-key': key,
      oninput: (e: Event) => {
        const v = Number((e.target as HTMLInputElement).value);
        state.typography = { ...state.typography, [key]: v };
        justSaved = null;
        apply(state.typography);
        out.textContent = fmt(v);
        after?.();
      },
      onchange: () => refresh(), // update "(modified)" once the drag ends
    });
    return h('label', { class: 'lucid-row' }, h('span', {}, label), input, out);
  }

  function choice<T extends string>(label: string, current: T, options: [T, string][], set: (v: T) => void): HTMLElement {
    const group = h('div', { class: 'lucid-choices' });
    for (const [value, text] of options) {
      group.append(h('button', {
        type: 'button', class: value === current ? 'on' : '', 'aria-pressed': String(value === current),
        onclick: () => set(value),
      }, text));
    }
    return h('div', { class: 'lucid-row' }, h('span', {}, label), group);
  }

  function fontPicker(current: FontFamily): HTMLElement {
    const fonts: [FontFamily, string][] = [
      ['serif', 'Serif'], ['sans', 'Sans'], ['mono', 'Mono'], ['hyperlegible', 'Hyperlegible'], ['dyslexic', 'OpenDyslexic'],
    ];
    const sel = h('select', {
      class: 'lucid-font', onchange: (e: Event) => setTypo({ font: (e.target as HTMLSelectElement).value as FontFamily }),
    });
    for (const [v, label] of fonts) sel.append(h('option', { value: v, selected: v === current }, label));
    return h('label', { class: 'lucid-row' }, h('span', {}, 'Font'), sel);
  }

  function toggle(label: string, key: 'anchors' | 'focus', hint: string): HTMLElement {
    return h('label', { class: 'lucid-row lucid-check', title: hint },
      h('span', {}, label),
      h('input', {
        type: 'checkbox', checked: state.typography[key], 'data-key': key,
        onchange: (e: Event) => setTypo({ [key]: (e.target as HTMLInputElement).checked }),
      }),
    );
  }

  // Reading ruler: on/off per tab (also Alt+Shift+L), options remembered.
  function rulerControls(): Node[] {
    const r = state.settings.ruler;
    const setOpt = async (patch: Partial<RulerSettings>) => {
      state.settings = await updateSettings((s) => { s.ruler = { ...s.ruler, ...patch }; });
      refresh();
    };
    const on = isRulerOn();
    const rows: Node[] = [
      h('label', { class: 'lucid-row lucid-check', title: 'A soft band that guides your eye along the line. Alt+Shift+L' },
        h('span', {}, 'Line guide'),
        h('input', {
          type: 'checkbox', checked: on, class: 'lucid-ruler-toggle',
          onchange: async (e: Event) => { await setRuler((e.target as HTMLInputElement).checked); refresh(); },
        }),
      ),
    ];
    if (!on) return rows;
    rows.push(
      choice<RulerSettings['mode']>('Guide moves', r.mode, [['follow', 'With cursor'], ['fixed', 'Stays put']], (mode) => void setOpt({ mode })),
      rulerSlider('Guide height', 'height', r.height, (v) => `${v}px`, setOpt),
    );
    if (r.mode === 'fixed') rows.push(rulerSlider('Guide position', 'position', r.position, (v) => `${v}%`, setOpt));
    rows.push(h('label', { class: 'lucid-row lucid-check' },
      h('span', {}, 'Dim outside'),
      h('input', { type: 'checkbox', checked: r.dim, onchange: (e: Event) => void setOpt({ dim: (e.target as HTMLInputElement).checked }) }),
    ));
    return rows;
  }

  function rulerSlider(label: string, key: 'height' | 'position', value: number, fmt: (v: number) => string,
    setOpt: (p: Partial<RulerSettings>) => Promise<void>): HTMLElement {
    const lim = RULER_LIMITS[key];
    const out = h('output', {}, fmt(value));
    const input = h('input', {
      type: 'range', min: String(lim.min), max: String(lim.max), step: String(lim.step), value: String(value), 'data-ruler': key,
      // Save while dragging so the band resizes live; refresh only at the end.
      oninput: (e: Event) => {
        const v = Number((e.target as HTMLInputElement).value);
        out.textContent = fmt(v);
        void updateSettings((s) => { s.ruler = { ...s.ruler, [key]: v }; }).then((s) => { state.settings = s; });
      },
      onchange: () => void setOpt({}),
    });
    return h('label', { class: 'lucid-row' }, h('span', {}, label), input, out);
  }

  // Line length in characters (measured on the page), with a soft hint past ~80.
  const lineHint = h('p', { class: 'lucid-note lucid-line-hint', hidden: true }, 'Long lines can be harder to follow.');
  const syncHint = () => { lineHint.hidden = lineChars() <= COMFY_LINE; };

  function themePicker(current: Theme): HTMLElement {
    const group = h('div', { class: 'lucid-choices lucid-themes' });
    for (const [value, text] of THEMES) {
      group.append(h('button', {
        type: 'button', class: value === current ? 'on' : '', 'aria-pressed': String(value === current), 'data-theme-choice': value,
        onclick: () => setTypo({ theme: value }),
      }, text));
    }
    return h('div', { class: 'lucid-row lucid-theme-row' }, h('span', {}, 'Theme'), group);
  }

  function panelContents(): Node[] {
    const t = state.typography;
    window.setTimeout(syncHint, 0);
    const on = (x: { typography: Typography }) => sameTypography(x.typography, t);
    // 1. Choose a preset (2. adjust below; changes show at once).
    const presets = h('div', { class: 'lucid-row lucid-preset-row' }, h('span', {}, 'Preset'),
      h('div', { class: 'lucid-presets', role: 'radiogroup', 'aria-label': 'Preset' }, ...state.settings.presets.map((x) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(on(x)), class: on(x) ? 'on' : '', 'data-preset-choice': x.id,
        onclick: () => choosePreset(x.id),
      }, x.name))));
    return [
      presets,
      fontPicker(t.font),
      slider('Size', 'fontSize', (v) => `${v}px`),
      slider('Line height', 'lineHeight', (v) => v.toFixed(1)),
      slider('Line length', 'width', () => `${lineChars()} ch`, () => syncHint()),
      lineHint,
      slider('Letter spacing', 'letterSpacing', (v) => v.toFixed(2)),
      slider('Word spacing', 'wordSpacing', (v) => v.toFixed(2)),
      slider('Paragraph spacing', 'paraSpacing', (v) => `${v.toFixed(1)}×`),
      themePicker(t.theme),
      toggle('Word anchors', 'anchors', 'Bolds the start of each word to guide your eye.'),
      toggle('Paragraph focus', 'focus', 'Dims everything except the paragraph you’re reading. j / k to step.'),
      ...rulerControls(),
      h('hr'),
      ...saveArea(),
    ].filter(Boolean) as Node[];
  }

  // One action: "Save these preferences", then where: this page, this site or everywhere.
  function saveArea(): Node[] {
    const label: Record<SaveScope, string> = { page: 'this page', site: 'this site', everywhere: 'all websites' };
    const saveTo = async (scope: SaveScope) => {
      state.settings = await saveTypography(scope, state.typography, state.host, state.pageKey);
      state.source = scope;
      asking = false;
      justSaved = scope;
      refresh();
    };
    if (asking) {
      return [h('div', { class: 'lucid-save-ask', role: 'group', 'aria-label': 'Save for' },
        h('p', { class: 'lucid-save-q' }, 'Use these settings on:'),
        h('div', { class: 'lucid-save-scopes' },
          h('button', { type: 'button', 'data-save': 'page', onclick: () => void saveTo('page') }, 'This page'),
          h('button', { type: 'button', 'data-save': 'site', onclick: () => void saveTo('site') }, 'This site'),
          h('button', { type: 'button', 'data-save': 'everywhere', onclick: () => void saveTo('everywhere') }, 'Everywhere'),
        ),
        h('button', { type: 'button', class: 'lucid-link', onclick: () => { asking = false; refresh(); } }, 'Cancel'),
      )];
    }
    // "Saved for …" only while what's on screen is what was saved there.
    const savedAt = (sc: SaveScope) => sc === 'page' ? state.settings.pageTypography[state.pageKey]
      : sc === 'site' ? state.settings.siteRules[state.host]?.typography : state.settings.defaultTypography;
    const src = state.source && savedAt(state.source) && sameTypography(savedAt(state.source)!, state.typography) ? state.source : null;
    const savedLine = justSaved
      ? h('p', { class: 'lucid-note lucid-saved', role: 'status' }, `Saved for ${label[justSaved]}.`)
      : src ? h('p', { class: 'lucid-note lucid-saved' }, `Saved for ${label[src]}. `,
        h('button', { type: 'button', class: 'lucid-link', 'data-forget': src, onclick: async () => {
          state.settings = await forgetTypography(src, state.host, state.pageKey);
          state.source = null;
          refresh();
        } }, 'Stop using')) : null;
    return [
      h('button', { type: 'button', class: 'lucid-save', 'data-act': 'save-prefs', onclick: () => { asking = true; refresh(); } }, 'Save these preferences'),
      savedLine,
    ].filter(Boolean) as Node[];
  }

  refresh();
  return { panel, refresh, setOnHide: (fn: () => void) => { onHide = fn; } };
}

export function typographyVars(t: Typography): string {
  return [
    `--lucid-font: ${FONT_STACKS[t.font]}`,
    `--lucid-size: ${t.fontSize}px`,
    `--lucid-lh: ${t.lineHeight}`,
    `--lucid-width: ${t.width}px`,
    `--lucid-ls: ${t.letterSpacing}em`,
    `--lucid-ws: ${t.wordSpacing}em`,
    `--lucid-ps: ${t.paraSpacing ?? 1}em`,
  ].join('; ');
}
