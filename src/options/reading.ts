import { FONTS, LETTER_SPACINGS, LINE_HEIGHTS, LIMITS, loadSettings, onSettingsChanged, presetById, updateSettings, type Settings, type Typography } from '../shared/settings';
import { THEME_ORDER, loadAppearance, onAppearanceChanged, saveAppearance, type Appearance } from '../shared/colors';
import { loadContent, onContentChanged, saveContent } from '../shared/reading';
import { LANGUAGES } from '../shared/explain';
import { loadAiLanguage, saveAiLanguage } from '../shared/aiprefs';
import { setStatus } from './status';

// Reading defaults, Language (AI answers) and Accessibility. Every control reads
// and writes the same preferences reading view's panels use, so the two agree.
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const BASE_SIZE = 20; // Appearance's Reset size
const SIZES: [string, number][] = [['Smaller', 80], ['Small', 90], ['Standard', 100], ['Large', 115], ['Larger', 130], ['Largest', 150]];
const sizeOf = (pct: number) => Math.max(LIMITS.fontSize.min, Math.min(LIMITS.fontSize.max, Math.round((BASE_SIZE * pct) / 100)));
const closest = <T>(list: [string, T][], v: number, f: (x: T) => number) =>
  list.reduce((best, cur) => (Math.abs(f(cur[1]) - v) < Math.abs(f(best[1]) - v) ? cur : best));
const opts = (sel: HTMLSelectElement, list: [string, string][]) => sel.replaceChildren(...list.map(([v, t]) => new Option(t, v)));

// The text everywhere: saved "everywhere" text settings, else the default preset's.
const everywhere = (s: Settings): Typography => ({ ...(s.defaultTypography ?? presetById(s, s.defaultPresetId)?.typography ?? s.presets[0].typography) });

export async function initReading(): Promise<void> {
  const st = $<HTMLDivElement>('rd-status');
  const theme = $<HTMLSelectElement>('rd-theme'), font = $<HTMLSelectElement>('rd-font'), size = $<HTMLSelectElement>('rd-size');
  const lh = $<HTMLSelectElement>('rd-lh'), ls = $<HTMLSelectElement>('rd-ls');
  const outline = $<HTMLInputElement>('rd-outline'), images = $<HTMLInputElement>('rd-images'), videos = $<HTMLInputElement>('rd-videos'), links = $<HTMLInputElement>('rd-links');
  const gType = $<HTMLSelectElement>('rd-guide-type'), gDim = $<HTMLInputElement>('rd-guide-dim'), gFollow = $<HTMLInputElement>('rd-guide-follow');
  const motion = $<HTMLSelectElement>('a-motion'), underline = $<HTMLInputElement>('a-underline'), remember = $<HTMLInputElement>('p-remember');

  opts(font, FONTS.map(([v, t]) => [v, t]));
  opts(size, SIZES.map(([t, p]) => [String(p), t]));
  opts(lh, LINE_HEIGHTS.map(([t, v]) => [String(v), t]));
  opts(ls, LETTER_SPACINGS.map(([t, v]) => [String(v), t]));

  let s = await loadSettings();
  let ap = await loadAppearance();
  const renderTheme = (a: Appearance) => {
    const list: [string, string][] = [...THEME_ORDER.map((t): [string, string] => [t.id, t.id === 'default' ? 'Default (follows your system)' : t.name]), ...a.custom.map((c): [string, string] => [c.id, c.name])];
    if (a.theme === 'draft') list.push(['draft', 'Custom (not saved)']);
    opts(theme, list);
    theme.value = a.theme;
  };
  const render = () => {
    const t = everywhere(s);
    font.value = t.font;
    size.value = String(closest(SIZES, (t.fontSize / BASE_SIZE) * 100, (x) => x)[1]);
    lh.value = String(closest(LINE_HEIGHTS, t.lineHeight, (x) => x)[1]);
    ls.value = String(closest(LETTER_SPACINGS, t.letterSpacing, (x) => x)[1]);
    gType.value = s.ruler.span;
    gDim.checked = s.ruler.style === 'focus';
    gFollow.checked = s.ruler.mode === 'follow';
    motion.value = s.motion;
    underline.checked = s.underlineLinks;
    remember.checked = s.rememberPlace;
    const sysReduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    $('a-system').textContent = `Animations, gliding and smooth scrolling. Your system is set to ${sysReduce ? 'reduce' : 'allow'} motion.`;
  };
  renderTheme(ap);
  render();
  onSettingsChanged((x) => { s = x; render(); });
  onAppearanceChanged((a) => { ap = a; renderTheme(a); });

  const saveText = async (patch: Partial<Typography>) => {
    s = await updateSettings((x) => { x.defaultTypography = { ...everywhere(x), ...patch }; });
    render();
    setStatus(st, 'Saved. Sites and pages with their own text settings keep them.', 'ok');
  };
  theme.addEventListener('change', async () => {
    ap = { ...ap, theme: theme.value };
    if (theme.value !== 'draft') delete ap.draft;
    await saveAppearance(ap);
    renderTheme(ap);
  });
  font.addEventListener('change', () => void saveText({ font: font.value as Typography['font'] }));
  size.addEventListener('change', () => void saveText({ fontSize: sizeOf(Number(size.value)) }));
  lh.addEventListener('change', () => void saveText({ lineHeight: Number(lh.value) }));
  ls.addEventListener('change', () => void saveText({ letterSpacing: Number(ls.value) }));
  $('rd-reset').addEventListener('click', async () => {
    s = await updateSettings((x) => { delete x.defaultTypography; });
    render();
    setStatus(st, 'Text is back to Lucid\'s defaults.', 'ok');
  });

  // Content: the same switches as reading view's Reading settings.
  const c = await loadContent();
  images.checked = c.images; videos.checked = c.videos; links.checked = c.links;
  onContentChanged((x) => { images.checked = x.images; videos.checked = x.videos; links.checked = x.links; });
  images.addEventListener('change', () => void saveContent({ images: images.checked }));
  videos.addEventListener('change', () => void saveContent({ videos: videos.checked }));
  links.addEventListener('change', () => void saveContent({ links: links.checked }));
  outline.checked = !!(await chrome.storage.local.get('sideOpen')).sideOpen;
  outline.addEventListener('change', () => void chrome.storage.local.set({ sideOpen: outline.checked }));
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.sideOpen) outline.checked = !!ch.sideOpen.newValue; });

  const guide = async (patch: Partial<Settings['ruler']>) => { s = await updateSettings((x) => { x.ruler = { ...x.ruler, ...patch }; }); render(); };
  gType.addEventListener('change', () => void guide({ span: gType.value as Settings['ruler']['span'] }));
  gDim.addEventListener('change', () => void guide({ style: gDim.checked ? 'focus' : 'ruler' }));
  gFollow.addEventListener('change', () => void guide({ mode: gFollow.checked ? 'follow' : 'fixed' }));

  motion.addEventListener('change', async () => { s = await updateSettings((x) => { x.motion = motion.value as Settings['motion']; }); render(); });
  underline.addEventListener('change', async () => { s = await updateSettings((x) => { x.underlineLinks = underline.checked; }); render(); });
  remember.addEventListener('change', async () => {
    s = await updateSettings((x) => { x.rememberPlace = remember.checked; });
    if (!remember.checked) await chrome.storage.local.remove('positions');
    render();
    setStatus($('p-status'), remember.checked ? 'Lucid will remember your place.' : 'Places forgotten, and no new ones will be saved.', 'ok');
  });

  // Language: the AI answers in the text's own language unless you choose one.
  const aiLang = $<HTMLSelectElement>('ai-lang');
  const cur = await loadAiLanguage();
  const list = cur && !LANGUAGES.includes(cur) ? [cur, ...LANGUAGES] : LANGUAGES;
  aiLang.replaceChildren(new Option('Same as the text', ''), ...list.map((l) => new Option(l, l)));
  aiLang.value = cur;
  aiLang.addEventListener('change', () => void saveAiLanguage(aiLang.value));
}
