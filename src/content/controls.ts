import {
  COMFY_LINE, FONT_STACKS, LIMITS, THEMES, newPresetId, presetById, sameTypography, updateSettings,
  type FontFamily, type Settings, type Theme, type Typography,
} from '../shared/settings';
import { h } from './dom';
import { isRulerOn, setRuler } from './ruler';
import { RULER_LIMITS, type RulerSettings } from '../shared/settings';

export interface ControlsState {
  settings: Settings;
  presetId: string;      // preset the reader is based on
  typography: Typography; // what's on screen (may be modified from the preset)
  host: string;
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
      h('strong', {}, `Text settings · ${preset().name}${modified() ? ' (modified)' : ''}`),
      h('button', { type: 'button', class: 'lucid-panel-close lucid-x', 'aria-label': 'Close', onclick: () => { panel.hidden = true; onHide?.(); } }, '×'),
    ), ...panelContents());
  };
  let onHide: (() => void) | undefined;

  const preset = () => presetById(state.settings, state.presetId) ?? state.settings.presets[0];
  const modified = () => !sameTypography(preset().typography, state.typography);

  const setTypo = (patch: Partial<Typography>) => {
    state.typography = { ...state.typography, ...patch };
    apply(state.typography);
    refresh();
  };

  const choosePreset = (id: string) => {
    const p = presetById(state.settings, id);
    if (!p) return;
    state.presetId = id;
    state.typography = { ...p.typography };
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
    const p = preset();
    const nameInput = h('input', { type: 'text', placeholder: 'New preset name', class: 'lucid-name' });
    const siteRule = state.settings.siteRules[state.host];
    const usesForSite = siteRule?.presetId === state.presetId;

    // Presets first: one click sets everything below.
    const presets = h('div', { class: 'lucid-row lucid-preset-row' }, h('span', {}, 'Preset'),
      h('div', { class: 'lucid-presets', role: 'radiogroup', 'aria-label': 'Preset' }, ...state.settings.presets.map((x) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(x.id === p.id), class: x.id === p.id ? 'on' : '', 'data-preset-choice': x.id,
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
      h('div', { class: 'lucid-row lucid-actions' },
        h('button', {
          type: 'button', disabled: p.builtIn || !modified(),
          title: p.builtIn ? 'Built-in presets can’t be changed. Save as a new preset instead.' : '',
          onclick: async () => {
            state.settings = await updateSettings((s) => {
              const target = presetById(s, p.id);
              if (target && !target.builtIn) target.typography = { ...state.typography };
            });
            refresh();
          },
        }, `Update “${p.name}”`),
        h('button', {
          type: 'button', disabled: !modified(),
          onclick: () => choosePreset(p.id),
        }, 'Revert'),
      ),
      h('div', { class: 'lucid-row lucid-actions' },
        nameInput,
        h('button', {
          type: 'button',
          onclick: async () => {
            const name = nameInput.value.trim() || `My preset ${state.settings.presets.filter((x) => !x.builtIn).length + 1}`;
            const id = newPresetId();
            state.settings = await updateSettings((s) => { s.presets.push({ id, name, typography: { ...state.typography } }); });
            state.presetId = id;
            refresh();
          },
        }, 'Save as new'),
      ),
      h('div', { class: 'lucid-row lucid-actions' },
        h('button', {
          type: 'button', disabled: state.settings.defaultPresetId === p.id,
          onclick: async () => {
            state.settings = await updateSettings((s) => { s.defaultPresetId = p.id; });
            refresh();
          },
        }, state.settings.defaultPresetId === p.id ? 'This is your default' : `Make “${p.name}” the default`),
        p.builtIn ? null : h('button', {
          type: 'button', class: 'lucid-danger',
          onclick: async () => {
            state.settings = await updateSettings((s) => {
              s.presets = s.presets.filter((x) => x.id !== p.id);
              if (s.defaultPresetId === p.id) s.defaultPresetId = 'classic';
              for (const r of Object.values(s.siteRules)) if (r.presetId === p.id) delete r.presetId;
            });
            choosePreset(state.settings.defaultPresetId);
          },
        }, 'Delete preset'),
      ),
      h('label', { class: 'lucid-row lucid-check' },
        h('input', {
          type: 'checkbox', class: 'lucid-site-rule', checked: usesForSite,
          onchange: async (e: Event) => {
            const on = (e.target as HTMLInputElement).checked;
            state.settings = await updateSettings((s) => {
              const rule = (s.siteRules[state.host] ??= {});
              if (on) rule.presetId = state.presetId; else delete rule.presetId;
              if (!rule.presetId && !rule.autoOpen) delete s.siteRules[state.host];
            });
            refresh();
          },
        }),
        h('span', {}, `Always use “${p.name}” on ${state.host}`),
      ),
      modified() ? h('p', { class: 'lucid-note' }, 'Unsaved changes apply to this page only.') : null,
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
