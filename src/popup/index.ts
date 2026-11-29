import { sendToTab } from '../shared/inject';
import { loadSettings, RULER_LIMITS, updateSettings, type RulerSettings, type Settings } from '../shared/settings';
import { ALL_SITES, isDockEverywhere, originPattern, setDockEverywhere, syncAutoOpenScripts } from '../shared/autoopen';

// The popup is for settings and site rules. Opening it also brings up the
// on-page dock (by injecting Lucid into the tab), which holds the quick controls.

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusEl = $<HTMLDivElement>('status');
const dockHint = $<HTMLElement>('dock-hint');
const rulerMode = $<HTMLSelectElement>('ruler-mode');
const rulerHeight = $<HTMLInputElement>('ruler-height');
const rulerPosition = $<HTMLInputElement>('ruler-position');
const rulerPosRow = $<HTMLElement>('ruler-pos-row');
const rulerDim = $<HTMLInputElement>('ruler-dim');
const defaultSelect = $<HTMLSelectElement>('default-preset');
const siteSection = $<HTMLElement>('site-section');
const siteTitle = $<HTMLElement>('site-title');
const sitePreset = $<HTMLSelectElement>('site-preset');
const autoOpen = $<HTMLInputElement>('auto-open');
const dockEverywhere = $<HTMLInputElement>('dock-everywhere');

let settings: Settings;
let host = '';

async function init(): Promise<void> {
  settings = await loadSettings();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id !== undefined) {
    const res = await sendToTab(tab.id, { type: 'lucid:status' });
    if (res.ok) host = res.host ?? '';
    else { dockHint.hidden = true; statusEl.textContent = res.error; }
  }
  dockEverywhere.checked = await isDockEverywhere();
  render();
}

function render(): void {
  const r = settings.ruler;
  rulerMode.value = r.mode;
  Object.assign(rulerHeight, { min: RULER_LIMITS.height.min, max: RULER_LIMITS.height.max, step: RULER_LIMITS.height.step, value: r.height });
  Object.assign(rulerPosition, { min: RULER_LIMITS.position.min, max: RULER_LIMITS.position.max, step: RULER_LIMITS.position.step, value: r.position });
  $('ruler-height-out').textContent = `${r.height}px`;
  $('ruler-position-out').textContent = `${r.position}%`;
  rulerPosRow.hidden = r.mode !== 'fixed';
  rulerDim.checked = r.dim;

  fillSelect(defaultSelect, settings.defaultPresetId, false);

  siteSection.hidden = !host;
  if (host) {
    siteTitle.textContent = host;
    const rule = settings.siteRules[host];
    fillSelect(sitePreset, rule?.presetId ?? '', true);
    autoOpen.checked = !!rule?.autoOpen;
  }
}

function fillSelect(sel: HTMLSelectElement, value: string, withNone: boolean): void {
  sel.replaceChildren();
  if (withNone) sel.append(new Option('Use default', ''));
  for (const p of settings.presets) sel.append(new Option(p.name, p.id));
  sel.value = value;
}

async function setRulerOpt(patch: Partial<RulerSettings>): Promise<void> {
  settings = await updateSettings((s) => { s.ruler = { ...s.ruler, ...patch }; });
  render();
}
rulerMode.addEventListener('change', () => setRulerOpt({ mode: rulerMode.value as RulerSettings['mode'] }));
rulerHeight.addEventListener('input', () => setRulerOpt({ height: Number(rulerHeight.value) }));
rulerPosition.addEventListener('input', () => setRulerOpt({ position: Number(rulerPosition.value) }));
rulerDim.addEventListener('change', () => setRulerOpt({ dim: rulerDim.checked }));

defaultSelect.addEventListener('change', async () => {
  settings = await updateSettings((s) => { s.defaultPresetId = defaultSelect.value; });
  render();
});

sitePreset.addEventListener('change', async () => {
  settings = await updateSettings((s) => {
    const rule = (s.siteRules[host] ??= {});
    if (sitePreset.value) rule.presetId = sitePreset.value; else delete rule.presetId;
    if (!rule.presetId && !rule.autoOpen) delete s.siteRules[host];
  });
  render();
});

autoOpen.addEventListener('change', async () => {
  const on = autoOpen.checked;
  if (on) {
    // Auto-open needs permission to run on this site without a click.
    const granted = await chrome.permissions.request({ origins: [originPattern(host)] });
    if (!granted) {
      autoOpen.checked = false;
      statusEl.textContent = 'Permission declined, so auto-open stays off.';
      return;
    }
  }
  settings = await updateSettings((s) => {
    const rule = (s.siteRules[host] ??= {});
    if (on) rule.autoOpen = true; else delete rule.autoOpen;
    if (!rule.presetId && !rule.autoOpen) delete s.siteRules[host];
  });
  if (!on && !dockEverywhere.checked) await chrome.permissions.remove({ origins: [originPattern(host)] }).catch(() => {});
  await syncAutoOpenScripts();
  render();
});

dockEverywhere.addEventListener('change', async () => {
  const on = dockEverywhere.checked;
  if (on && !(await chrome.permissions.request({ origins: [ALL_SITES] }))) {
    dockEverywhere.checked = false;
    statusEl.textContent = 'Permission declined, so the dock only shows where you use Lucid.';
    return;
  }
  await setDockEverywhere(on);
  if (!on) await chrome.permissions.remove({ origins: [ALL_SITES] }).catch(() => {});
  statusEl.textContent = '';
});

init();

$<HTMLAnchorElement>('options').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});
