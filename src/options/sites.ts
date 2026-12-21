import { loadSettings, onSettingsChanged, updateSettings, type Settings } from '../shared/settings';
import { ALL_SITES, isDockEverywhere, setDockEverywhere } from '../shared/autoopen';
import { requestOrigins } from './permissions';
import { setStatus } from './status';

// Site access: Lucid on every site, the sites that always open in reading view,
// saved text settings (everywhere, per site, per page) and the extra access
// Lucid was given (websites and AI services).
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const AI_HOSTS: Record<string, string> = {
  'api.anthropic.com': 'Claude', 'api.openai.com': 'OpenAI', 'generativelanguage.googleapis.com': 'Gemini',
  'api.elevenlabs.io': 'ElevenLabs voices',
};
const hostOf = (pattern: string) => pattern.replace(/^[^:]+:\/\//, '').replace(/\/.*$/, '');

function item(host: string, what: string, label: string, act: () => void): HTMLLIElement {
  const li = document.createElement('li');
  const h = Object.assign(document.createElement('span'), { className: 'host', textContent: host });
  const w = Object.assign(document.createElement('span'), { className: 'what', textContent: what });
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'link', textContent: label });
  b.setAttribute('aria-label', `${label} ${host}`);
  b.addEventListener('click', act);
  li.append(h, w, b);
  return li;
}

export async function initSites(): Promise<void> {
  const st = $<HTMLDivElement>('s-status');
  const everywhere = $<HTMLInputElement>('s-everywhere');
  everywhere.checked = await isDockEverywhere();
  everywhere.addEventListener('change', async () => {
    const on = everywhere.checked;
    if (on) {
      const granted = await requestOrigins([ALL_SITES]);
      if (granted !== true) {
        everywhere.checked = false;
        setStatus(st, granted === 'unsupported'
          ? 'Chrome asks for this permission only in a full tab. Open Lucid settings from the extension menu and turn it on there.'
          : 'Permission declined, so Lucid runs only where you use it.', granted === 'unsupported' ? 'warn' : 'err');
        return;
      }
    }
    await setDockEverywhere(on);
    if (!on) await chrome.permissions.remove({ origins: [ALL_SITES] }).catch(() => {});
    setStatus(st, on ? 'Lucid will show on every site.' : 'Lucid shows only where you use it.', 'ok');
    void renderPerms();
  });

  const auto = $<HTMLUListElement>('s-auto');
  const renderAuto = (s: Settings) => {
    const hosts = Object.entries(s.siteRules).filter(([, r]) => r.autoOpen).map(([h]) => h).sort();
    auto.replaceChildren(...hosts.map((h) => item(h, '', 'Stop', async () => {
      await updateSettings((x) => { const r = x.siteRules[h]; if (!r) return; delete r.autoOpen; if (!r.presetId && !r.typography) delete x.siteRules[h]; });
      setStatus(st, `${h} will open as a normal page.`, 'ok');
    })));
  };
  renderAuto(await loadSettings());
  onSettingsChanged(renderAuto);

  // Saved text settings, most general first. Removing one lets the next one apply.
  const text = $<HTMLUListElement>('s-text');
  const short = (u: string) => u.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const renderText = (s: Settings) => {
    const rows: HTMLLIElement[] = [];
    if (s.defaultTypography) rows.push(item('Everywhere', 'Your default', 'Reset', async () => {
      await updateSettings((x) => { delete x.defaultTypography; });
      setStatus(st, "Text is back to Lucid's defaults.", 'ok');
    }));
    for (const h of Object.keys(s.siteRules).filter((k) => s.siteRules[k].typography || s.siteRules[k].presetId).sort()) {
      rows.push(item(h, 'Whole site', 'Remove', async () => {
        await updateSettings((x) => { const r = x.siteRules[h]; if (!r) return; delete r.typography; delete r.presetId; if (!r.autoOpen) delete x.siteRules[h]; });
        setStatus(st, `Text settings for ${h} removed.`, 'ok');
      }));
    }
    for (const u of Object.keys(s.pageTypography).reverse()) {
      const li = item(short(u), 'One page', 'Remove', async () => {
        await updateSettings((x) => { delete x.pageTypography[u]; });
        setStatus(st, 'Text settings for that page removed.', 'ok');
      });
      li.querySelector('.host')!.setAttribute('title', u);
      rows.push(li);
    }
    text.replaceChildren(...rows);
  };
  renderText(await loadSettings());
  onSettingsChanged(renderText);

  const perms = $<HTMLUListElement>('s-perms');
  const required = new Set((chrome.runtime.getManifest().host_permissions ?? []).map(String));
  const renderPerms = async () => {
    const origins = ((await chrome.permissions.getAll()).origins ?? []).filter((o) => !required.has(o));
    perms.replaceChildren(...origins.map((o) => {
      const host = o === ALL_SITES ? 'All websites' : hostOf(o);
      const what = o === ALL_SITES ? 'Lucid on every site' : AI_HOSTS[host] ?? 'Website or AI service';
      return item(host, what, 'Remove', async () => {
        await chrome.permissions.remove({ origins: [o] }).catch(() => false);
        if (o === ALL_SITES) { await setDockEverywhere(false); everywhere.checked = false; }
        setStatus(st, `Access to ${host} removed.`, 'ok');
        void renderPerms();
      });
    }));
  };
  await renderPerms();
  chrome.permissions.onAdded?.addListener(() => void renderPerms());
  chrome.permissions.onRemoved?.addListener(() => void renderPerms());
}
