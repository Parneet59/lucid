import { sendToTab } from '../shared/inject';
import type { LucidResponse } from '../shared/messages';
import { DOCK_TOOLS, loadSettings, updateSettings, type DockToolId, type Settings } from '../shared/settings';
import { ALL_SITES, isDockEverywhere, originPattern, setDockEverywhere, syncAutoOpenScripts } from '../shared/autoopen';

// What you see when you click the Lucid icon. Two plain choices for this page
// (reading view, or the tools on the page as it is), then this site, every
// site, and (folded away) which tools to show. Opening it also brings up the
// tools on the page, which say hello. Nothing else turns on by itself.

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusEl = $<HTMLDivElement>('status');
const pageSection = $<HTMLElement>('page-section');
const articleEl = $<HTMLElement>('article');
const articleText = $<HTMLElement>('article-text');
const readBtn = $<HTMLButtonElement>('page-read');
const dockBtn = $<HTMLButtonElement>('page-dock');
const siteSection = $<HTMLElement>('site-section');
const siteTitle = $<HTMLElement>('site-title');
const sitePreset = $<HTMLSelectElement>('site-preset');
const autoOpen = $<HTMLInputElement>('auto-open');
const dockEverywhere = $<HTMLInputElement>('dock-everywhere');
const toolsList = $<HTMLUListElement>('tools');

let settings: Settings;
let host = '';
let tabId: number | undefined;
let page: Extract<LucidResponse, { ok: true }> | null = null;

async function init(): Promise<void> {
  settings = await loadSettings();
  // ?tab=<id> lets tests point the popup at a tab.
  const forced = Number(new URLSearchParams(location.search).get('tab'));
  tabId = forced || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (tabId !== undefined) {
    const res = await sendToTab(tabId, { type: 'lucid:status' });
    if (res.ok) { page = res; host = res.host ?? ''; }
    else statusEl.textContent = res.error;
  }
  dockEverywhere.checked = await isDockEverywhere();
  render();
}

function render(): void {
  pageSection.hidden = !page;
  if (page) {
    const a = page.article;
    articleEl.classList.toggle('yes', !!a);
    articleText.replaceChildren(...(a
      ? [Object.assign(document.createElement('b'), { textContent: 'Article' }), ` · ${a.minutes} min read`]
      : ["This page doesn't look like an article"]));
    $('page-read-label').textContent = page.open ? 'Close reading view' : 'Open reading view';
    $('page-read-sub').textContent = page.open ? 'Back to the page as it is.'
      : a ? 'A clean, distraction-free version of this article, with text settings and presets.'
      : "Lucid couldn't find an article here, so reading view isn't available.";
    readBtn.classList.toggle('on', page.open);
    readBtn.disabled = !a && !page.open;
    $('page-dock-label').textContent = page.dock ? 'Hide the tools on this page' : 'Show tools on this page';
    $('page-dock-sub').textContent = page.dock
      ? "They're in the round Lucid button on the page: Listen, line guide, outline and notes."
      : 'Listen, line guide, outline and notes, right on the page as it is.';
    dockBtn.hidden = page.open; // in reading view the tools are in its header
    dockBtn.classList.toggle('on', !!page.dock);
  }

  siteSection.hidden = !host;
  if (host) {
    siteTitle.textContent = `On this site · ${host}`;
    const rule = settings.siteRules[host];
    fillSelect(sitePreset, rule?.presetId ?? '');
    autoOpen.checked = !!rule?.autoOpen;
  }
  renderTools();
}

function fillSelect(sel: HTMLSelectElement, value: string): void {
  sel.replaceChildren(new Option('Use default', ''));
  for (const p of settings.presets) sel.append(new Option(p.name, p.id));
  sel.value = value;
}

// ---------- This page ----------

async function send(req: Parameters<typeof sendToTab>[1]): Promise<void> {
  if (tabId === undefined) return;
  const res = await sendToTab(tabId, req);
  if (res.ok) { page = { ...res, article: res.article ?? page?.article ?? null }; statusEl.textContent = ''; }
  else statusEl.textContent = res.error;
  render();
}

// Opening reading view closes the popup, so you see it straight away.
readBtn.addEventListener('click', () => void send({ type: 'lucid:toggle' }).then(() => {
  if (page?.open && !new URLSearchParams(location.search).has('tab')) window.close();
}));
dockBtn.addEventListener('click', () => void send({ type: 'lucid:dock', on: !page?.dock }));

// ---------- This site ----------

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

// ---------- Everywhere ----------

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

// ---------- Customize dock ----------

let dragId: DockToolId | null = null;

function renderTools(): void {
  const { order, hidden } = settings.dock;
  const name = (id: DockToolId) => DOCK_TOOLS.find((t) => t.id === id)?.name ?? id;
  const rows = order.map((id) => {
    const li = document.createElement('li');
    li.draggable = true;
    li.dataset.tool = id;
    li.classList.toggle('off', hidden.includes(id));
    const grip = Object.assign(document.createElement('span'), { className: 'grip', textContent: '⋮⋮', title: 'Drag to reorder' });
    const label = Object.assign(document.createElement('span'), { className: 'name', textContent: name(id) });
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !hidden.includes(id) });
    box.setAttribute('aria-label', `Show ${name(id)} on the dock`);
    box.addEventListener('change', () => void saveDock((d) => {
      d.hidden = box.checked ? d.hidden.filter((x) => x !== id) : [...d.hidden, id];
    }));
    li.append(grip, label, box);
    li.addEventListener('dragstart', (e) => { dragId = id; li.classList.add('dragging'); e.dataTransfer?.setData('text/plain', id); });
    li.addEventListener('dragend', () => { dragId = null; li.classList.remove('dragging'); });
    li.addEventListener('dragover', (e) => { e.preventDefault(); li.classList.add('over'); });
    li.addEventListener('dragleave', () => li.classList.remove('over'));
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      li.classList.remove('over');
      const from = (e.dataTransfer?.getData('text/plain') || dragId) as DockToolId | null;
      if (from && from !== id) void saveDock((d) => { d.order = moveBefore(d.order, from, id); });
    });
    // Keyboard: Alt+Up / Alt+Down on the checkbox moves the tool.
    box.addEventListener('keydown', (e) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      void saveDock((d) => { d.order = moveBy(d.order, id, e.key === 'ArrowUp' ? -1 : 1); }).then(() => {
        (toolsList.querySelector(`[data-tool="${id}"] input`) as HTMLInputElement | null)?.focus();
      });
    });
    return li;
  });
  const gear = document.createElement('li');
  gear.append(Object.assign(document.createElement('span'), { className: 'name', textContent: 'Settings (gear)' }),
    Object.assign(document.createElement('span'), { className: 'fixed', textContent: 'always shown' }));
  toolsList.replaceChildren(...rows, gear);
}

function moveBefore(order: DockToolId[], from: DockToolId, to: DockToolId): DockToolId[] {
  const rest = order.filter((x) => x !== from);
  const i = rest.indexOf(to);
  // Dragging down drops after the target; up drops before it.
  const after = order.indexOf(from) < order.indexOf(to);
  rest.splice(after ? i + 1 : i, 0, from);
  return rest;
}

function moveBy(order: DockToolId[], id: DockToolId, d: number): DockToolId[] {
  const i = order.indexOf(id), j = Math.max(0, Math.min(order.length - 1, i + d));
  const out = [...order];
  out.splice(i, 1);
  out.splice(j, 0, id);
  return out;
}

async function saveDock(fn: (d: Settings['dock']) => void): Promise<void> {
  settings = await updateSettings((s) => fn(s.dock));
  renderTools();
}

init();

$<HTMLAnchorElement>('options').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});
