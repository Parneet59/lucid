import { colorPicker, COLORPICK_CSS } from '../shared/colorpick';
import { GUIDE_LABELS, guideHint, guideRows, heightKey, widthKey, widthText, type GuideRow } from '../shared/guidespec';
import { showRow } from '../shared/rowmotion';
import { guideRgb, isHex, loadSettings, onSettingsChanged, RULER_LIMITS, TINTS, updateSettings, type RulerSettings } from '../shared/settings';
import { glideOnClick, setRange, valueOf } from '../shared/tween';

// Settings → Accessibility → Reading guide (user, 2026-12-25): the same rows, wording and stored
// values as the guide's own panel in Reader View and the popup (shared/guidespec.ts). A guide
// that's on follows every change. Turning it on stays there: that's per page.
type Hex = `#${string}`;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export async function initGuide(): Promise<void> {
  let r: RulerSettings = (await loadSettings()).ruler;
  const card = $('guide-card'), hint = $('gd-hint'), kinds = $('gd-kind');
  const width = $<HTMLInputElement>('gd-width'), height = $<HTMLInputElement>('gd-height');
  const strength = $<HTMLInputElement>('gd-strength'), dimming = $<HTMLInputElement>('gd-dimming');
  const position = $<HTMLInputElement>('gd-position'), follow = $<HTMLInputElement>('gd-follow');
  const moves = () => card.offsetParent !== null && !document.documentElement.classList.contains('reduce-motion');

  // Changes are saved a moment later (dragging a slider sends many). Until they're stored, news
  // from other windows waits, so an older value can't pull the slider back.
  let pending: Partial<RulerSettings> = {};
  let timer = 0, saving = 0;
  const busy = () => saving > 0 || timer !== 0;
  async function save(): Promise<void> {
    clearTimeout(timer);
    timer = 0;
    const patch = pending;
    pending = {};
    saving++;
    try {
      const s = await updateSettings((x) => { Object.assign(x.ruler, patch); });
      if (saving === 1 && !timer) { r = s.ruler; render(); }
    } finally { saving--; }
  }
  function set(patch: Partial<RulerSettings>, now = false): void {
    r = { ...r, ...patch };
    Object.assign(pending, patch);
    render();
    clearTimeout(timer);
    if (now) void save(); else timer = window.setTimeout(() => void save(), 60);
  }

  // Tinted line or Focus window.
  kinds.append(Object.assign(document.createElement('span'), { className: 'thumb' }), ...(['ruler', 'focus'] as const).map((id) => {
    const label = document.createElement('label');
    const box = Object.assign(document.createElement('input'), { type: 'radio', name: 'gd-kind', value: id });
    box.addEventListener('change', () => set({ style: id }, true));
    label.append(box, id === 'focus' ? GUIDE_LABELS.focus : GUIDE_LABELS.line);
    return label;
  }));

  // The tint: five colors, or any color.
  document.head.append(Object.assign(document.createElement('style'), { textContent: COLORPICK_CSS }));
  let picking = false; // the any-color picker is open
  const hexNow = (): Hex => (isHex(r.color) ? r.color : r.customColor
    ?? `#${guideRgb(r.color).split(', ').map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`);
  const picker = colorPicker('Tint color', hexNow(), (hex) => set({ color: hex as Hex, customColor: hex as Hex }));
  $('gd-pick').append(picker.el);
  const dot = (name: string, click: () => void) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', title: name });
    b.setAttribute('aria-label', name);
    b.addEventListener('click', click);
    return b;
  };
  const tints = TINTS.map((t) => {
    const b = dot(t.name, () => { picking = false; set({ color: t.id }, true); });
    b.dataset.tint = t.id;
    b.style.background = `rgb(${t.rgb})`;
    return b;
  });
  // The first click uses the last color picked (or starts from the current tint) and opens the picker.
  const any = dot(GUIDE_LABELS.any, () => {
    picking = !(picking && isHex(r.color));
    const color = hexNow();
    picker.set(color);
    set({ color, customColor: color }, true);
  });
  any.className = 'cp-any';
  any.setAttribute('aria-controls', 'gd-pick');
  $('gd-colors').append(...tints, any);

  for (const el of [width, height, strength, dimming, position]) glideOnClick(el, moves);
  // Width and Height belong to the mode: each remembers its own.
  width.addEventListener('input', () => set({ [widthKey(r)]: valueOf(width) }));
  height.addEventListener('input', () => set({ [heightKey(r)]: valueOf(height) }));
  strength.addEventListener('input', () => set({ opacity: valueOf(strength) }));
  dimming.addEventListener('input', () => set({ dimness: valueOf(dimming) }));
  position.addEventListener('input', () => set({ position: valueOf(position) }));
  follow.addEventListener('change', () => set({ mode: follow.checked ? 'follow' : 'fixed' }, true));

  let shown: RulerSettings['style'] | null = null;
  function render(): void {
    const animate = shown !== null && moves();
    const rows = new Set(guideRows(r, picking));
    for (const el of card.querySelectorAll<HTMLElement>('[data-row]')) showRow(el, rows.has(el.dataset.row as GuideRow), animate);
    const jump = shown !== r.style; // the other mode has its own sizes
    if (jump) {
      hint.textContent = guideHint(r);
      if (shown) hint.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
      shown = r.style;
      kinds.style.setProperty('--i', r.style === 'focus' ? '1' : '0');
      for (const b of kinds.querySelectorAll('input')) b.checked = b.value === r.style;
    }
    const own = isHex(r.color);
    for (const b of tints) b.setAttribute('aria-pressed', String(b.dataset.tint === r.color));
    any.setAttribute('aria-pressed', String(own));
    any.setAttribute('aria-expanded', String(rows.has('pick')));
    any.classList.toggle('on', own);
    if (own) any.style.setProperty('--any', r.color);
    const range = (el: HTMLInputElement, lim: { min: number; max: number; step: number }, v: number, text: string) => {
      if (el.step !== 'any') Object.assign(el, { min: lim.min, max: lim.max, step: lim.step }); // 'any': on its way (tween.ts)
      setRange(el, v, animate && jump);
      el.setAttribute('aria-valuetext', text);
      $(`${el.id}-v`).textContent = text;
    };
    const w = r[widthKey(r)], h = r[heightKey(r)];
    range(width, RULER_LIMITS.width, w, widthText(w));
    range(height, RULER_LIMITS.height, h, `${h}px`);
    range(strength, RULER_LIMITS.opacity, r.opacity, `${r.opacity}%`);
    range(dimming, RULER_LIMITS.dimness, r.dimness, `${r.dimness}%`);
    range(position, RULER_LIMITS.position, r.position, `${r.position}%`);
    follow.checked = r.mode === 'follow';
  }
  render();
  onSettingsChanged((s) => {
    if (busy()) return;
    const color = r.color;
    r = s.ruler;
    // A color picked elsewhere: an open picker shows it.
    if (r.color !== color) { if (isHex(r.color)) picker.set(r.color); else picking = false; }
    render();
  });
}
