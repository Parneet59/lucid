// Presets, the default preset and per-site rules, all in chrome.storage.local.

export type FontFamily = 'serif' | 'sans' | 'mono' | 'hyperlegible' | 'dyslexic' | 'verdana' | 'book';
export type Theme = 'light' | 'sepia' | 'dark' | 'contrast' | 'lowglare';

export const THEMES: [Theme, string][] = [['light', 'Light'], ['sepia', 'Sepia'], ['dark', 'Dark'], ['contrast', 'High contrast'], ['lowglare', 'Low glare']];

export interface Typography {
  font: FontFamily;
  fontSize: number;      // px
  lineHeight: number;    // unitless
  width: number;         // Page width: the longest a line can be, in ch so it grows with the text size (0 = the whole window)
  theme: Theme;
  letterSpacing: number; // em
  wordSpacing: number;   // em
  paraSpacing: number;   // space after each paragraph, em (up to 2x the font size)
  anchors: boolean;      // bold the start of each word (Bionic-style)
}

export interface Preset {
  id: string;
  name: string;
  builtIn?: boolean;
  typography: Typography;
}

export interface SiteRule {
  presetId?: string;
  typography?: Typography; // "Save these preferences" → This site
  autoOpen?: boolean;
}

// Where saved text preferences apply. The most specific one wins.
export type SaveScope = 'page' | 'site' | 'everywhere';

// Reading guide: turned on per tab; these options are remembered.
// Two modes, each with its own size: a Tinted line (a strip of color over the line)
// or a Focus window (a clear area with everything else dimmed).
export type GuideStyle = 'ruler' | 'focus'; // Tinted line | Focus window
export interface RulerSettings {
  style: GuideStyle;
  mode: 'follow' | 'fixed'; // follow the pointer, or stay put while you scroll
  position: number;         // fixed guide's center, % of window height
  lineWidth: number;        // Tinted line, px; at RULER_LIMITS.width.max it spans the window
  lineHeight: number;
  focusWidth: number;       // Focus window, px; the same maximum
  focusHeight: number;
  color: GuideColor;        // Tinted line
  customColor?: `#${string}`; // the last color picked with "Any color", so it comes back
  opacity: number;          // Tinted line: tint strength, %
  dimness: number;          // Focus window: how dark the rest gets, %
}
export type GuideColor = TintColor | `#${string}`;

// Shared highlighter colors (Line ruler and highlights). RGB, used with alpha.
export type TintColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple';
export const TINTS: { id: TintColor; name: string; rgb: string }[] = [
  { id: 'yellow', name: 'Yellow', rgb: '255, 226, 90' },
  { id: 'green', name: 'Green', rgb: '134, 220, 140' },
  { id: 'blue', name: 'Blue', rgb: '120, 185, 255' },
  { id: 'pink', name: 'Pink', rgb: '255, 150, 200' },
  { id: 'purple', name: 'Purple', rgb: '190, 160, 255' },
];
export const isTint = (c: unknown): c is TintColor => TINTS.some((t) => t.id === c);
export const tintRgb = (c: string | undefined) => (TINTS.find((t) => t.id === c) ?? TINTS[0]).rgb;

// A whole color code, #rrggbb. (Here rather than in colors.ts, which reads this file.)
export function isHex(v: unknown): v is `#${string}` {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
}

// The guide's color as "r, g, b": one of the shared tints, or any color the reader picked.
export const guideRgb = (c: GuideColor) => (isHex(c) ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(', ') : tintRgb(c));

export const RULER_LIMITS = {
  height: { min: 16, max: 240, step: 4 },
  position: { min: 10, max: 90, step: 1 },
  opacity: { min: 10, max: 100, step: 5 },
  dimness: { min: 10, max: 100, step: 5 },
  width: { min: 80, max: 1000, step: 10 }, // the maximum is "Full": edge to edge
} as const;

// Both modes start at Full width and about one line high (user, 2026-12-23).
export const DEFAULT_RULER: RulerSettings = {
  style: 'ruler', mode: 'follow', position: 40, lineWidth: 1000, lineHeight: 32, focusWidth: 1000, focusHeight: 32, color: 'yellow', opacity: 55, dimness: 70,
};

// Older versions had a line/word style plus separate dim and color options.
// Dimming (or a word pill that dimmed) becomes the Focus window; the rest a Tinted line.
// Later versions had one height, and a width only for a "few words" span; the whole line is now Full width.
type OldRuler = Omit<Partial<RulerSettings>, 'style' | 'color'> & { style?: string; dim?: boolean; color?: string; span?: string; width?: number; height?: number; wordWidth?: number };
export function normalizeRuler(r: OldRuler | undefined): RulerSettings {
  const d = DEFAULT_RULER;
  const num = (v: unknown, fb: number, lim: { min: number; max: number }) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(lim.min, Math.min(lim.max, v)) : fb;
  const style: GuideStyle = r?.style === 'focus' || (r?.style !== 'ruler' && !!r?.dim) ? 'focus' : 'ruler';
  // With "no color", the old opacity slider set how dark the dimming was.
  const oldDim = r?.dim && r?.color === 'none' ? r.opacity : undefined;
  const words = r?.span === 'words' || (r?.span === undefined && r?.style === 'word');
  const oldWidth = words ? r?.width ?? r?.wordWidth : r?.span === 'line' ? RULER_LIMITS.width.max : undefined;
  return {
    style,
    mode: r?.mode === 'fixed' ? 'fixed' : 'follow',
    position: num(r?.position, d.position, RULER_LIMITS.position),
    lineWidth: num(r?.lineWidth ?? (style === 'ruler' ? oldWidth : undefined), d.lineWidth, RULER_LIMITS.width),
    lineHeight: num(r?.lineHeight ?? r?.height, d.lineHeight, RULER_LIMITS.height),
    focusWidth: num(r?.focusWidth ?? (style === 'focus' ? oldWidth : undefined), d.focusWidth, RULER_LIMITS.width),
    focusHeight: num(r?.focusHeight ?? r?.height, d.focusHeight, RULER_LIMITS.height),
    color: isTint(r?.color) || isHex(r?.color) ? r!.color as GuideColor : d.color,
    ...(isHex(r?.customColor) ? { customColor: r!.customColor } : {}),
    opacity: num(r?.color === 'none' ? undefined : r?.opacity, d.opacity, RULER_LIMITS.opacity),
    dimness: num(r?.dimness ?? oldDim, d.dimness, RULER_LIMITS.dimness),
  };
}

export type MotionChoice = 'system' | 'reduce' | 'full';

export interface Settings {
  presets: Preset[];
  defaultPresetId: string;
  siteRules: Record<string, SiteRule>; // keyed by hostname
  ruler: RulerSettings;
  dock: DockTools;
  motion: MotionChoice;   // 'system' follows the system's reduce-motion setting; 'reduce' or 'full' is the reader's own choice
  underlineLinks: boolean; // links in reading view are underlined, not shown by color alone
  bigCursor: boolean;     // Reader View shows a larger pointer (Accessibility; off by default)
  letterKeys: boolean;    // single-letter shortcuts: M, and E, S, H… on selected text (Accessibility; on by default)
  rememberPlace: boolean; // remember the paragraph you were reading in each article (this device only)
  aiTools: boolean;       // popup + Settings "AI tools": Explain, Simplify, Ask, Translate and Summary (on by default)
  pageToolbar: boolean;   // the popup's Floating toolbar button: Lucid's dock on pages where Lucid runs (off by default)
  defaultTypography?: Typography;            // "Save these preferences" → Everywhere
  pageTypography: Record<string, Typography>; // "Save these preferences" → This page (by article URL)
}

// Which tools the dock shows on the page, in what order. Settings (the gear)
// is always there. Reading view's header shows the same tools in the same
// order, plus Text settings (with presets) after them.
export type DockToolId = 'read' | 'listen' | 'ruler' | 'panel';
export interface DockTools { order: DockToolId[]; hidden: DockToolId[] }
/** Storage key: is the floating toolbar open in full (true) or folded to the circle? */
export const DOCK_EXPANDED_KEY = 'dockExpanded';
export const DOCK_TOOLS: { id: DockToolId; name: string }[] = [
  { id: 'read', name: 'Reader View' }, // the same names as the popup's cards
  { id: 'listen', name: 'Read aloud' },
  { id: 'ruler', name: 'Reading guide' },
  { id: 'panel', name: 'Outline' },
];
export const DEFAULT_DOCK: DockTools = { order: DOCK_TOOLS.map((t) => t.id), hidden: [] };

// Saved order, with any tools added since appended, and unknown ids dropped.
function normalizeDock(d: Partial<DockTools> | undefined): DockTools {
  const known = new Set<string>(DOCK_TOOLS.map((t) => t.id));
  const order = (d?.order ?? []).filter((id, i, a) => known.has(id) && a.indexOf(id) === i) as DockToolId[];
  for (const t of DOCK_TOOLS) if (!order.includes(t.id)) order.push(t.id);
  const hidden = (d?.hidden ?? []).filter((id) => known.has(id)) as DockToolId[];
  return { order, hidden };
}

export const FONT_STACKS: Record<FontFamily, string> = {
  serif: "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
  hyperlegible: "'Lucid Atkinson Hyperlegible', system-ui, sans-serif",
  dyslexic: "'Lucid OpenDyslexic', 'Comic Sans MS', sans-serif",
  verdana: "Verdana, Geneva, 'DejaVu Sans', sans-serif",
  book: "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', 'URW Palladio L', serif",
};

// Fonts in the Appearance panel, in order.
export const FONTS: [FontFamily, string][] = [
  ['sans', 'Sans-serif'], ['serif', 'Serif'], ['hyperlegible', 'Atkinson Hyperlegible'], ['dyslexic', 'OpenDyslexic'],
  ['verdana', 'Verdana'], ['book', 'Book'], ['mono', 'Monospace'],
];

// Named choices shown in Appearance and Settings.
export const LINE_HEIGHTS: [string, number][] = [['Standard', 1.6], ['Loose', 1.9], ['Very loose', 2.2]];
export const LETTER_SPACINGS: [string, number][] = [['Standard', 0], ['Wide', 0.05], ['Very wide', 0.1]];
export const PAGE_WIDTHS: [string, number][] = [['Narrow', 55], ['Standard', 70], ['Wide', 85], ['Full', 0]];

export const LIMITS = {
  fontSize: { min: 12, max: 40, step: 1 },
  lineHeight: { min: 1.1, max: 2.6, step: 0.1 },
  width: { min: 0, max: 85, step: 15 },
  letterSpacing: { min: 0, max: 0.3, step: 0.01 },
  wordSpacing: { min: 0, max: 0.6, step: 0.02 },
  paraSpacing: { min: 0.5, max: 2, step: 0.1 },
} as const;

// Past this many characters per line, long lines get harder to follow.
export const COMFY_LINE = 80;

const base: Typography = {
  font: 'serif', fontSize: 20, lineHeight: 1.6, width: 70, theme: 'light',
  letterSpacing: 0, wordSpacing: 0, paraSpacing: 1, anchors: false,
};

export const BUILT_IN_PRESETS: Preset[] = [
  { id: 'classic', name: 'Classic', builtIn: true, typography: { ...base } },
  { id: 'night', name: 'Night', builtIn: true, typography: { ...base, font: 'sans', fontSize: 19, lineHeight: 1.7, theme: 'dark' } },
  { id: 'compact', name: 'Compact', builtIn: true, typography: { ...base, font: 'sans', fontSize: 16, lineHeight: 1.5 } },
  {
    id: 'dyslexia', name: 'Dyslexia', builtIn: true,
    // Wider spacing, shorter lines, warm background, dyslexia-friendly font.
    typography: { ...base, font: 'dyslexic', fontSize: 19, lineHeight: 1.9, width: 55, theme: 'sepia', letterSpacing: 0.02, wordSpacing: 0.12 },
  },
  // Word anchors stay off by default everywhere else; this preset turns them on.
  { id: 'bionic', name: 'Bionic reading', builtIn: true, typography: { ...base, font: 'sans', fontSize: 19, lineHeight: 1.7, anchors: true } },
  { id: 'large', name: 'Large print', builtIn: true, typography: { ...base, fontSize: 26, lineHeight: 1.75, theme: 'sepia' } },
];

// The Focus preset was removed (the Reading guide's Focus window does that job).
// Anything that pointed at it, or saved exactly its settings, falls back to the default.
// Paragraph focus (dim every paragraph but one) went with it: anyone who had it
// on gets the Reading guide's Focus window instead.
type OldTypography = Partial<Typography> & { focus?: boolean };
const REMOVED_PRESETS: Record<string, OldTypography> = {
  focus: { ...base, font: 'hyperlegible', fontSize: 21, lineHeight: 1.75, width: 640, focus: true },
};
const isRemovedPreset = (t: OldTypography | undefined) => !!t &&
  Object.values(REMOVED_PRESETS).some((r) => (Object.keys(r) as (keyof OldTypography)[]).every((k) => r[k] === t[k]));
function cleanTypography(t: OldTypography): Typography {
  const { focus: _gone, ...rest } = { ...base, ...t };
  return { ...rest, width: pageWidth(rest.width) };
}
// Page width used to be a column width in px (400-1200); those become the nearest named width.
function pageWidth(w: unknown): number {
  if (typeof w !== 'number' || !Number.isFinite(w)) return base.width;
  if (w > LIMITS.width.max) return w <= 650 ? 55 : w <= 720 ? 70 : 85;
  return PAGE_WIDTHS.some(([, x]) => x === w) ? w : base.width;
}

export const DEFAULT_SETTINGS: Settings = {
  presets: BUILT_IN_PRESETS,
  defaultPresetId: 'classic',
  siteRules: {},
  ruler: DEFAULT_RULER,
  dock: DEFAULT_DOCK,
  motion: 'system',
  underlineLinks: true,
  bigCursor: false,
  letterKeys: true,
  rememberPlace: true,
  aiTools: true,
  pageToolbar: false,
  pageTypography: {},
};

const KEY = 'settings';

export async function loadSettings(): Promise<Settings> {
  const stored = (await chrome.storage.local.get(KEY))[KEY] as Partial<Settings> | undefined;
  return normalize(stored);
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [KEY]: settings });
}

// Changes from the same page run one after another, so two quick changes
// (say, a font and a guide switch) can't overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
export function updateSettings(fn: (s: Settings) => void): Promise<Settings> {
  const run = queue.then(async () => {
    const s = await loadSettings();
    fn(s);
    await saveSettings(s);
    return s;
  });
  queue = run.catch(() => {});
  return run;
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  const l = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && changes[KEY]) cb(normalize(changes[KEY].newValue as Partial<Settings> | undefined));
  };
  chrome.storage.onChanged.addListener(l);
  return () => chrome.storage.onChanged.removeListener(l);
}

// Always keep built-ins present and current, keep user presets, fix bad ids.
function normalize(stored: Partial<Settings> | undefined): Settings {
  const user = (stored?.presets ?? []).filter((p) => !p.builtIn);
  const presets = [...BUILT_IN_PRESETS, ...user.map((p) => ({ ...p, typography: cleanTypography(p.typography) }))];
  const ids = new Set(presets.map((p) => p.id));
  const defaultPresetId = stored?.defaultPresetId && ids.has(stored.defaultPresetId) ? stored.defaultPresetId : 'classic';
  const rules = Object.values(stored?.siteRules ?? {});
  const oldTypos: (OldTypography | undefined)[] = [stored?.defaultTypography, ...Object.values(stored?.pageTypography ?? {}), ...rules.map((r) => r.typography), ...user.map((p) => p.typography)];
  const keep = (t: OldTypography | undefined) => !!t && !isRemovedPreset({ ...base, ...t });
  // Paragraph focus was on somewhere (by a saved choice or the old preset): use the Focus window.
  const hadFocus = oldTypos.some((t) => t?.focus) || stored?.defaultPresetId === 'focus'
    || rules.some((r) => r.presetId === 'focus');
  const ruler = normalizeRuler(stored?.ruler as OldRuler | undefined);
  if (hadFocus) ruler.style = 'focus';
  return {
    presets, defaultPresetId,
    siteRules: Object.fromEntries(Object.entries(stored?.siteRules ?? {}).map(([k, r]): [string, SiteRule] => {
      const rule: SiteRule = { ...r };
      if (rule.presetId && !ids.has(rule.presetId)) delete rule.presetId;
      if (rule.typography) {
        if (keep(rule.typography)) rule.typography = cleanTypography(rule.typography);
        else delete rule.typography;
      }
      return [k, rule];
    }).filter(([, r]) => r.presetId || r.typography || r.autoOpen)),
    ruler,
    dock: normalizeDock(stored?.dock),
    // Earlier versions had one switch: on forced reduced motion, off followed the system.
    motion: (['system', 'reduce', 'full'] as const).find((m) => m === stored?.motion) ?? ((stored as { reduceMotion?: boolean } | undefined)?.reduceMotion ? 'reduce' : 'system'),
    underlineLinks: stored?.underlineLinks !== false,
    bigCursor: stored?.bigCursor === true,
    letterKeys: stored?.letterKeys !== false,
    rememberPlace: stored?.rememberPlace !== false,
    aiTools: stored?.aiTools !== false,
    pageToolbar: stored?.pageToolbar === true,
    ...(keep(stored?.defaultTypography) ? { defaultTypography: cleanTypography(stored!.defaultTypography!) } : {}),
    pageTypography: Object.fromEntries(Object.entries(stored?.pageTypography ?? {}).filter(([, t]) => keep(t)).map(([k, t]) => [k, cleanTypography(t)])),
  };
}

export function presetById(s: Settings, id: string | undefined): Preset | undefined {
  return s.presets.find((p) => p.id === id);
}

// The preset a page should open with: its site rule, else the default.
export function presetForHost(s: Settings, host: string): Preset {
  return presetById(s, s.siteRules[host]?.presetId) ?? presetById(s, s.defaultPresetId) ?? s.presets[0];
}

// The text settings a page opens with, and where they come from: saved for
// this page, else this site, else everywhere, else a preset (site's or default).
export function typographyFor(s: Settings, host: string, pageKey: string): { presetId: string; typography: Typography; source: SaveScope | null } {
  const preset = presetForHost(s, host);
  const saved: [SaveScope, Typography | undefined][] = [['page', s.pageTypography[pageKey]], ['site', s.siteRules[host]?.typography], ['everywhere', s.defaultTypography]];
  for (const [source, t] of saved) if (t) return { presetId: matchingPreset(s, t) ?? preset.id, typography: { ...t }, source };
  return { presetId: preset.id, typography: { ...preset.typography }, source: null };
}

// The preset these settings are exactly, if any.
export function matchingPreset(s: Settings, t: Typography): string | undefined {
  return s.presets.find((p) => sameTypography(p.typography, t))?.id;
}

// Saves text preferences for this page, this site or everywhere.
export async function saveTypography(scope: SaveScope, t: Typography, host: string, pageKey: string): Promise<Settings> {
  return updateSettings((s) => {
    if (scope === 'page') {
      s.pageTypography[pageKey] = { ...t };
      const keys = Object.keys(s.pageTypography);
      for (const k of keys.slice(0, Math.max(0, keys.length - 300))) delete s.pageTypography[k]; // keep the newest 300
    } else if (scope === 'site') (s.siteRules[host] ??= {}).typography = { ...t };
    else s.defaultTypography = { ...t };
  });
}

// Forgets saved text preferences at one level.
export async function forgetTypography(scope: SaveScope, host: string, pageKey: string): Promise<Settings> {
  return updateSettings((s) => {
    if (scope === 'page') delete s.pageTypography[pageKey];
    else if (scope === 'site') {
      const r = s.siteRules[host];
      if (r) { delete r.typography; if (!r.presetId && !r.autoOpen) delete s.siteRules[host]; }
    } else delete s.defaultTypography;
  });
}

export function newPresetId(): string {
  return 'p_' + Math.random().toString(36).slice(2, 10);
}

export function sameTypography(a: Typography, b: Typography): boolean {
  return (Object.keys(a) as (keyof Typography)[]).every((k) => a[k] === b[k]);
}
