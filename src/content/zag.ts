// Small bindings from Zag.js state machines to Lucid's own plain-DOM controls.
// Zag supplies the behaviour (keyboard, focus, ARIA); Lucid keeps its own markup
// and styles. Each control returns its element and a destroy() that stops the
// machine, so a panel can redraw without leaking listeners.
// Pilot: used by the Reading guide panel only (see dock.ts).
import * as zSwitch from '@zag-js/switch';
import * as zRadio from '@zag-js/radio-group';
import * as zSlider from '@zag-js/slider';
import { VanillaMachine, normalizeProps, spreadProps } from '@zag-js/vanilla';
import { h } from './dom';

export interface Control { el: HTMLElement; destroy: () => void }

type Root = () => ShadowRoot | Document;

// Runs a machine and re-applies its props to our elements whenever it changes.
function bind<M extends VanillaMachine<any>>(service: M, apply: () => void): () => void {
  service.start();
  apply();
  const unsub = service.subscribe(apply);
  return () => { unsub(); service.stop(); };
}

// A switch: the whole row is its label, so clicking the words toggles it too.
// The real control is a native checkbox (role="switch") the keyboard can reach.
export function switchRow(id: string, label: string, checked: boolean, root: Root, change: (on: boolean) => void): Control {
  const text = h('span', {});
  text.textContent = label;
  const input = h('input', {}) as HTMLInputElement;
  const thumb = h('span', { class: 'z-thumb' });
  const control = h('span', { class: 'z-switch' }, thumb);
  const row = h('label', { class: 'row z-row', 'data-ctl': id }, text, input, control);
  const service = new VanillaMachine(zSwitch.machine, {
    id, getRootNode: root, defaultChecked: checked,
    onCheckedChange: (d) => change(d.checked),
  });
  const destroy = bind(service, () => {
    const api = zSwitch.connect(service.service, normalizeProps);
    spreadProps(row, api.getRootProps(), id);
    spreadProps(text, api.getLabelProps(), id);
    spreadProps(input, api.getHiddenInputProps(), id);
    spreadProps(control, api.getControlProps(), id);
    spreadProps(thumb, api.getThumbProps(), id);
  });
  input.setAttribute('role', 'switch'); // Zag leaves it a plain checkbox
  return { el: row, destroy };
}

// A segmented choice (Line | Focus) or a row of colour swatches: one tab stop,
// arrow keys move between options, like native radio buttons.
export function radioGroup<T extends string>(
  id: string, label: string, options: { value: T; text?: string; title?: string; css?: Record<string, string> }[],
  value: T, root: Root, pick: (v: T) => void, cls: string, itemCls: string,
): Control {
  const group = h('div', { class: cls, 'data-ctl': id });
  const items = options.map((o) => {
    const input = h('input', {}) as HTMLInputElement;
    const ctl = h('span', { class: 'z-item-ctl' });
    const txt = h('span', { class: 'z-item-text' });
    if (o.text) txt.textContent = o.text;
    const item = h('label', { class: itemCls, title: o.title }, input, ctl, txt);
    for (const [k, v] of Object.entries(o.css ?? {})) item.style.setProperty(k, v);
    return { o, item, input, ctl, txt };
  });
  group.append(...items.map((i) => i.item));
  const service = new VanillaMachine(zRadio.machine, {
    id, getRootNode: root, defaultValue: value, orientation: 'horizontal',
    onValueChange: (d) => { if (d.value) pick(d.value as T); },
  });
  const destroy = bind(service, () => {
    const api = zRadio.connect(service.service, normalizeProps);
    spreadProps(group, api.getRootProps(), id);
    for (const { o, item, input, ctl, txt } of items) {
      spreadProps(item, api.getItemProps({ value: o.value }), id);
      spreadProps(input, api.getItemHiddenInputProps({ value: o.value }), id);
      spreadProps(ctl, api.getItemControlProps({ value: o.value }), id);
      spreadProps(txt, api.getItemTextProps({ value: o.value }), id);
      item.classList.toggle('on', api.value === o.value); // Lucid's own "selected" style
    }
  });
  group.setAttribute('aria-label', label);
  // Swatches have no visible words: name each radio for screen readers.
  for (const { o, input } of items) if (!o.text) input.setAttribute('aria-label', o.title ?? o.value);
  return { el: group, destroy };
}

// A slider with the value shown beside it ("56px").
export function slider(
  id: string, label: string, lim: { min: number; max: number; step: number }, value: number, unit: string,
  root: Root, change: (v: number) => void,
): Control {
  const out = h('output', {});
  const range = h('div', { class: 'z-range' });
  const track = h('div', { class: 'z-track' }, range);
  const input = h('input', {}) as HTMLInputElement;
  const thumb = h('div', { class: 'z-thumb' }, input);
  const control = h('div', { class: 'z-control' }, track, thumb);
  const box = h('div', { class: 'z-slider', 'data-ctl': id }, control);
  const service = new VanillaMachine(zSlider.machine, {
    id, getRootNode: root, defaultValue: [value], min: lim.min, max: lim.max, step: lim.step,
    thumbAlignment: 'contain', thumbSize: { width: 16, height: 16 },
    'aria-label': [label],
    getAriaValueText: (d) => `${d.value}${unit === '%' ? ' percent' : unit === 'px' ? ' pixels' : unit}`,
    onValueChange: (d) => { out.textContent = `${d.value[0]}${unit}`; change(d.value[0]); },
  });
  const destroy = bind(service, () => {
    const api = zSlider.connect(service.service, normalizeProps);
    spreadProps(box, api.getRootProps(), id);
    spreadProps(control, api.getControlProps(), id);
    spreadProps(track, api.getTrackProps(), id);
    spreadProps(range, api.getRangeProps(), id);
    spreadProps(thumb, api.getThumbProps({ index: 0 }), id);
    spreadProps(input, api.getHiddenInputProps({ index: 0 }), id);
    spreadProps(out, api.getValueTextProps(), id);
    out.textContent = `${api.value[0]}${unit}`;
  });
  const wrap = h('span', { class: 'z-slider-wrap' }, box, out);
  return { el: wrap, destroy };
}

// Styles for the controls above, matching the look the panel had with native inputs.
export const ZAG_CSS = `
.mini .z-row { cursor: pointer; }
.mini .z-switch { position: relative; flex: none; width: 32px; height: 19px; border-radius: 999px; background: rgba(15,23,42,.15); transition: background .18s ease; }
.mini .z-switch[data-state=checked] { background: #4f46e5; }
.mini .z-switch .z-thumb { position: absolute; top: 2px; left: 2px; width: 15px; height: 15px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform .18s ease; }
.mini .z-switch[data-state=checked] .z-thumb { transform: translateX(13px); }
.mini .z-switch[data-focus-visible] { outline: 2px solid #4f46e5; outline-offset: 2px; }
.mini .z-slider .z-thumb:focus { outline: none; }
.mini .z-slider .z-thumb:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
.mini .seg label { display: inline-flex; align-items: center; justify-content: center; padding: 5px 7px; border-radius: 7px; font-size: 12px; cursor: pointer; color: inherit; }
.mini .seg label:hover { background: rgba(15,23,42,.06); }
.mini .seg label.on { background: #fff; color: #4f46e5; box-shadow: 0 1px 3px rgba(15,23,42,.15); }
.mini .seg label[data-focus-visible] { outline: 2px solid #4f46e5; outline-offset: 1px; }
.guide .seg label { font-size: 12.5px; padding: 6px 9px; }
.guide .g-kind .seg label { flex: 1; }
.mini .swatches label.sw { display: inline-block; cursor: pointer; }
.mini .swatches label.sw[data-focus-visible] { outline: 2px solid #4f46e5; outline-offset: 3px; }
.mini .z-item-ctl:empty, .mini .z-item-text:empty { display: none; }
.mini .z-slider-wrap { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; }
.mini .z-slider { flex: 1; min-width: 0; }
.mini .z-control { position: relative; height: 20px; display: flex; align-items: center; cursor: pointer; touch-action: none; }
.mini .z-track { flex: 1; height: 8px; border-radius: 4px; background: #efefef; box-shadow: inset 0 0 0 1px #b2b2b2; overflow: hidden; position: relative; }
.mini .z-range { position: absolute; top: 0; bottom: 0; background: #4f46e5; }
.mini .z-slider .z-thumb { width: 16px; height: 16px; border-radius: 50%; background: #4f46e5; }
.mini .z-slider .z-thumb:hover, .mini .z-slider .z-thumb[data-dragging] { background: #4338ca; }
.mini .z-slider-wrap output { min-width: 42px; text-align: right; color: #6b7280; font-variant-numeric: tabular-nums; }
@media (prefers-color-scheme: dark) {
  .mini .seg label.on { background: #2f3037; color: #a5b4fc; }
}
`;

// Soft Pop (tweakcn) theme, shadcn/ui component styles. Applied to the Reading
// guide panel only (class .sp on the panel) while the look is being tried out.
// Light values only, whatever the page, reading theme or system dark mode.
export const SOFT_POP_CSS = `
.menu.sp {
  --sp-bg: oklch(0.9789 0.0082 121.6272); --sp-fg: oklch(0 0 0); --sp-popover: oklch(1 0 0);
  --sp-primary: oklch(0.5106 0.2301 276.9656); --sp-primary-fg: oklch(1 0 0);
  --sp-muted: oklch(0.9551 0 0); --sp-muted-fg: oklch(0.3211 0 0);
  --sp-accent: oklch(0.7686 0.1647 70.0804); --sp-accent-fg: oklch(0 0 0);
  --sp-border: oklch(0 0 0); --sp-input: oklch(0.5555 0 0); --sp-ring: oklch(0.7853 0.1041 274.7134);
  --sp-radius: 1rem; --sp-radius-md: calc(var(--sp-radius) - 2px); --sp-radius-sm: calc(var(--sp-radius) - 4px);
  --sp-shadow-xs: 0 0 0 0 hsl(0 0% 10.1961% / .03);
  --sp-shadow-sm: 0 0 0 0 hsl(0 0% 10.1961% / .05), 0 1px 2px -1px hsl(0 0% 10.1961% / .05);
  --sp-shadow-md: 0 0 0 0 hsl(0 0% 10.1961% / .05), 0 2px 4px -1px hsl(0 0% 10.1961% / .05);
  --sp-focus: 0 0 0 3px color-mix(in oklch, var(--sp-ring) 50%, transparent);
  /* shadcn Popover: bg-popover, border, rounded-md, shadow-md, p-4 */
  background: var(--sp-popover); color: var(--sp-fg); border: 1px solid var(--sp-border); border-radius: var(--sp-radius-md);
  box-shadow: var(--sp-shadow-md); -webkit-backdrop-filter: none; backdrop-filter: none;
  font: 500 14px/1.25 'Lucid DM Sans', ui-sans-serif, system-ui, sans-serif; letter-spacing: normal;
  padding: 0 16px 12px; color-scheme: light;
}
.menu.sp.mini:not(.guide) { width: 300px; }
/* Header: title (font-semibold) and a ghost icon button */
.menu.sp .g-head { margin: 0 -16px 8px; padding: 10px 10px 10px 16px; border-bottom: 1px solid var(--sp-border); }
.menu.sp .g-head strong, .menu.sp > .title { font-size: 16px; font-weight: 600; line-height: 1; color: var(--sp-fg); }
.menu.sp > .title { text-transform: none; letter-spacing: normal; padding: 16px 0 8px; }
.menu.sp .g-icon svg { width: 18px; height: 18px; }
.menu.sp button.g-close { width: 32px; height: 32px; border-radius: var(--sp-radius-md); color: var(--sp-fg); font-size: 20px; transition: background .15s, color .15s, box-shadow .15s; }
.menu.sp button.g-close:hover { background: var(--sp-accent); color: var(--sp-accent-fg); }
.menu.sp button.g-close:focus-visible { outline: none; box-shadow: var(--sp-focus); }
/* Rows: Label (text-sm font-medium) on the left, the control on the right; spacing instead of rules */
.menu.sp .row { min-height: 40px; padding: 6px 0; gap: 12px; }
.menu.sp .row + .row { border-top: 0; }
.menu.sp .row > span:first-child { font-size: 14px; font-weight: 500; line-height: 1; }
/* Switch: h-[1.15rem] w-8, bg-input / bg-primary, thumb size-4 bg-background */
.menu.sp .z-switch { width: 32px; height: 18.4px; border: 1px solid transparent; background: var(--sp-input); box-shadow: var(--sp-shadow-xs); transition: background .15s, box-shadow .15s, border-color .15s; }
.menu.sp .z-switch[data-state=checked] { background: var(--sp-primary); }
.menu.sp .z-switch .z-thumb { top: 0; left: 0; width: 16px; height: 16px; background: var(--sp-bg); box-shadow: none; transition: transform .15s; }
.menu.sp .z-switch[data-state=checked] .z-thumb { transform: translateX(calc(100% - 2px)); }
.menu.sp .z-switch[data-focus-visible] { outline: none; border-color: var(--sp-ring); box-shadow: var(--sp-focus); }
/* Toggle group, outline variant: joined items, border-input, on = bg-accent */
.menu.sp .g-kind { padding: 4px 0 6px; }
.menu.sp .g-kind .seg { flex: 1; }
.menu.sp .seg { display: flex; padding: 0; gap: 0; background: transparent; border-radius: var(--sp-radius-md); box-shadow: var(--sp-shadow-xs); }
.menu.sp .seg label { flex: 1; height: 36px; padding: 0 8px; font-size: 14px; font-weight: 500; color: var(--sp-fg); background: transparent; box-shadow: none;
  border: 1px solid var(--sp-input); border-left-width: 0; border-radius: 0; transition: background .15s, color .15s, box-shadow .15s; }
.menu.sp .seg label:first-child { border-left-width: 1px; border-radius: var(--sp-radius-md) 0 0 var(--sp-radius-md); }
.menu.sp .seg label:last-child { border-radius: 0 var(--sp-radius-md) var(--sp-radius-md) 0; }
.menu.sp .seg label:hover { background: var(--sp-muted); color: var(--sp-muted-fg); }
.menu.sp .seg label.on { background: var(--sp-accent); color: var(--sp-accent-fg); }
.menu.sp .seg label[data-focus-visible] { outline: none; position: relative; z-index: 1; border-color: var(--sp-ring); box-shadow: var(--sp-focus); }
/* Colour swatches: radios; the chosen one gets a primary ring */
.menu.sp .swatches { gap: 8px; }
.menu.sp .swatches .sw { width: 22px; height: 22px; box-shadow: inset 0 0 0 1px var(--sp-border); }
.menu.sp .swatches .sw.on { box-shadow: inset 0 0 0 1px var(--sp-border), 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-primary); }
.menu.sp .swatches label.sw[data-focus-visible] { outline: none; box-shadow: inset 0 0 0 1px var(--sp-border), var(--sp-focus); }
.menu.sp .swatches .sw.on[data-focus-visible] { box-shadow: inset 0 0 0 1px var(--sp-border), 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-primary), 0 0 0 7px color-mix(in oklch, var(--sp-ring) 50%, transparent); }
/* Slider: track h-1.5 bg-muted, range bg-primary, thumb size-4 border-primary bg-background shadow-sm, ring-4 on hover/focus */
.menu.sp .z-track { height: 6px; border-radius: 999px; background: var(--sp-muted); box-shadow: none; }
.menu.sp .z-range { background: var(--sp-primary); }
.menu.sp .z-slider .z-thumb { width: 16px; height: 16px; border: 1px solid var(--sp-primary); background: oklch(1 0 0); box-shadow: var(--sp-shadow-sm); transition: box-shadow .15s; }
.menu.sp .z-slider .z-thumb:hover, .menu.sp .z-slider .z-thumb[data-dragging] { background: oklch(1 0 0); box-shadow: 0 0 0 4px color-mix(in oklch, var(--sp-ring) 50%, transparent); }
.menu.sp .z-slider .z-thumb:focus-visible { outline: none; box-shadow: 0 0 0 4px color-mix(in oklch, var(--sp-ring) 50%, transparent); }
.menu.sp .z-slider-wrap output { color: var(--sp-muted-fg); font-size: 13px; font-weight: 500; min-width: 44px; }
`;

// Theme trial 3 (user's tweakcn CSS: warm greys, indigo, Plus Jakarta Sans), with
// the agreed tweaks: 14px panel corners, 8px controls, lighter shadows, grey
// hover/selected instead of the theme's pale pink accent. Re-maps the Soft Pop
// tokens above, so the shadcn component styles stay the same.
// Dark values are wired only to html[data-lucid-ui-dark] for samples (panel dark mode is undecided).
export const THEME3_GUIDE_CSS = `
.menu.sp.t3 {
  --sp-bg: oklch(0.9232 0.0026 48.7171); --sp-fg: oklch(0.2795 0.0368 260.0310); --sp-popover: oklch(0.9699 0.0013 106.4238);
  --sp-primary: oklch(0.5854 0.2041 277.1173); --sp-primary-fg: oklch(1 0 0);
  --sp-muted: oklch(0.9232 0.0026 48.7171); --sp-muted-fg: oklch(0.5510 0.0234 264.3637);
  --sp-accent: oklch(0.8687 0.0043 56.3660); --sp-accent-fg: oklch(0.2795 0.0368 260.0310);
  --sp-border: oklch(0.8687 0.0043 56.3660); --sp-input: oklch(0.8687 0.0043 56.3660); --sp-ring: oklch(0.5854 0.2041 277.1173);
  --sp-radius-md: 8px; --sp-radius-sm: 6px;
  --sp-shadow-xs: 0 1px 2px hsl(240 4% 60% / .15);
  --sp-shadow-sm: 0 1px 3px hsl(240 4% 60% / .25);
  --sp-shadow-md: 0 8px 24px hsl(240 4% 60% / .20), 0 1px 3px hsl(240 4% 60% / .15);
  border-radius: 14px; font-family: 'Lucid Plus Jakarta', ui-sans-serif, system-ui, sans-serif;
}
.menu.sp.t3.mini { background: var(--sp-popover); color: var(--sp-fg); }
.menu.sp.t3 .seg label:hover { background: var(--sp-bg); color: var(--sp-fg); }
.menu.sp.t3 .swatches .sw { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 18%, transparent); }
.menu.sp.t3 .swatches .sw.on { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 18%, transparent), 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-primary); }
.menu.sp.t3 .z-switch .z-thumb { background: oklch(1 0 0); box-shadow: 0 1px 2px hsl(240 4% 30% / .25); }
:host-context(html[data-lucid-ui-dark]) .menu.sp.t3 {
  --sp-bg: oklch(0.2244 0.0074 67.4370); --sp-fg: oklch(0.9288 0.0126 255.5078); --sp-popover: oklch(0.2801 0.0080 59.3379);
  --sp-primary: oklch(0.6801 0.1583 276.9349); --sp-primary-fg: oklch(0.2244 0.0074 67.4370);
  --sp-muted: oklch(0.3359 0.0077 59.4197); --sp-muted-fg: oklch(0.7137 0.0192 261.3246);
  --sp-accent: oklch(0.3896 0.0074 59.4734); --sp-accent-fg: oklch(0.8717 0.0093 258.3382);
  --sp-border: oklch(0.3359 0.0077 59.4197); --sp-input: oklch(0.3896 0.0074 59.4734); --sp-ring: oklch(0.6801 0.1583 276.9349);
  --sp-shadow-md: 0 8px 24px hsl(0 0% 0% / .35), 0 1px 3px hsl(0 0% 0% / .3);
  color-scheme: dark;
}
:host-context(html[data-lucid-ui-dark]) .menu.sp.t3 .z-slider .z-thumb { background: var(--sp-fg); }
`;

// Theme trial 4 (user's tweakcn CSS: white / near-black, indigo, Inter, 0.5rem radius),
// with contrast fixes: input and off-switch outlines at least 3:1, indigo text on the
// pale indigo hover at least 4.5:1, a lighter indigo for text in dark, the selected
// Line/Focus option filled indigo, and a solid 2px focus ring.
export const THEME4_GUIDE_CSS = `
.menu.sp.t4 {
  --sp-bg: oklch(0.9851 0 0); --sp-fg: oklch(0.1408 0.0044 285.8229); --sp-popover: oklch(1 0 0);
  --sp-primary: oklch(0.5651 0.1720 273.8740); --sp-primary-fg: oklch(1 0 0);
  --sp-muted: oklch(0.9674 0.0013 286.3752); --sp-muted-fg: oklch(0.5517 0.0138 285.9385);
  --sp-accent: oklch(0.9574 0.0175 279.0597); --sp-accent-fg: oklch(0.52 0.18 274);
  --sp-border: oklch(0.9197 0.0040 286.3202); --sp-input: oklch(0.64 0.0138 285.9); --sp-ring: oklch(0.5651 0.1720 273.8740);
  --sp-radius-md: 6px; --sp-radius-sm: 4px;
  --sp-shadow-xs: 0 1px 2px hsl(0 0% 0% / .05);
  --sp-shadow-sm: 0 1px 3px hsl(0 0% 0% / .12);
  --sp-shadow-md: 0 4px 16px -3px hsl(0 0% 0% / .10), 0 1px 3px hsl(0 0% 0% / .06);
  --sp-focus: 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-ring);
  border-radius: 8px; font-family: 'Lucid Inter', ui-sans-serif, system-ui, sans-serif; letter-spacing: -0.01em;
}
.menu.sp.t4.mini { background: var(--sp-popover); color: var(--sp-fg); }
.menu.sp.t4 .seg label:hover { background: var(--sp-accent); color: var(--sp-accent-fg); }
.menu.sp.t4 .seg label.on, .menu.sp.t4 .seg label.on:hover { background: var(--sp-primary); color: var(--sp-primary-fg); border-color: var(--sp-primary); }
.menu.sp.t4 .swatches .sw { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 20%, transparent); }
.menu.sp.t4 .swatches .sw.on { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 20%, transparent), 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-primary); }
.menu.sp.t4 .swatches label.sw[data-focus-visible] { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 20%, transparent), 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-ring); }
.menu.sp.t4 .z-switch .z-thumb { background: oklch(1 0 0); box-shadow: 0 1px 2px hsl(0 0% 0% / .2); }
.menu.sp.t4 .z-track { background: oklch(0.90 0.004 286); }
.menu.sp.t4 .z-slider .z-thumb:hover, .menu.sp.t4 .z-slider .z-thumb[data-dragging] { box-shadow: 0 0 0 4px color-mix(in oklch, var(--sp-ring) 25%, transparent); }
.menu.sp.t4 .z-slider .z-thumb:focus-visible { box-shadow: var(--sp-focus); }
:host-context(html[data-lucid-ui-dark]) .menu.sp.t4 {
  --sp-bg: oklch(0.1645 0.0086 274.3354); --sp-fg: oklch(0.9851 0 0); --sp-popover: oklch(0.1919 0.0126 270.6840);
  --sp-primary: oklch(0.5651 0.1720 273.8740); --sp-primary-fg: oklch(1 0 0);
  --sp-muted: oklch(0.2393 0.0142 266.9746); --sp-muted-fg: oklch(0.7118 0.0129 286.0665);
  --sp-accent: oklch(0.2744 0.0717 275.1525); --sp-accent-fg: oklch(0.9851 0 0);
  --sp-border: oklch(0.2393 0.0142 266.9746); --sp-input: oklch(0.52 0.0138 285.9); --sp-ring: oklch(0.72 0.13 274);
  --sp-shadow-md: 0 6px 12px -4px hsl(0 0% 0% / .4), 0 2px 4px -5px hsl(0 0% 0% / .4);
  color-scheme: dark;
}
:host-context(html[data-lucid-ui-dark]) .menu.sp.t4 .z-track { background: oklch(0.32 0.014 267); }
:host-context(html[data-lucid-ui-dark]) .menu.sp.t4 .z-slider .z-thumb { background: var(--sp-fg); }
`;

// Theme trial 5 (user's tweakcn CSS: white, neutral greys, blue, Inter, 0.625rem radius), with
// WCAG AA fixes: input and off-switch outlines >= 3:1, dark muted text and blue text lightened
// to >= 4.5:1, selected Line/Focus filled blue, solid 2px focus ring. 10px corners in dark too
// (the theme's dark block sets 0).
export const THEME5_GUIDE_CSS = `
.menu.sp.t5 {
  --sp-bg: oklch(1 0 0); --sp-fg: oklch(0.3211 0 0); --sp-popover: oklch(1 0 0);
  --sp-primary: oklch(0.5296 0.1506 255.1121); --sp-primary-fg: oklch(1 0 0);
  --sp-muted: oklch(0.9612 0 0); --sp-muted-fg: oklch(0.5486 0 0);
  --sp-accent: oklch(0.9197 0.0197 260.1694); --sp-accent-fg: oklch(0.3211 0 0);
  --sp-border: oklch(0.9097 0 0); --sp-input: oklch(0.64 0 0); --sp-ring: oklch(0.5296 0.1506 255.1121);
  --sp-radius-md: 8px; --sp-radius-sm: 6px;
  --sp-shadow-xs: 0 1px 3px 0 hsl(0 0% 0% / .05);
  --sp-shadow-sm: 0 1px 3px 0 hsl(0 0% 0% / .10), 0 1px 2px -1px hsl(0 0% 0% / .10);
  --sp-shadow-md: 0 1px 3px 0 hsl(0 0% 0% / .10), 0 4px 12px -2px hsl(0 0% 0% / .10);
  --sp-focus: 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-ring);
  border-radius: 10px; font-family: 'Lucid Inter', ui-sans-serif, system-ui, sans-serif;
}
.menu.sp.t5.mini { background: var(--sp-popover); color: var(--sp-fg); }
.menu.sp.t5 .seg label:hover { background: var(--sp-accent); color: var(--sp-accent-fg); }
.menu.sp.t5 .seg label.on, .menu.sp.t5 .seg label.on:hover { background: var(--sp-primary); color: var(--sp-primary-fg); border-color: var(--sp-primary); }
.menu.sp.t5 .swatches .sw { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 20%, transparent); }
.menu.sp.t5 .swatches .sw.on { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 20%, transparent), 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-primary); }
.menu.sp.t5 .swatches label.sw[data-focus-visible] { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 20%, transparent), 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-ring); }
.menu.sp.t5 .z-switch .z-thumb { background: oklch(1 0 0); box-shadow: 0 1px 2px hsl(0 0% 0% / .2); }
.menu.sp.t5 .z-track { background: oklch(0.91 0 0); }
.menu.sp.t5 .z-slider .z-thumb:hover, .menu.sp.t5 .z-slider .z-thumb[data-dragging] { box-shadow: 0 0 0 4px color-mix(in oklch, var(--sp-ring) 25%, transparent); }
.menu.sp.t5 .z-slider .z-thumb:focus-visible { box-shadow: var(--sp-focus); }
:host-context(html[data-lucid-ui-dark]) .menu.sp.t5 {
  --sp-bg: oklch(0.2221 0 0); --sp-fg: oklch(0.8514 0 0); --sp-popover: oklch(0.2393 0 0);
  --sp-primary: oklch(0.5296 0.1506 255.1121); --sp-primary-fg: oklch(1 0 0);
  --sp-muted: oklch(0.2686 0 0); --sp-muted-fg: oklch(0.68 0 0);
  --sp-accent: oklch(0.2704 0.0094 248.1761); --sp-accent-fg: oklch(1 0 0);
  --sp-border: oklch(0.3407 0 0); --sp-input: oklch(0.56 0 0); --sp-ring: oklch(0.72 0.12 255);
  --sp-shadow-md: 0 1px 3px 0 hsl(0 0% 0% / .3), 0 6px 16px -2px hsl(0 0% 0% / .35);
  color-scheme: dark;
}
:host-context(html[data-lucid-ui-dark]) .menu.sp.t5 .z-track { background: oklch(0.34 0 0); }
:host-context(html[data-lucid-ui-dark]) .menu.sp.t5 .z-slider .z-thumb { background: var(--sp-fg); }
`;
