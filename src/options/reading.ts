import { loadSettings, onSettingsChanged, updateSettings } from '../shared/settings';
import { LINK_STYLES, linkStyle, loadContent, onContentChanged, saveContent } from '../shared/reading';
import { LANGUAGES } from '../shared/explain';
import { loadAiLanguage, saveAiLanguage } from '../shared/aiprefs';
import { setStatus } from './status';

// Remember my place (Privacy) and Language (AI answers). Reading view's look, motion and
// link underlines are set in reading view's own panels (Appearance, Reading settings).
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export async function initReading(): Promise<void> {
  const remember = $<HTMLInputElement>('p-remember');
  let s = await loadSettings();
  const render = () => {
    remember.checked = s.rememberPlace;
  };
  render();
  onSettingsChanged((x) => { s = x; render(); });

  remember.addEventListener('change', async () => {
    s = await updateSettings((x) => { x.rememberPlace = remember.checked; });
    if (!remember.checked) await chrome.storage.local.remove('positions');
    render();
    setStatus($('p-status'), remember.checked ? 'Lucid will remember your place.' : 'Places forgotten, and no new ones will be saved.', 'ok');
  });

  // Accessibility: the same values as Reader View's Reading settings. Reduce motion shows on when
  // the system asks for less motion and Lucid follows it; switching it sets Lucid's own choice.
  const motion = $<HTMLInputElement>('a-motion'), cursor = $<HTMLInputElement>('a-cursor'), letters = $<HTMLInputElement>('a-letters');
  const sysReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  // Links: Hidden, Color only or Underlined, the same choice as in Reading settings.
  const seg = $('a-links');
  let shown = (await loadContent()).links;
  seg.append(Object.assign(document.createElement('span'), { className: 'thumb' }), ...LINK_STYLES.map(([id, name]) => {
    const label = document.createElement('label');
    const box = Object.assign(document.createElement('input'), { type: 'radio', name: 'a-links', value: id });
    box.addEventListener('change', () => {
      shown = id !== 'hidden';
      if (shown) s.underlineLinks = id === 'underline'; // Hidden leaves the underline choice as it was
      renderLinks();
      if (shown) void updateSettings((x) => { x.underlineLinks = id === 'underline'; });
      void saveContent({ links: shown });
    });
    label.append(box, name);
    return label;
  }));
  const renderLinks = () => {
    const now = linkStyle(shown, s.underlineLinks);
    seg.style.setProperty('--i', String(LINK_STYLES.findIndex(([id]) => id === now)));
    for (const b of seg.querySelectorAll('input')) b.checked = b.value === now;
  };
  onContentChanged((c) => { shown = c.links; renderLinks(); });
  const renderA11y = () => {
    motion.checked = s.motion === 'reduce' || (s.motion === 'system' && sysReduce.matches);
    cursor.checked = s.bigCursor;
    renderLinks();
    letters.checked = s.letterKeys;
    document.documentElement.classList.toggle('reduce-motion', motion.checked);
  };
  renderA11y();
  onSettingsChanged((x) => { s = x; renderA11y(); });
  sysReduce.addEventListener('change', renderA11y);
  motion.addEventListener('change', () => void updateSettings((x) => { x.motion = motion.checked ? 'reduce' : 'full'; }));
  cursor.addEventListener('change', () => void updateSettings((x) => { x.bigCursor = cursor.checked; }));
  letters.addEventListener('change', () => void updateSettings((x) => { x.letterKeys = letters.checked; }));

  // Language: the AI answers in the text's own language unless you choose one.
  const aiLang = $<HTMLSelectElement>('ai-lang');
  const cur = await loadAiLanguage();
  const list = cur && !LANGUAGES.includes(cur) ? [cur, ...LANGUAGES] : LANGUAGES;
  aiLang.replaceChildren(new Option('Same as the text', ''), ...list.map((l) => new Option(l, l)));
  aiLang.value = cur;
  aiLang.addEventListener('change', () => void saveAiLanguage(aiLang.value));
}
