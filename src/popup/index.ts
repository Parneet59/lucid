import { sendToTab } from '../shared/inject';
import type { LucidRequest, LucidResponse, PanelTab } from '../shared/messages';
import { loadSettings, updateSettings, type Settings } from '../shared/settings';
import { originPattern } from '../shared/autoopen';
import { ph } from '../shared/phosphor';

// What you see when you click the Lucid icon. A Reader View switch (it applies
// at once; "Always on this site" appears once it's on), then the other tools,
// which act on the page (or in Reader View), and "Pin tools to page", which puts
// the same tools in Lucid's dock on the page. "AI tools" turns Explain, Simplify,
// Ask, Translate and Summary on or off everywhere (also in Settings).

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const card = $<HTMLElement>('reader-card');
const reader = $<HTMLInputElement>('reader');
const desc = $<HTMLParagraphElement>('reader-desc');
const alwaysRow = $<HTMLDivElement>('always-row');
const always = $<HTMLInputElement>('always');
const listen = $<HTMLButtonElement>('t-listen');
const guide = $<HTMLInputElement>('guide');
const toolbar = $<HTMLInputElement>('toolbar');
const ai = $<HTMLInputElement>('ai');
const summaryRow = $<HTMLButtonElement>('t-summary');
const panels = [...document.querySelectorAll<HTMLButtonElement>('.tool[data-tab]')];
const statusEl = $<HTMLDivElement>('status');
const inTest = new URLSearchParams(location.search).has('tab');
const DESC = 'Just the article, in your own font, size and colours.';

for (const el of document.querySelectorAll<SVGElement>('svg[data-ph]')) {
  el.outerHTML = ph(el.dataset.ph!, 20, el.getAttribute('class') ?? '');
}

let settings: Settings;
let tabId: number | undefined;
let page: Extract<LucidResponse, { ok: true }> | null = null;
let host = '';
let canRun = true;
let cantRunWhy = '';

const hasArticle = () => !!page?.article || !!page?.open;
const ruleOn = () => !!settings.siteRules[host]?.autoOpen;
const close = () => { if (!inTest) window.close(); };

async function init(): Promise<void> {
  settings = await loadSettings();
  // ?tab=<id> lets tests point the popup at a tab.
  const forced = Number(new URLSearchParams(location.search).get('tab'));
  tabId = forced || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (tabId !== undefined) {
    const res = await sendToTab(tabId, { type: 'lucid:status' });
    if (res.ok) { page = res; host = res.host ?? ''; }
    else { canRun = false; cantRunWhy = res.error; }
  } else canRun = false;
  render();
  reader.focus({ focusVisible: false } as FocusOptions);
}

function setOff(el: HTMLElement, off: boolean): void {
  el.classList.toggle('off', off);
  if (el instanceof HTMLButtonElement) el.disabled = off;
  else el.setAttribute('aria-disabled', String(off));
}

function render(): void {
  const article = canRun && hasArticle();
  const open = !!page?.open;
  reader.checked = open;
  reader.disabled = !article;
  card.classList.toggle('on', open);
  card.classList.toggle('off', !article);
  desc.textContent = !canRun ? cantRunWhy : article ? DESC : 'No article on this page';

  // "Always on this site" shows while Reader View is on, or while the rule is set.
  const showAlways = canRun && !!host && (open || ruleOn());
  if (showAlways && alwaysRow.hidden) alwaysRow.classList.add('show');
  alwaysRow.hidden = !showAlways;
  always.checked = ruleOn();

  const playing = page?.listen === 'playing';
  $('listen-ico').innerHTML = ph(playing ? 'pause-circle-fill' : 'play-circle-fill', 28);
  listen.setAttribute('aria-label', playing ? 'Pause reading aloud' : page?.listen === 'paused' ? 'Resume reading aloud' : 'Read aloud');
  setOff(listen, !article);
  guide.checked = !!page?.ruler;
  guide.disabled = !canRun;
  setOff(guide.closest('.tool')!, !canRun);
  for (const b of panels) setOff(b, !canRun || (b.dataset.tab !== 'highlights' && !article));
  toolbar.checked = settings.pageToolbar;
  // AI tools off: Summary is AI, so its row goes too.
  ai.checked = settings.aiTools;
  summaryRow.hidden = !settings.aiTools;
}

async function send(req: LucidRequest): Promise<boolean> {
  if (tabId === undefined || !canRun) return false;
  const res = await sendToTab(tabId, req);
  if (!res.ok) { statusEl.textContent = res.error; return false; }
  page = { ...res, article: res.article ?? page?.article ?? null };
  statusEl.textContent = '';
  return true;
}

reader.addEventListener('change', async () => {
  await send({ type: reader.checked ? 'lucid:open' : 'lucid:close' });
  render();
});

// "Always on this site": needs permission to run there by itself.
always.addEventListener('change', async () => {
  const want = always.checked;
  if (!host || want === ruleOn()) return;
  if (want && !(await chrome.permissions.request({ origins: [originPattern(host)] }))) {
    always.checked = false;
    statusEl.textContent = 'Chrome permission was declined, so Lucid will ask again next time.';
    return;
  }
  settings = await updateSettings((s) => {
    const rule = (s.siteRules[host] ??= {});
    if (want) rule.autoOpen = true; else delete rule.autoOpen;
    if (!rule.presetId && !rule.typography && !rule.autoOpen) delete s.siteRules[host];
  });
  // (The background re-registers the auto-open script when settings change.)
  render();
});

listen.addEventListener('click', async () => {
  if (listen.disabled) return;
  if (await send({ type: 'lucid:listen' })) close();
  render();
});

guide.addEventListener('change', async () => {
  await send({ type: 'lucid:ruler', on: guide.checked });
  render();
});

for (const b of panels) {
  b.addEventListener('click', async () => {
    if (b.disabled) return;
    if (await send({ type: 'lucid:panel', tab: b.dataset.tab as PanelTab })) close();
  });
}

// One setting for every page; the page you're on follows straight away.
toolbar.addEventListener('change', async () => {
  const on = toolbar.checked;
  settings = await updateSettings((s) => { s.pageToolbar = on; });
  await send({ type: 'lucid:dock', on });
  render();
});

// The same switch as in Settings; open pages follow through the settings change.
ai.addEventListener('change', async () => {
  const on = ai.checked;
  settings = await updateSettings((s) => { s.aiTools = on; });
  render();
});

$('options').addEventListener('click', () => { chrome.runtime.openOptionsPage(); close(); });

void init();
