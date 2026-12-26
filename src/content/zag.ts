// Small bindings from Zag.js state machines to Lucid's own plain-DOM controls.
// Zag supplies the behavior (keyboard, focus, ARIA); Lucid keeps its own markup
// and styles. Each control returns its element and a destroy() that stops the
// machine, so a panel can redraw without leaking listeners.
// Pilot: used by the Reading guide panel only (see dock.ts).
import * as zSwitch from '@zag-js/switch';
import * as zRadio from '@zag-js/radio-group';
import * as zSlider from '@zag-js/slider';
import { VanillaMachine, normalizeProps, spreadProps } from '@zag-js/vanilla';
import { h } from './dom';
import { glideOnPress } from '../shared/press';

export interface Control { el: HTMLElement; destroy: () => void }
// A control whose value can also be changed from outside (switching the guide's mode).
export interface ValueControl<V> extends Control { set: (v: V) => void }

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

// A segmented choice (Line | Focus) or a row of color swatches: one tab stop,
// arrow keys move between options, like native radio buttons.
export function radioGroup<T extends string>(
  id: string, label: string, options: { value: T; text?: string; title?: string; css?: Record<string, string> }[],
  value: T | null, root: Root, pick: (v: T) => void, cls: string, itemCls: string,
): ValueControl<T | null> {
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
  // A segmented choice: one filled pill behind the words, sliding to the chosen one.
  const seg = itemCls === 'seg-item';
  if (seg) { group.style.setProperty('--n', String(options.length)); group.append(h('span', { class: 'seg-ind', 'aria-hidden': 'true' })); }
  group.append(...items.map((i) => i.item));
  const service = new VanillaMachine(zRadio.machine, {
    id, getRootNode: root, defaultValue: value, orientation: 'horizontal',
    onValueChange: (d) => { if (d.value) pick(d.value as T); },
  });
  const destroy = bind(service, () => {
    const api = zRadio.connect(service.service, normalizeProps);
    spreadProps(group, api.getRootProps(), id);
    if (seg) { // spreadProps may rewrite the style
      const i = options.findIndex((o) => o.value === api.value);
      group.style.setProperty('--n', String(options.length));
      group.style.setProperty('--i', String(Math.max(0, i)));
      group.dataset.at = i <= 0 ? 'first' : i === options.length - 1 ? 'last' : 'mid';
    }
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
  const set = (v: T | null) => { const api = zRadio.connect(service.service, normalizeProps); if (v === null) api.clearValue(); else api.setValue(v); };
  return { el: group, destroy, set };
}

// A slider with the value shown beside it ("56px"; `text` words it another way).
export function slider(
  id: string, label: string, lim: { min: number; max: number; step: number }, value: number, unit: string,
  root: Root, change: (v: number) => void, text: (v: number) => string = (v) => `${v}${unit}`,
): ValueControl<number> {
  const out = h('output', {});
  const range = h('div', { class: 'z-range' });
  const track = h('div', { class: 'z-track' }, range);
  const input = h('input', {}) as HTMLInputElement;
  const thumb = h('div', { class: 'z-thumb' }, input);
  const control = h('div', { class: 'z-control' }, track, thumb);
  const box = h('div', { class: 'z-slider', 'data-ctl': id }, control);
  glideOnPress(control, box);
  const service = new VanillaMachine(zSlider.machine, {
    id, getRootNode: root, defaultValue: [value], min: lim.min, max: lim.max, step: lim.step,
    thumbAlignment: 'contain', thumbSize: { width: 16, height: 16 },
    'aria-label': [label],
    getAriaValueText: (d) => text(d.value) !== `${d.value}${unit}` ? text(d.value) : `${d.value}${unit === '%' ? ' percent' : unit === 'px' ? ' pixels' : unit}`,
    onValueChange: (d) => { out.textContent = text(d.value[0]); change(d.value[0]); },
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
    out.textContent = text(api.value[0]);
  });
  const wrap = h('span', { class: 'z-slider-wrap' }, box, out);
  // Set from outside, the thumb glides to its new place instead of jumping.
  let still = 0;
  const set = (v: number) => {
    const api = zSlider.connect(service.service, normalizeProps);
    if (api.value[0] === v) return;
    box.classList.add('glide');
    window.clearTimeout(still);
    still = window.setTimeout(() => box.classList.remove('glide'), 260);
    api.setValue([v]);
  };
  return { el: wrap, destroy, set };
}

// Styles for the controls above, matching the look the panel had with native inputs.
export const ZAG_CSS = `
.mini .z-row { cursor: pointer; }
.mini .z-switch { position: relative; flex: none; width: 32px; height: 19px; border-radius: 999px; corner-shape: round; background: #7f8793; transition: background-color .22s cubic-bezier(.22,.61,.36,1); }
.mini .z-switch[data-state=checked] { background: #4f46e5; }
.mini .z-switch .z-thumb { position: absolute; top: 2px; left: 2px; width: 15px; height: 15px; border-radius: 50%; corner-shape: round; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform .22s cubic-bezier(.22,.61,.36,1); }
.mini .z-switch[data-state=checked] .z-thumb { transform: translateX(13px); }
.mini .z-switch[data-focus-visible] { outline: 2px solid #4f46e5; outline-offset: 2px; }
.mini .z-slider .z-thumb:focus { outline: none; }
.mini .z-slider .z-thumb:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
.mini .seg label { display: inline-flex; align-items: center; justify-content: center; padding: 5px 7px; border-radius: 13px; corner-shape: squircle; font-size: 12px; cursor: pointer; color: inherit; }
.mini .seg label:hover { background: rgba(15,23,42,.06); }
.mini .seg label.on { background: #4f46e5; color: #fff; box-shadow: none; }
.mini .seg label[data-focus-visible] { outline: 2px solid #4f46e5; outline-offset: 1px; }
.mini .z-slider.glide .z-thumb { transition: inset-inline-start .22s cubic-bezier(.22,.61,.36,1); }
.mini .z-slider.glide .z-range { transition: right .22s cubic-bezier(.22,.61,.36,1); }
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
.mini .z-slider .z-thumb { width: 16px; height: 16px; border-radius: 50%; corner-shape: round; background: #4f46e5; }
.mini .z-slider .z-thumb:hover, .mini .z-slider .z-thumb[data-dragging] { background: #4338ca; }
.mini .z-slider-wrap output { min-width: 42px; text-align: right; color: #6b7280; font-variant-numeric: tabular-nums; }
@media (prefers-color-scheme: dark) {
  .mini .seg label.on { background: #818cf8; color: #0f172a; }
}
`;

// Clean Slate (user's tweakcn theme: slate grays, indigo, Inter, 0.5rem radius) for the
// Reading guide panel (classes .sp.slate on the panel): shadcn-style component layout first,
// then the Clean Slate tokens and colors. WCAG AA fixes:
// indigo #4f46e5 for fills and text (theme's #6366f1 is 4.47:1 with white), input and off-switch
// outlines >= 3:1, selected Line/Focus filled, solid 2px focus ring.
// Dark values follow the system's dark setting (user, 2026-12-16).
// The focus rings are shadows, which Windows high contrast removes; it draws the see-through outline instead.
export const SLATE_GUIDE_CSS = `
.menu.sp {
  /* shadcn Popover: bg-popover, border, rounded-md, shadow-md, p-4 */
  background: var(--sp-popover); color: var(--sp-fg); border: 1px solid var(--sp-border); border-radius: var(--sp-radius-md); corner-shape: squircle;
  box-shadow: var(--sp-shadow-md); -webkit-backdrop-filter: none; backdrop-filter: none;
  font: 500 14px/1.25 'Lucid Inter', ui-sans-serif, system-ui, sans-serif; letter-spacing: normal;
  padding: 0 16px 12px; color-scheme: light;
}
/* Header: title (font-semibold) and a ghost icon button */
.menu.sp .g-head { margin: 0 -16px 8px; padding: 10px 10px 10px 16px; border-bottom: 1px solid var(--sp-border); }
.menu.sp .g-head strong { font-size: 16px; font-weight: 600; line-height: 1; color: var(--sp-fg); }
.menu.sp .g-icon svg { width: 18px; height: 18px; }
.menu.sp button.g-close { width: 32px; height: 32px; border-radius: var(--sp-radius-md); corner-shape: squircle; color: var(--sp-fg); font-size: 20px; transition: background .15s, color .15s, box-shadow .15s; }
.menu.sp button.g-close:hover { background: var(--sp-accent); color: var(--sp-accent-fg); }
.menu.sp button.g-close:focus-visible { outline: 2px solid transparent; outline-offset: 2px; box-shadow: var(--sp-focus); }
/* Rows: Label (text-sm font-medium) on the left, the control on the right; spacing instead of rules */
.menu.sp .row { min-height: 44px; padding: 6px 0; gap: 12px; }
.menu.sp .row + .row { border-top: 0; }
.menu.sp .row > span:first-child { font-size: 14px; font-weight: 500; line-height: 1; }
/* Switch: h-[1.15rem] w-8, bg-input / bg-primary, thumb size-4 */
.menu.sp .z-switch { width: 32px; height: 18.4px; border: 1px solid transparent; background: var(--sp-input); box-shadow: var(--sp-shadow-xs); transition: background-color .22s cubic-bezier(.22,.61,.36,1), box-shadow .15s, border-color .15s; }
.menu.sp .z-switch[data-state=checked] { background: var(--sp-primary); }
.menu.sp .z-switch .z-thumb { top: 0; left: 0; width: 16px; height: 16px; transition: transform .22s cubic-bezier(.22,.61,.36,1); }
.menu.sp .z-switch[data-state=checked] .z-thumb { transform: translateX(calc(100% - 2px)); }
.menu.sp .z-switch[data-focus-visible] { outline: 2px solid transparent; outline-offset: 2px; border-color: var(--sp-ring); box-shadow: var(--sp-focus); }
/* Toggle group, outline variant: joined items, border-input */
.menu.sp .g-kind { padding: 4px 0 6px; }
.menu.sp .g-kind .seg { flex: 1; }
.menu.sp .seg { display: flex; padding: 0; gap: 0; background: transparent; border-radius: var(--sp-radius-md); corner-shape: squircle; box-shadow: var(--sp-shadow-xs); }
.menu.sp .seg label { flex: 1; height: 36px; padding: 0 8px; font-size: 14px; font-weight: 500; color: var(--sp-fg); background: transparent; box-shadow: none;
  border: 1px solid var(--sp-input); border-left-width: 0; border-radius: 0; transition: background .15s, color .22s, border-color .22s, box-shadow .15s; }
.menu.sp .seg { position: relative; }
.menu.sp .seg label { position: relative; z-index: 1; }
.menu.sp .seg-ind { position: absolute; top: 0; bottom: 0; left: 0; width: calc(100% / var(--n, 2)); background: var(--sp-primary); border-radius: 0;
  transform: translateX(calc(var(--i, 0) * 100%)); transition: transform .28s cubic-bezier(.32,.72,0,1), border-radius .28s ease; }
.menu.sp .seg[data-at=first] .seg-ind { border-radius: var(--sp-radius-md) 0 0 var(--sp-radius-md); corner-shape: squircle; }
.menu.sp .seg[data-at=last] .seg-ind { border-radius: 0 var(--sp-radius-md) var(--sp-radius-md) 0; corner-shape: squircle; }
.menu.sp .seg label:first-of-type { border-left-width: 1px; border-radius: var(--sp-radius-md) 0 0 var(--sp-radius-md); corner-shape: squircle; }
.menu.sp .seg label:last-child { border-radius: 0 var(--sp-radius-md) var(--sp-radius-md) 0; corner-shape: squircle; }
.menu.sp .seg label[data-focus-visible] { outline: 2px solid transparent; outline-offset: 2px; position: relative; z-index: 1; border-color: var(--sp-ring); box-shadow: var(--sp-focus); }
/* What the chosen mode does, under the two names */
.menu.sp p.g-hint { margin: 0; padding: 0 0 6px; font-size: 13px; font-weight: 400; line-height: 1.4; color: var(--sp-muted-fg); }
.menu.sp [hidden] { display: none; }
/* Any color: the last swatch, and its picker */
.menu.sp.guide button.cp-any { width: 22px; height: 22px; min-width: 0; padding: 0; border: 0; border-radius: 50%; corner-shape: round; flex: none; }
.menu.sp .g-tints { display: flex; align-items: center; gap: 8px; }
.menu.sp .g-pick { padding: 2px 0 10px; --cp-line: var(--sp-input); --cp-bg: var(--sp-popover); --cp-fg: var(--sp-fg); --cp-ring: var(--sp-ring); }
/* Color swatches: radios */
.menu.sp .swatches { gap: 8px; }
.menu.sp .swatches .sw { width: 22px; height: 22px; }
.menu.sp .swatches label.sw[data-focus-visible] { outline: 2px solid transparent; outline-offset: 2px; }
/* Slider: track h-1.5, range bg-primary, thumb size-4 border-primary shadow-sm, ring on hover/focus */
.menu.sp .z-track { height: 6px; border-radius: 999px; corner-shape: round; box-shadow: none; }
.menu.sp .z-range { background: var(--sp-primary); }
.menu.sp .z-slider .z-thumb { width: 16px; height: 16px; border: 1px solid var(--sp-primary); background: oklch(1 0 0); box-shadow: var(--sp-shadow-sm); transition: box-shadow .15s; }
.menu.sp .z-slider.glide .z-thumb { transition: inset-inline-start .22s cubic-bezier(.22,.61,.36,1), box-shadow .15s; }
.menu.sp .z-slider .z-thumb:hover, .menu.sp .z-slider .z-thumb[data-dragging] { background: oklch(1 0 0); }
.menu.sp .z-slider .z-thumb:focus-visible { outline: 2px solid transparent; outline-offset: 2px; }
.menu.sp .z-slider-wrap output { font-size: 13px; font-weight: 400; min-width: 44px; }

.menu.sp.slate {
  --sp-bg: oklch(0.9842 0.0034 247.8575); --sp-fg: oklch(0.2795 0.0368 260.0310); --sp-popover: oklch(1 0 0);
  --sp-primary: oklch(0.5106 0.2301 276.9656); --sp-primary-fg: oklch(1 0 0);
  --sp-muted: oklch(0.9670 0.0029 264.5419); --sp-muted-fg: oklch(0.5510 0.0234 264.3637);
  --sp-accent: oklch(0.9299 0.0334 272.7879); --sp-accent-fg: oklch(0.3729 0.0306 259.7328);
  --sp-border: oklch(0.8717 0.0093 258.3382); --sp-input: oklch(0.62 0.02 260); --sp-ring: oklch(0.5106 0.2301 276.9656);
  --sp-radius-md: 13px; --sp-radius-sm: 4px;
  --sp-shadow-xs: 0 1px 2px hsl(0 0% 0% / .05);
  --sp-shadow-sm: 0 1px 3px hsl(0 0% 0% / .12);
  --sp-shadow-md: 0 4px 8px -1px hsl(0 0% 0% / .10), 0 2px 4px -2px hsl(0 0% 0% / .10);
  --sp-focus: 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-ring);
  border-radius: 20px; corner-shape: squircle; font-family: 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif;
}
.menu.sp.slate.mini { background: var(--sp-popover); color: var(--sp-fg); }
.menu.sp.slate .seg label:hover { background: var(--sp-accent); color: var(--sp-accent-fg); }
.menu.sp.slate .seg label.on, .menu.sp.slate .seg label.on:hover { background: transparent; color: var(--sp-primary-fg); border-color: var(--sp-primary); }
.menu.sp.slate .swatches .sw { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 22%, transparent); }
.menu.sp.slate .swatches .sw.on { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 22%, transparent), 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-primary); }
.menu.sp.slate .swatches label.sw[data-focus-visible] { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 22%, transparent), 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-ring); }
.menu.sp.slate button.cp-any { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 22%, transparent); }
.menu.sp.slate button.cp-any.on, .menu.sp.slate button.cp-any:focus-visible { outline: 2px solid transparent; outline-offset: 2px; box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--sp-fg) 22%, transparent), 0 0 0 2px var(--sp-popover), 0 0 0 4px var(--sp-primary); }
.menu.sp.slate .z-switch .z-thumb { background: oklch(1 0 0); box-shadow: 0 1px 2px hsl(0 0% 0% / .2); }
.menu.sp.slate .z-track { background: var(--sp-border); }
.menu.sp.slate .z-slider .z-thumb { border-color: var(--sp-primary); }
.menu.sp.slate .z-slider .z-thumb:hover, .menu.sp.slate .z-slider .z-thumb[data-dragging] { box-shadow: 0 0 0 4px color-mix(in oklch, var(--sp-ring) 25%, transparent); }
.menu.sp.slate .z-slider .z-thumb:focus-visible { box-shadow: var(--sp-focus); }
.menu.sp.slate .z-slider-wrap output { color: var(--sp-muted-fg); }
@media (prefers-color-scheme: dark) { .menu.sp.slate {
  --sp-bg: oklch(0.2077 0.0398 265.7549); --sp-fg: oklch(0.9288 0.0126 255.5078); --sp-popover: oklch(0.2795 0.0368 260.0310);
  --sp-primary: oklch(0.6801 0.1583 276.9349); --sp-primary-fg: oklch(0.2077 0.0398 265.7549);
  --sp-muted: oklch(0.2427 0.0381 259.9437); --sp-muted-fg: oklch(0.7137 0.0192 261.3246);
  --sp-accent: oklch(0.3729 0.0306 259.7328); --sp-accent-fg: oklch(0.9288 0.0126 255.5078);
  --sp-border: oklch(0.4461 0.0263 256.8018); --sp-input: oklch(0.60 0.025 257); --sp-ring: oklch(0.6801 0.1583 276.9349);
  --sp-shadow-md: 0 4px 8px -1px hsl(0 0% 0% / .35), 0 2px 4px -2px hsl(0 0% 0% / .35);
  color-scheme: dark;
} }
@media (prefers-color-scheme: dark) { .menu.sp.slate .z-slider .z-thumb { background: var(--sp-fg); } }/* Windows high contrast swaps every color for a few system ones and drops shadows, which left the
   switches, the Line/Focus choice and the slider tracks blank and the colors invisible. Here they're
   drawn with those system colors (Highlight = on or chosen), and the guide colors keep their own. */
@media (forced-colors: active) {
  .menu.sp .z-switch { forced-color-adjust: none; background: Canvas; border: 1px solid CanvasText; box-shadow: none; }
  .menu.sp .z-switch .z-thumb, .menu.sp.slate .z-switch .z-thumb { forced-color-adjust: none; background: CanvasText; box-shadow: none; }
  .menu.sp .z-switch[data-state=checked] { background: Highlight; border-color: Highlight; }
  .menu.sp .z-switch[data-state=checked] .z-thumb, .menu.sp.slate .z-switch[data-state=checked] .z-thumb { background: HighlightText; }
  .menu.sp .seg-ind { display: none; }
  .menu.sp .seg label.on, .menu.sp.slate .seg label.on, .menu.sp.slate .seg label.on:hover { forced-color-adjust: none; background: Highlight; color: HighlightText; border-color: Highlight; }
  .menu.sp .swatches .sw, .menu.sp.slate .swatches .sw { forced-color-adjust: none; box-shadow: inset 0 0 0 1px CanvasText; }
  .menu.sp .swatches .sw.on, .menu.sp.slate .swatches .sw.on { box-shadow: inset 0 0 0 1px CanvasText, 0 0 0 2px Canvas, 0 0 0 4px Highlight; }
  .menu.sp .swatches label.sw[data-focus-visible], .menu.sp.slate .swatches label.sw[data-focus-visible] { outline: 2px solid CanvasText; outline-offset: 6px; }
  .menu.sp .z-switch[data-focus-visible] { outline-color: CanvasText; }
  .menu.sp .z-track { border: 1px solid CanvasText; box-sizing: border-box; }
  .menu.sp .z-range { forced-color-adjust: none; background: Highlight; }
}
`;
