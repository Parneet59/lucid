// The Reading guide's any-color picker (its panel and the popup): a saturation and
// brightness square, a hue slider and the color code. The same parts as Appearance's
// Custom colors picker.
import { hexToHsv, hsvToHex, isHex } from './colors';
import { glideOnPress } from './press';

export interface ColorPicker { el: HTMLElement; set: (hex: string) => void }

export function colorPicker(name: string, start: string, change: (hex: string) => void): ColorPicker {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string>): HTMLElementTagNameMap[K] => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  let [hh, ss, vv] = hexToHsv(start);
  const sv = make('div', { class: 'cp-sv', tabindex: '0', role: 'slider', 'aria-label': `${name}: saturation and brightness` });
  const thumb = make('span', { class: 'cp-thumb' });
  sv.append(thumb);
  const hue = make('input', { type: 'range', class: 'cp-hue', min: '0', max: '359', step: '1', 'aria-label': `${name}: hue` });
  const code = make('input', { type: 'text', class: 'cp-code', maxlength: '7', spellcheck: 'false', autocomplete: 'off', 'aria-label': `${name} code` });
  const chip = make('span', { class: 'cp-chip', 'aria-hidden': 'true' });
  const field = make('label', { class: 'cp-field' });
  field.append(chip, code);
  const el = make('div', { class: 'cp' });
  el.append(sv, hue, field);

  const paint = (hex: string, typing = false) => {
    sv.style.setProperty('--h', String(hh));
    hue.style.setProperty('--h', String(hh));
    thumb.style.left = `${ss * 100}%`;
    thumb.style.top = `${(1 - vv) * 100}%`;
    thumb.style.background = hex;
    chip.style.background = hex;
    hue.value = String(Math.round(hh));
    sv.setAttribute('aria-valuetext', hex);
    sv.setAttribute('aria-valuenow', String(Math.round(ss * 100)));
    if (!typing) { code.value = hex.toUpperCase(); bad(false); }
  };
  const bad = (on: boolean) => { field.classList.toggle('bad', on); code.setAttribute('aria-invalid', String(on)); };
  const picked = () => { const hex = hsvToHex(hh, ss, vv); paint(hex); change(hex); };
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const moveTo = (e: PointerEvent) => {
    const r = sv.getBoundingClientRect();
    ss = clamp((e.clientX - r.left) / r.width);
    vv = 1 - clamp((e.clientY - r.top) / r.height);
    picked();
  };
  glideOnPress(sv, sv); // before the handlers below, so the knob is ready to glide
  sv.addEventListener('pointerdown', (e) => { sv.setPointerCapture(e.pointerId); moveTo(e); });
  sv.addEventListener('pointermove', (e) => { if (sv.hasPointerCapture(e.pointerId)) moveTo(e); });
  sv.addEventListener('keydown', (e) => {
    const d = e.shiftKey ? 0.1 : 0.02;
    if (e.key === 'ArrowLeft') ss = clamp(ss - d); else if (e.key === 'ArrowRight') ss = clamp(ss + d);
    else if (e.key === 'ArrowUp') vv = clamp(vv + d); else if (e.key === 'ArrowDown') vv = clamp(vv - d);
    else return;
    e.preventDefault(); e.stopPropagation();
    picked();
  });
  hue.addEventListener('input', () => { hh = Number(hue.value); picked(); });
  hue.addEventListener('keydown', (e) => { if (e.key.startsWith('Arrow')) e.stopPropagation(); });
  let last = start;
  code.addEventListener('focus', () => { last = hsvToHex(hh, ss, vv); });
  code.addEventListener('input', () => {
    const v = `#${code.value.trim().replace(/^#/, '')}`.toLowerCase();
    bad(!isHex(v));
    if (!isHex(v)) return;
    last = v;
    [hh, ss, vv] = hexToHsv(v);
    paint(v, true);
    change(v);
  });
  code.addEventListener('blur', () => paint(last)); // half a code goes back to the last whole one

  const set = (hex: string) => { last = hex; [hh, ss, vv] = hexToHsv(hex); paint(hex); };
  set(start);
  return { el, set };
}

// Expects --cp-line, --cp-bg, --cp-fg and --cp-ring from the panel it sits in.
export const COLORPICK_CSS = `
.cp { display: grid; gap: 10px; width: 100%; }
.cp-sv { position: relative; height: 112px; border-radius: 13px; corner-shape: squircle; cursor: crosshair; touch-action: none;
  background: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(var(--h, 0) 100% 50%)); box-shadow: inset 0 0 0 1px rgba(0,0,0,.08); }
.cp-thumb { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; corner-shape: round; box-sizing: border-box; border: 2px solid #fff;
  box-shadow: 0 0 0 1px rgba(0,0,0,.35), 0 1px 3px rgba(0,0,0,.3); pointer-events: none; }
.cp-sv.glide .cp-thumb { transition: left .2s cubic-bezier(.22,.61,.36,1), top .2s cubic-bezier(.22,.61,.36,1); }
.cp input.cp-hue { -webkit-appearance: none; appearance: none; width: 100%; height: 12px; margin: 0; padding: 0; border: 0; border-radius: 999px; corner-shape: round; cursor: pointer;
  background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00); box-shadow: inset 0 0 0 1px rgba(0,0,0,.08); }
.cp input.cp-hue::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; border-radius: 50%; corner-shape: round; border: 2px solid #fff;
  background: hsl(var(--h, 0) 100% 50%); box-shadow: 0 0 0 1px rgba(0,0,0,.35), 0 1px 3px rgba(0,0,0,.3); }
.cp-field { display: flex; align-items: center; gap: 8px; height: 32px; box-sizing: border-box; padding: 0 8px; border-radius: 13px; corner-shape: squircle; border: 1px solid var(--cp-line); background: var(--cp-bg); cursor: text; }
.cp-field:focus-within { border-color: var(--cp-ring); box-shadow: 0 0 0 1px var(--cp-ring); }
.cp-field.bad { border-color: #dc2626; box-shadow: 0 0 0 1px #dc2626; }
.cp-chip { flex: none; width: 18px; height: 18px; border-radius: 4px; box-shadow: inset 0 0 0 1px rgba(0,0,0,.18); }
.cp input.cp-code { all: unset; flex: 1; min-width: 0; font: 400 13px/1 inherit; font-size: 13px; font-variant-numeric: tabular-nums; letter-spacing: .02em; color: var(--cp-fg); }
.cp-sv:focus-visible, .cp input.cp-hue:focus-visible { outline: 2px solid var(--cp-ring); outline-offset: 2px; }
/* "Any color": a color wheel; while a picked color is in use, that color sits in its middle. */
button.cp-any { background: conic-gradient(#ff8a8a, #ffd76a, #9be38f, #7fd0f5, #a99bff, #ff95cf, #ff8a8a) !important; position: relative; }
button.cp-any.on::after { content: ""; position: absolute; inset: 4px; border-radius: 50%; corner-shape: round; background: var(--any); box-shadow: 0 0 0 1.5px #fff; }
@media (forced-colors: active) { /* colors stay themselves; the chosen one has a ring */
  .cp-sv, .cp-thumb, .cp input.cp-hue, .cp-chip, button.cp-any { forced-color-adjust: none; }
  button.cp-any { border: 1px solid CanvasText !important; }
  button.cp-any.on { box-shadow: 0 0 0 2px Canvas, 0 0 0 4px Highlight !important; }
  button.cp-any:focus-visible { outline: 2px solid CanvasText !important; outline-offset: 6px; }
}
`;
