import { loadSettings, updateSettings, type RulerSettings } from '../shared/settings';
import { ALL_SITES, isDockEverywhere, setDockEverywhere } from '../shared/autoopen';
import { requestOrigins } from './permissions';
import { setStatus } from './status';

// General: default preset, reading guide, and whether the dock shows on every site.
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export async function initGeneral(): Promise<void> {
  const defSel = $<HTMLSelectElement>('g-default');
  const guideStyle = $<HTMLSelectElement>('g-guide-style');
  const motion = $<HTMLInputElement>('g-reduce-motion');
  const place = $<HTMLInputElement>('g-remember-place');
  const everywhere = $<HTMLInputElement>('g-dock-everywhere');
  const status = $<HTMLDivElement>('general-status');

  let s = await loadSettings();
  const render = () => {
    defSel.replaceChildren(...s.presets.map((p) => new Option(p.name, p.id)));
    defSel.value = s.defaultPresetId;
    guideStyle.value = s.ruler.style;
    motion.checked = s.motion === 'reduce' || (s.motion === 'system' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    place.checked = s.rememberPlace;
  };
  render();
  everywhere.checked = await isDockEverywhere();

  const setGuide = async (patch: Partial<RulerSettings>) => { s = await updateSettings((x) => { x.ruler = { ...x.ruler, ...patch }; }); render(); };
  defSel.addEventListener('change', async () => { s = await updateSettings((x) => { x.defaultPresetId = defSel.value; delete x.defaultTypography; }); render(); });
  guideStyle.addEventListener('change', () => void setGuide({ style: guideStyle.value as RulerSettings['style'] }));
  motion.addEventListener('change', async () => { s = await updateSettings((x) => { x.motion = motion.checked ? 'reduce' : 'full'; }); render(); });
  place.addEventListener('change', async () => {
    s = await updateSettings((x) => { x.rememberPlace = place.checked; });
    if (!place.checked) await chrome.storage.local.remove('positions');
    render();
  });
  everywhere.addEventListener('change', async () => {
    const on = everywhere.checked;
    if (on) {
      const granted = await requestOrigins([ALL_SITES]);
      if (granted !== true) {
        everywhere.checked = false;
        setStatus(status, granted === 'unsupported'
          ? 'Chrome needs you to allow this from the full settings page (the open-in-tab button above).'
          : 'Permission declined, so the dock only shows where you use Lucid.', granted === 'unsupported' ? 'warn' : 'err');
        return;
      }
    }
    await setDockEverywhere(on);
    if (!on) await chrome.permissions.remove({ origins: [ALL_SITES] }).catch(() => {});
    setStatus(status, on ? 'The dock will show on every site.' : 'The dock shows only where you use Lucid.', 'ok');
  });
}
