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
