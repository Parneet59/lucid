import { loadSettings, RULER_LIMITS, TINTS, updateSettings, type RulerSettings, type TintColor } from '../shared/settings';
import { ALL_SITES, isDockEverywhere, setDockEverywhere } from '../shared/autoopen';
import { requestOrigins } from './permissions';

// General: default preset, line guide, and whether the dock shows on every site.
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export async function initGeneral(): Promise<void> {
  const defSel = $<HTMLSelectElement>('g-default');
  const mode = $<HTMLSelectElement>('g-guide-mode');
  const height = $<HTMLInputElement>('g-guide-height');
  const dim = $<HTMLInputElement>('g-guide-dim');
  const color = $<HTMLSelectElement>('g-guide-color');
  color.replaceChildren(...TINTS.map((t) => new Option(t.name, t.id)), new Option('No color (only dims the rest)', 'none'));
  const motion = $<HTMLInputElement>('g-reduce-motion');
  const place = $<HTMLInputElement>('g-remember-place');
  const everywhere = $<HTMLInputElement>('g-dock-everywhere');
  const status = $<HTMLDivElement>('general-status');

  let s = await loadSettings();
  const render = () => {
    defSel.replaceChildren(...s.presets.map((p) => new Option(p.name, p.id)));
    defSel.value = s.defaultPresetId;
    mode.value = s.ruler.mode;
    Object.assign(height, { min: RULER_LIMITS.height.min, max: RULER_LIMITS.height.max, step: RULER_LIMITS.height.step, value: s.ruler.height });
    $('g-guide-height-out').textContent = `${s.ruler.height}px`;
    dim.checked = s.ruler.dim;
    color.value = s.ruler.color;
    motion.checked = s.reduceMotion;
    place.checked = s.rememberPlace;
  };
  render();
  everywhere.checked = await isDockEverywhere();

  const setGuide = async (patch: Partial<RulerSettings>) => { s = await updateSettings((x) => { x.ruler = { ...x.ruler, ...patch }; }); render(); };
  defSel.addEventListener('change', async () => { s = await updateSettings((x) => { x.defaultPresetId = defSel.value; delete x.defaultTypography; }); render(); });
  mode.addEventListener('change', () => void setGuide({ mode: mode.value as RulerSettings['mode'] }));
  height.addEventListener('input', () => void setGuide({ height: Number(height.value) }));
  dim.addEventListener('change', () => void setGuide({ dim: dim.checked }));
  motion.addEventListener('change', async () => { s = await updateSettings((x) => { x.reduceMotion = motion.checked; }); render(); });
  place.addEventListener('change', async () => {
    s = await updateSettings((x) => { x.rememberPlace = place.checked; });
    if (!place.checked) await chrome.storage.local.remove('positions');
    render();
  });
  // No color only makes sense while dimming, so it turns Dim on.
  color.addEventListener('change', () => void setGuide(color.value === 'none' ? { color: 'none', dim: true } : { color: color.value as TintColor }));
  everywhere.addEventListener('change', async () => {
    const on = everywhere.checked;
    if (on) {
      const granted = await requestOrigins([ALL_SITES]);
      if (granted !== true) {
        everywhere.checked = false;
        status.textContent = granted === 'unsupported'
          ? 'Chrome needs you to allow this from the full settings page (the open-in-tab button above).'
          : 'Permission declined, so the dock only shows where you use Lucid.';
        status.className = 'err';
        return;
      }
    }
    await setDockEverywhere(on);
    if (!on) await chrome.permissions.remove({ origins: [ALL_SITES] }).catch(() => {});
    status.textContent = on ? 'The dock will show on every site.' : 'The dock shows only where you use Lucid.';
    status.className = 'ok';
  });
}
