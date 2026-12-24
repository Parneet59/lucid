// Reading view colors. A theme is three colors (background, text, accent);
// everything else (secondary text, links, borders, code, Lucid's own panels)
// is worked out from them, so built-in and custom themes behave the same.
// Themes are colors only: fonts and spacing live in Typography.
import { isHex, TINTS } from './settings';

export interface ThemeColors { bg: string; fg: string; accent: string }
export interface ColorTheme extends ThemeColors { id: string; name: string }

export type BuiltInThemeId = 'default' | 'light' | 'dark' | 'yellow' | 'blue' | 'contrast' | 'lowlight' | 'lowdark' | 'sepia';

export const BUILT_IN_THEMES: ColorTheme[] = [
  // Auto (the default; its id stays 'default' so saved choices carry over) follows the system:
  // Light's colors by day, Dark's at night (user, 2026-12-21). These are its daytime colors.
  { id: 'default', name: 'Auto', bg: '#ffffff', fg: '#1f1f1f', accent: '#4f46e5' },
  { id: 'light', name: 'Light', bg: '#ffffff', fg: '#1f1f1f', accent: '#4f46e5' },
  { id: 'dark', name: 'Dark', bg: '#1f2125', fg: '#e1e3e5', accent: '#a5b4fc' },
  { id: 'sepia', name: 'Sepia', bg: '#f4ecd8', fg: '#3b2f1e', accent: '#8a4f0e' },
  { id: 'yellow', name: 'Yellow', bg: '#ffefc4', fg: '#211e1f', accent: '#8a5300' },
  { id: 'blue', name: 'Blue', bg: '#d2e3fb', fg: '#1e2121', accent: '#1d4ed8' },
  { id: 'contrast', name: 'High contrast', bg: '#000000', fg: '#ffff00', accent: '#7fdcff' },
  // Soft: low contrast on purpose, for readers who find full contrast glaring (text still above 4.5:1).
  { id: 'lowlight', name: 'Soft light', bg: '#dcd2ca', fg: '#615046', accent: '#4a4288' },
  { id: 'lowdark', name: 'Soft dark', bg: '#312b26', fg: '#9b958e', accent: '#c9a46a' },
];

// Is the system set to dark mode? (Auto follows it.)
export function systemDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

export const THEME_ORDER: { id: BuiltInThemeId; name: string }[] = [
  ...BUILT_IN_THEMES.map((t) => ({ id: t.id as BuiltInThemeId, name: t.name })),
];

export interface Appearance {
  theme: string;              // a built-in id, a custom theme's id, or 'draft'
  custom: ColorTheme[];       // the reader's own themes (built-ins are never changed)
  draft?: ThemeColors;        // Custom's colors, kept while another theme is in use
}

const KEY = 'appearance';
export const DEFAULT_APPEARANCE: Appearance = { theme: 'default', custom: [] };

// Earlier versions kept the theme inside text settings.
const OLD_THEME: Record<string, string> = { light: 'default', sepia: 'sepia', dark: 'dark', contrast: 'contrast', lowglare: 'lowdark' };

export async function loadAppearance(oldTheme?: string): Promise<Appearance> {
  const got = (await chrome.storage.local.get(KEY))[KEY] as Partial<Appearance> | undefined;
  if (!got) return { ...DEFAULT_APPEARANCE, theme: (oldTheme && OLD_THEME[oldTheme]) || 'default' };
  return normalizeAppearance(got);
}

export function normalizeAppearance(a: Partial<Appearance>): Appearance {
  const custom = (a.custom ?? []).filter((t) => t && typeof t.id === 'string' && isHex(t.bg) && isHex(t.fg) && isHex(t.accent))
    .map((t) => ({ id: t.id, name: String(t.name || 'My theme').slice(0, 40), bg: t.bg, fg: t.fg, accent: t.accent }));
  const draft = a.draft && isHex(a.draft.bg) && isHex(a.draft.fg) && isHex(a.draft.accent) ? a.draft : undefined;
  let theme = typeof a.theme === 'string' ? a.theme : 'default';
  const known = BUILT_IN_THEMES.some((t) => t.id === theme) || custom.some((t) => t.id === theme) || (theme === 'draft' && !!draft);
  if (!known) theme = 'default';
  return { theme, custom, ...(draft ? { draft } : {}) };
}

export async function saveAppearance(a: Appearance): Promise<void> {
  await chrome.storage.local.set({ [KEY]: a });
}

export function onAppearanceChanged(fn: (a: Appearance) => void): () => void {
  const l = (c: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && c[KEY]?.newValue) fn(normalizeAppearance(c[KEY].newValue as Partial<Appearance>));
  };
  chrome.storage.onChanged.addListener(l);
  return () => chrome.storage.onChanged.removeListener(l);
}

// The colors in effect for a choice.
export function resolveTheme(a: Appearance): ColorTheme {
  if (a.theme === 'draft' && a.draft) return { id: 'draft', name: 'Custom', ...a.draft };
  const custom = a.custom.find((t) => t.id === a.theme);
  if (custom) return custom;
  const t = BUILT_IN_THEMES.find((x) => x.id === a.theme) ?? BUILT_IN_THEMES[0];
  if (t.id !== 'default') return t;
  const by = BUILT_IN_THEMES.find((x) => x.id === (systemDark() ? 'dark' : 'light'))!;
  return { ...by, id: t.id, name: t.name };
}

// ---------- color maths ----------

export { isHex };

// Hue 0-359, saturation and brightness 0-1 (the color pickers).
export function hexToHsv(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, max ? d / max : 0, max];
}
export function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return `#${[f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
}

type RGB = [number, number, number];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const hexOf = (c: RGB) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
// t = 0 gives a, t = 1 gives b.
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a), y = rgb(b);
  return hexOf([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB);
}
const alpha = (hex: string, a: number) => `rgba(${rgb(hex).join(', ')}, ${a})`;

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// WCAG contrast ratio, 1 to 21.
export function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

export const isDarkBg = (bg: string) => luminance(bg) < 0.2;

// Moves a color toward `to` until it reads against bg at `ratio` (or as close as it gets).
function readable(c: string, bg: string, to: string, ratio: number): string {
  let out = c;
  for (let t = 0.1; contrast(out, bg) < ratio && t <= 1; t += 0.1) out = mix(c, to, t);
  return out;
}

function selectionBar(bg: string, fg: string, dark: boolean): Record<string, string> {
  const bar = dark ? mix(bg, fg, 0.18) : fg;
  const ink = dark ? readable(fg, bar, '#ffffff', 4.5) : readable(bg, bar, '#ffffff', 4.5);
  return {
    '--sel-bar': bar, '--sel-bar-fg': ink, '--sel-bar-hover': alpha(ink, dark ? 0.12 : 0.14),
    '--sel-bar-edge': alpha(ink, dark ? 0.16 : 0.14), // a fine edge just inside the toolbar
    '--sel-bar-shadow': dark ? '0 10px 28px rgba(0,0,0,.45)' : '0 10px 28px rgba(0,0,0,.22)',
  };
}

// ---------- highlight colors per theme ----------
// The same five highlighter colors on every theme, each tuned so it (1) keeps the text on it
// readable, (2) stands out from the page, and (3) stays apart from the other four (user, 2026-12-17).
// Solid colors, so the article and the Highlights tab show exactly the same thing.
const DEEP: Record<string, string> = { yellow: '#facc15', green: '#4abe5a', blue: '#3b8cf0', pink: '#f05aa0', purple: '#966ef0' };

function oklab(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function colorDistance(a: string, b: string): number {
  const x = oklab(a), y = oklab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}
export const HL_TEXT = 4.5, HL_FROM_PAGE = 0.07, HL_APART = 0.045;

export function highlightTints(bg: string, fg: string): Record<string, string> {
  const dark = isDarkBg(bg);
  // Text on a highlight stays at 4.5:1 (or, on a low-contrast theme, close to the theme's own contrast).
  const minText = Math.min(HL_TEXT, contrast(fg, bg) * 0.92);
  const picked: string[] = [];
  const out: Record<string, string> = {};
  for (const t of TINTS) {
    const soft = hexOf(t.rgb.split(',').map(Number) as RGB);
    const tries: string[] = [];
    const steps = dark ? [0.32, 0.4, 0.48, 0.56, 0.24, 0.18, 0.7, 0.85] : [0.55, 0.65, 0.75, 0.85, 1, 0.45, 0.35];
    // On dark pages, shaded versions of the hue too, so light text keeps its contrast on low-contrast themes.
    const deep = DEEP[t.id];
    // Shaded (dark pages) or lightened (light pages) versions of the hue too, so the text keeps
    // its contrast on low-contrast themes while the color still shows.
    const bases = dark
      ? [soft, deep, mix(deep, '#000000', 0.35), mix(deep, '#000000', 0.55), mix(deep, '#000000', 0.7)]
      : [soft, deep, mix(deep, '#ffffff', 0.35), mix(deep, '#ffffff', 0.55)];
    for (const base of bases) for (const a of steps) tries.push(mix(bg, base, a));
    const apart = (c: string) => picked.every((p) => colorDistance(c, p) >= HL_APART);
    const score = (c: string) => (contrast(fg, c) >= minText ? 0 : 4) + (colorDistance(c, bg) >= HL_FROM_PAGE ? 0 : 2) + (apart(c) ? 0 : 1);
    let best = tries[0];
    for (const c of tries) { if (score(c) < score(best)) best = c; if (score(best) === 0) break; }
    if (score(best) > 0) {
      // Nothing meets every rule (low-contrast themes): keep the text readable and make the color as
      // visible and as distinct as the theme allows.
      const ok = tries.filter((c) => contrast(fg, c) >= minText);
      const worth = (c: string) => Math.min(colorDistance(c, bg), HL_FROM_PAGE) + Math.min(...picked.map((p) => colorDistance(c, p)), HL_APART);
      if (ok.length) best = ok.reduce((a, b) => (worth(b) > worth(a) ? b : a));
    }
    picked.push(best);
    out[`--hl-${t.id}`] = best;
  }
  return out;
}

function sidePanel(bg: string, fg: string, accent: string, dark: boolean): Record<string, string> {
  // Light themes: white, or the theme's own color lifted toward white (user, 2026-12-22). Dark themes as before.
  const surface = dark ? mix(bg, '#ffffff', 0.04) : mix(bg, '#ffffff', 0.65);
  return {
    '--side-surface': surface, '--side-fg': readable(fg, surface, dark ? '#ffffff' : '#000000', 4.5),
    '--side-muted': readable(mix(fg, surface, 0.32), surface, fg, 4.5),
    '--side-accent': readable(accent, surface, fg, 4.5),
    '--side-border': alpha(fg, dark ? 0.16 : 0.14), '--side-hover': alpha(fg, dark ? 0.08 : 0.06),
  };
}

// Reader View's toolbar (user, 2026-12-24): the player's box (fill, ink; hover for its buttons), the bare icons,
// the accent they take when hovered (on the player's fill) or on, and the icon on a square of that accent (onAccent: the page's
// own color, which the accent is readable against). White pages get Lucid's lavender and indigo;
// any other page, tints of a color from the theme itself. `dim` is how much the Focus window darkens the page
// (0 to 1). Works from any page, custom colors included: icons keep 4.5:1 in every state.
export interface ToolbarTones { fill: string; ink: string; hover: string; hoverInk: string; bare: string; accent: string; accentInk: string; onAccent: string }
const chroma = (c: string) => { const [, a, b] = oklab(c); return Math.hypot(a, b); };
const hueApart = (x: string, y: string) => { // degrees
  const [, a, b] = oklab(x), [, c, d] = oklab(y);
  const h = Math.abs(Math.atan2(b, a) - Math.atan2(d, c)) * 180 / Math.PI;
  return Math.min(h, 360 - h);
};
const COLORED = 0.012;
const isWhitePage = (bg: string) => luminance(bg) > 0.9 && chroma(bg) < COLORED;

// The color the toolbar is tinted with. The theme's accent, unless it's from another color family than the page
// (Soft light's is purple on beige): then the text color, or a deeper version of the page's own.
function toolbarTint({ bg, fg, accent }: ThemeColors): string {
  if (chroma(bg) < COLORED) return chroma(fg) > 0.1 ? fg : accent; // black, gray: High contrast is its yellow text
  const near = [accent, fg].find((c) => chroma(c) >= COLORED && hueApart(c, bg) <= 50);
  if (near) return near;
  const [h] = hexToHsv(bg);
  return isDarkBg(bg) ? hsvToHex(h, 0.45, 0.85) : hsvToHex(h, 0.7, 0.45);
}

export function toolbarTones(t: ThemeColors, dim = 0): ToolbarTones {
  const { bg, fg } = t;
  if (!dim && isWhitePage(bg)) return { fill: '#e0e7ff', ink: '#4f46e5', hover: '#c7d2fe', hoverInk: '#4338ca', bare: readable(fg, bg, '#000000', 4.5), accent: '#4f46e5', accentInk: '#4f46e5', onAccent: bg };
  const page = mix(bg, '#000000', dim);
  const extreme = contrast('#ffffff', page) >= contrast('#000000', page) ? '#ffffff' : '#000000';
  const other = extreme === '#ffffff' ? '#000000' : '#ffffff';
  // The page's text color, or its background once the page is dimmed under it.
  const own = [fg, bg].find((c) => contrast(c, page) >= 4.5) ?? readable(fg, page, extreme, 4.5);
  const tint = readable(isWhitePage(bg) ? '#a5b4fc' : toolbarTint(t), page, extreme, 4.5);
  // Tints, unless a mid-tone page leaves the icons no room for that: then steps away from the icons.
  let fill = mix(page, tint, 0.2), hover = mix(page, tint, 0.36);
  if (contrast(extreme, hover) < 4.6) { fill = mix(page, other, 0.14); hover = mix(page, other, 0.32); }
  const ink = readable(own, fill, extreme, 4.5);
  return { fill, ink, hover, hoverInk: readable(ink, hover, extreme, 4.5), bare: own, accent: tint, accentInk: readable(tint, fill, extreme, 4.5), onAccent: page };
}

// The frame around a section about to be removed (user, 2026-12-24): the truest red that stands out from the page,
// lighter on dark pages and deeper on light or colored ones. A page close to red itself gets the clearest shade there is.
const REDS = ['#dc2626', '#ef4444', '#b91c1c', '#f87171', '#991b1b', '#fca5a5', '#7f1d1d', '#fecaca', '#450a0a'];
export function removeRed(bg: string): string {
  return REDS.find((c) => contrast(c, bg) >= 4.5) ?? REDS.find((c) => contrast(c, bg) >= 3) ?? REDS.reduce((a, b) => (contrast(b, bg) > contrast(a, bg) ? b : a));
}

// Every color the reading view and its panels use, from the three a theme sets.
export function themeVars(t: ThemeColors): Record<string, string> {
  const { bg, fg, accent } = t;
  const dark = isDarkBg(bg);
  const link = readable(accent, bg, fg, 4.5);
  const muted = readable(mix(fg, bg, 0.32), bg, fg, 4.5);
  return {
    '--bg': bg, '--fg': fg, '--muted': muted, '--line': mix(bg, fg, 0.14), '--link': link, '--code': mix(bg, fg, 0.06),
    '--ui-surface': dark ? mix(bg, '#ffffff', 0.05) : mix(bg, '#ffffff', 0.65), '--ui-fg': fg,
    '--ui-muted': muted, '--ui-border': alpha(fg, dark ? 0.14 : 0.12), '--ui-hover': alpha(fg, dark ? 0.08 : 0.06),
    '--ui-soft': mix(bg, fg, 0.05), '--accent': link, '--accent-soft': alpha(accent, dark ? 0.2 : 0.13),
    '--ui-shadow': dark ? '0 18px 44px rgba(0,0,0,.5)' : '0 18px 44px rgba(15,23,42,.14), 0 2px 6px rgba(15,23,42,.06)',
    '--bar': dark ? mix(bg, '#ffffff', 0.12) : '#111827', '--bar-fg': dark ? mix(fg, '#ffffff', 0.4) : '#f9fafb',
    '--sel': alpha(accent, dark ? 0.38 : 0.26), '--remove': removeRed(bg),
    // The selection toolbar takes the theme's colors (user, 2026-12-15): on a light page
    // it's drawn in the page's own text color; on a dark one it's a lifted surface of the
    // page with a fine edge, so it never sinks into the background. Text stays at 4.5:1.
    ...selectionBar(bg, fg, dark),
    // Reader View's side panel (Outline, Highlights) takes the theme too (user, 2026-12-17): a
    // surface a shade off the page, the page's text, and grays and accent kept at 4.5:1 on it.
    ...sidePanel(bg, fg, accent, dark),
    // Highlights: each color tuned to this theme (same in the article and the Highlights tab).
    '--hl-a': dark ? '.32' : '.55',
    ...highlightTints(bg, fg),
    ...(dark
      ? { '--ok': '#4ade80', '--info': '#93c5fd', '--warn': '#fbbf24', '--err': '#fca5a5' }
      : { '--ok': '#15803d', '--info': '#1d4ed8', '--warn': '#b45309', '--err': '#b91c1c' }),
  };
}

// How readable the text and the links are: shown under Custom's colors.
type Verdict = { tone: 'ok' | 'warn' | 'err'; text: string };
export function contrastVerdict(t: ThemeColors): Verdict[] {
  const say = (r: number) => `${r.toFixed(1)}:1`;
  const text = contrast(t.fg, t.bg), link = contrast(t.accent, t.bg);
  const own: Verdict = text >= 7 ? { tone: 'ok', text: `Text contrast ${say(text)}, excellent (WCAG AAA).` }
    : text >= 4.5 ? { tone: 'ok', text: `Text contrast ${say(text)}, passes WCAG AA.` }
      : text >= 3 ? { tone: 'warn', text: `Text contrast ${say(text)}, tiring for long reading. Aim for 4.5:1.` }
        : { tone: 'err', text: `Text contrast ${say(text)}, hard to read. Pick colors further apart.` };
  if (link >= 4.5) return [own, { tone: 'ok', text: `Link contrast ${say(link)}, passes WCAG AA.` }];
  // Links on the page are moved toward the text color until they read (themeVars): say so.
  const shown = contrast(readable(t.accent, t.bg, t.fg, 4.5), t.bg);
  return [own, shown >= 4.5 ? { tone: 'ok', text: `Link contrast ${say(link)}, so Lucid makes links a bit stronger to read.` }
    : { tone: 'warn', text: `Link contrast ${say(link)}, may be hard to spot.` }];
}
