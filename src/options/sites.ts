import { loadSettings, onSettingsChanged, updateSettings } from '../shared/settings';
import { ALL_SITES, autoOpenRule, isDockEverywhere, mayRunOn, originPattern, setDockEverywhere, siteHosts } from '../shared/autoopen';
import { ph } from '../shared/hugeicons';
import { requestOrigins } from './permissions';
import { SUGGESTIONS, type Suggestion } from './suggestions';
import { setStatus } from './status';

// Site access: Lucid on every site, the sites that always open in reading view,
// and the extra access Lucid was given (websites and AI services).
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const AI_HOSTS: Record<string, string> = {
  'api.anthropic.com': 'Claude', 'api.openai.com': 'OpenAI', 'generativelanguage.googleapis.com': 'Gemini',
  'api.elevenlabs.io': 'ElevenLabs voices',
};
const ALL_SUGGESTED = SUGGESTIONS.flatMap((g) => g.sites);
const nameOf = (host: string) => host.replace(/^\*\./, ''); // "*.substack.com" reads as substack.com
const hostOf = (pattern: string) => pattern.replace(/^[^:]+:\/\//, '').replace(/\/.*$/, '');

// "nytimes.com", "www.nytimes.com/section/world" or a full address: just the site.
function hostFrom(text: string): string | null {
  const t = text.trim();
  if (!t || /\s/.test(t)) return null;
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(t) ? t : `https://${t}`);
    return /^https?:$/.test(u.protocol) && /^([a-z\d_-]+\.)+[a-z\d-]{2,}$|^localhost$/i.test(u.hostname) ? u.hostname : null;
  } catch { return null; }
}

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
  // Where Chrome can't show its question, Settings opens in a full tab, with the site filled in.
  const openInTab = (add = '') => {
    setStatus(st, 'Chrome asks for this permission only in a full tab, so Lucid opened Settings there.', 'warn');
    void chrome.tabs.create({ url: chrome.runtime.getURL(`options.html?pane=sites${add && `&add=${encodeURIComponent(add)}`}`) });
  };
  const everywhere = $<HTMLInputElement>('s-everywhere');
  everywhere.checked = await isDockEverywhere();
  everywhere.addEventListener('change', async () => {
    const on = everywhere.checked;
    if (on) {
      const granted = await requestOrigins([ALL_SITES]);
      if (granted !== true) {
        everywhere.checked = false;
        if (granted === 'unsupported') openInTab();
        else setStatus(st, 'Permission declined, so Lucid runs only where you use it.', 'err');
        return;
      }
    }
    await setDockEverywhere(on);
    if (!on) await chrome.permissions.remove({ origins: [ALL_SITES] }).catch(() => {});
    setStatus(st, on ? 'Lucid will show on every site.' : 'Lucid shows only where you use it.', 'ok');
    void renderPerms();
  });

  // The sites that open by themselves. One that Chrome no longer lets Lucid run on says so, with a way back.
  const auto = $<HTMLUListElement>('s-auto');
  let settings = await loadSettings();
  let drawn = 0;
  const renderAuto = async () => {
    const turn = ++drawn;
    const hosts = Object.entries(settings.siteRules).filter(([, r]) => r.autoOpen).map(([h]) => h).sort();
    const may = await Promise.all(hosts.map(mayRunOn));
    if (turn !== drawn) return; // a newer list is on its way
    auto.replaceChildren(...hosts.map((h, i) => {
      const li = item(nameOf(h), ALL_SUGGESTED.find((s) => s.host === h)?.note ?? '', 'Remove', async () => {
        await updateSettings((x) => { const r = x.siteRules[h]; if (!r) return; delete r.autoOpen; if (!r.presetId && !r.typography) delete x.siteRules[h]; });
        setStatus(st, `${nameOf(h)} will open as a normal page.`, 'ok');
        addBtn.focus();
      });
      if (may[i]) return li;
      const lost = Object.assign(document.createElement('span'), { className: 'lost' });
      lost.innerHTML = ph('warning-circle', 16); // fixed markup
      lost.append("Chrome no longer lets Lucid run here, so it won't open.");
      const allow = Object.assign(document.createElement('button'), { type: 'button', className: 'link', textContent: 'Allow' });
      allow.setAttribute('aria-label', `Allow ${nameOf(h)}`);
      allow.addEventListener('click', () => void askFor(h).then((ok) => { if (ok) { setStatus(st, `${nameOf(h)} opens in Reader View again.`, 'ok'); void renderAuto(); } }));
      li.lastElementChild!.before(allow);
      li.append(lost);
      return li;
    }));
    markAdded();
  };
  // Asks Chrome for one site (and its www. twin).
  const askFor = async (host: string): Promise<boolean> => {
    const granted = await requestOrigins(siteHosts(host).map(originPattern));
    if (granted === true) return true;
    if (granted === 'unsupported') openInTab(host);
    else {
      setStatus(st, `Chrome didn't give permission, so Lucid won't open by itself on ${nameOf(host)}.`, 'err');
      st.scrollIntoView({ block: 'nearest' }); // the suggestions are further down
    }
    return false;
  };
  const addSite = async (host: string): Promise<boolean> => {
    if (!(await askFor(host))) return false;
    settings = await updateSettings((x) => {
      // "*.wikipedia.org" takes over from an en.wikipedia.org already listed.
      if (host.startsWith('*.')) for (const [h, r] of Object.entries(x.siteRules)) {
        if (h !== nameOf(host) && !h.endsWith(host.slice(1))) continue;
        delete r.autoOpen;
        if (!r.presetId && !r.typography) delete x.siteRules[h];
      }
      (x.siteRules[host] ??= {}).autoOpen = true;
    });
    await renderAuto();
    setStatus(st, `Articles on ${nameOf(host)} will open in Reader View.`, 'ok');
    return true;
  };

  // Add a site: a button that opens a field in its place.
  const addBtn = $<HTMLButtonElement>('s-add'), form = $<HTMLFormElement>('s-add-form'), input = $<HTMLInputElement>('s-add-host');
  addBtn.insertAdjacentHTML('afterbegin', ph('plus', 18)); // fixed markup
  const showForm = (on: boolean) => {
    form.hidden = !on;
    addBtn.hidden = on;
    addBtn.setAttribute('aria-expanded', String(on));
    input.removeAttribute('aria-invalid');
    if (on) input.focus(); else { input.value = ''; addBtn.focus(); }
  };
  addBtn.addEventListener('click', () => { setStatus(st, ''); showForm(true); });
  $('s-add-cancel').addEventListener('click', () => { setStatus(st, ''); showForm(false); });
  // Esc closes the field, not Settings.
  form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); setStatus(st, ''); showForm(false); } });
  input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const typed = hostFrom(input.value);
    // "substack.com" means the blogs there, each on its own address.
    const host = typed && (ALL_SUGGESTED.find((s) => s.host === `*.${typed.replace(/^www\./, '')}`)?.host ?? typed);
    const wrong = !host ? 'Enter a site, such as nytimes.com.'
      : /^(chromewebstore|chrome)\.google\.com$/.test(host) ? "Chrome doesn't let extensions run on this site."
        : autoOpenRule(settings.siteRules, nameOf(host)) === host || autoOpenRule(settings.siteRules, host) ? `Lucid already opens articles on ${nameOf(host)}.` : '';
    if (!host || wrong) { setStatus(st, wrong, 'err'); input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
    if (await addSite(host)) showForm(false);
  });

  // Suggestions: each one is off until it's added and Chrome allows it. An added one stays in place, marked.
  const suggested: { s: Suggestion; row: HTMLElement; b: HTMLButtonElement }[] = [];
  const markAdded = () => {
    for (const { s, row, b } of suggested) {
      const on = !!settings.siteRules[autoOpenRule(settings.siteRules, s.host) ?? '']?.autoOpen;
      row.classList.toggle('added', on);
      b.textContent = on ? 'Added' : 'Add';
      b.setAttribute('aria-label', on ? `${s.name}, added` : `Add ${s.name}`);
      b.setAttribute('aria-disabled', String(on)); // it keeps the keyboard's place, so not "disabled"
    }
  };
  for (const { group, sites } of SUGGESTIONS) {
    const title = Object.assign(document.createElement('h4'), { textContent: group });
    const list = document.createElement('ul');
    list.setAttribute('aria-label', group);
    for (const s of sites) {
      const row = document.createElement('li'), text = document.createElement('div'), b = document.createElement('button');
      text.append(Object.assign(document.createElement('span'), { className: 'name', textContent: s.name }),
        Object.assign(document.createElement('span'), { className: 'what', textContent: s.note ?? s.host.replace(/^www\./, '') }));
      Object.assign(b, { type: 'button', className: 'link' });
      b.addEventListener('click', () => { if (b.getAttribute('aria-disabled') !== 'true') void addSite(s.host); });
      row.append(text, b);
      list.append(row);
      suggested.push({ s, row, b });
    }
    $('s-suggest').append(title, list);
  }
  await renderAuto();
  onSettingsChanged((s) => { settings = s; void renderAuto(); });
  const asked = new URLSearchParams(location.search).get('add');
  const pick = suggested.find(({ s }) => s.host === asked);
  if (pick) { pick.b.focus(); pick.b.scrollIntoView({ block: 'center' }); }
  else if (asked) { showForm(true); input.value = asked; }

  const perms = $<HTMLUListElement>('s-perms');
  const required = new Set((chrome.runtime.getManifest().host_permissions ?? []).map(String));
  const renderPerms = async () => {
    const origins = ((await chrome.permissions.getAll()).origins ?? []).filter((o) => !required.has(o));
    perms.replaceChildren(...origins.map((o) => {
      const host = o === ALL_SITES ? 'All websites' : hostOf(o);
      const what = o === ALL_SITES ? 'Lucid on every site' : AI_HOSTS[host] ?? 'Website or AI service';
      return item(nameOf(host), what, 'Remove', async () => {
        await chrome.permissions.remove({ origins: [o] }).catch(() => false);
        if (o === ALL_SITES) { await setDockEverywhere(false); everywhere.checked = false; }
        setStatus(st, `Access to ${nameOf(host)} removed.`, 'ok');
        void renderPerms();
      });
    }));
  };
  await renderPerms();
  const access = () => { void renderPerms(); void renderAuto(); };
  chrome.permissions.onAdded?.addListener(access);
  chrome.permissions.onRemoved?.addListener(access);
}
