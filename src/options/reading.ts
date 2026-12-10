import { loadSettings, onSettingsChanged, updateSettings, type Settings } from '../shared/settings';
import { LANGUAGES } from '../shared/explain';
import { loadAiLanguage, saveAiLanguage } from '../shared/aiprefs';
import { setStatus } from './status';

// Accessibility, Remember my place (Privacy) and Language (AI answers). Reading view's
// look (theme, text, what it shows, the guide) is set in reading view's own panels.
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export async function initReading(): Promise<void> {
  const motion = $<HTMLSelectElement>('a-motion'), underline = $<HTMLInputElement>('a-underline'), remember = $<HTMLInputElement>('p-remember');
  let s = await loadSettings();
  const render = () => {
    motion.value = s.motion;
    underline.checked = s.underlineLinks;
    remember.checked = s.rememberPlace;
    const sysReduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    $('a-system').textContent = `Animations and smooth scrolling. Your system is set to ${sysReduce ? 'reduce' : 'allow'} motion.`;
  };
  render();
  onSettingsChanged((x) => { s = x; render(); });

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
