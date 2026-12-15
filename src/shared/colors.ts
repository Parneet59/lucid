// Reading view colours. A theme is three colours (background, text, accent);
// everything else (secondary text, links, borders, code, Lucid's own panels)
// is worked out from them, so built-in and custom themes behave the same.
// Themes are colours only: fonts and spacing live in Typography.

export interface ThemeColors { bg: string; fg: string; accent: string }
export interface ColorTheme extends ThemeColors { id: string; name: string }

export type BuiltInThemeId = 'default' | 'light' | 'dark' | 'yellow' | 'blue' | 'contrast' | 'lowlight' | 'lowdark' | 'sepia';

export const BUILT_IN_THEMES: ColorTheme[] = [
  { id: 'default', name: 'Default', bg: '#f8fcf1', fg: '#191d15', accent: '#4f46e5' },
  { id: 'light', name: 'Light', bg: '#ffffff', fg: '#1f1f1f', accent: '#4f46e5' },
  { id: 'dark', name: 'Dark', bg: '#1f2125', fg: '#e1e3e5', accent: '#a5b4fc' },
  { id: 'yellow', name: 'Yellow', bg: '#ffefc4', fg: '#211e1f', accent: '#8a5300' },
  { id: 'blue', name: 'Blue', bg: '#d2e3fb', fg: '#1e2121', accent: '#1d4ed8' },
  { id: 'contrast', name: 'High contrast', bg: '#1f2125', fg: '#ffff00', accent: '#7fdcff' },
  { id: 'lowlight', name: 'Low contrast light', bg: '#dcd2ca', fg: '#615046', accent: '#5e55a0' },
  { id: 'lowdark', name: 'Low contrast dark', bg: '#312b26', fg: '#9b958e', accent: '#c9a46a' },
  { id: 'sepia', name: 'Sepia', bg: '#f4ecd8', fg: '#3b2f1e', accent: '#9a5b13' },
];

export const THEME_ORDER: { id: BuiltInThemeId; name: string }[] = [
  ...BUILT_IN_THEMES.map((t) => ({ id: t.id as BuiltInThemeId, name: t.name })),
];

export interface Appearance {
  theme: string;              // a built-in id, a custom theme's id, or 'draft'
  custom: ColorTheme[];       // the reader's own themes (built-ins are never changed)
  draft?: ThemeColors;        // colours being customised, not saved as a theme yet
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

// The colours in effect for a choice.
export function resolveTheme(a: Appearance): ColorTheme {
  if (a.theme === 'draft' && a.draft) return { id: 'draft', name: 'Custom', ...a.draft };
  const custom = a.custom.find((t) => t.id === a.theme);
  if (custom) return custom;
  return BUILT_IN_THEMES.find((t) => t.id === a.theme) ?? BUILT_IN_THEMES[0];
}

// ---------- colour maths ----------

export function isHex(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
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

// Moves a colour toward `to` until it reads against bg at `ratio` (or as close as it gets).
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

// Every colour the reading view and its panels use, from the three a theme sets.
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
    '--sel': alpha(accent, dark ? 0.38 : 0.26),
    // The selection toolbar takes the theme's colours (user, 2026-12-15): on a light page
    // it's drawn in the page's own text colour; on a dark one it's a lifted surface of the
    // page with a fine edge, so it never sinks into the background. Text stays at 4.5:1.
    ...selectionBar(bg, fg, dark),
    ...(dark
      ? { '--ok': '#4ade80', '--info': '#93c5fd', '--warn': '#fbbf24', '--err': '#fca5a5' }
      : { '--ok': '#15803d', '--info': '#1d4ed8', '--warn': '#b45309', '--err': '#b91c1c' }),
  };
}

// How readable the text is: shown under Customize colours.
export function contrastVerdict(t: ThemeColors): { tone: 'ok' | 'warn' | 'err'; text: string } {
  const r = contrast(t.fg, t.bg);
  const n = `${r.toFixed(1)}:1`;
  if (r < 3) return { tone: 'err', text: `Text is hard to read on this background (${n}). Pick colours further apart.` };
  if (r < 4.5) return { tone: 'warn', text: `Low contrast (${n}). Fine for headings, tiring for long reading.` };
  if (contrast(t.accent, t.bg) < 3) return { tone: 'warn', text: `Text reads well (${n}), but links may be hard to spot.` };
  return { tone: 'ok', text: `Good contrast (${n}).` };
}
