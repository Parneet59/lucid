import { sendToTab } from '../shared/inject';
import type { LucidRequest, LucidResponse, PanelTab } from '../shared/messages';
import { guideRows, opacityKey, type GuideRow } from '../shared/guidespec';
import { loadSettings, RULER_LIMITS, TINTS, updateSettings, type RulerSettings, type Settings } from '../shared/settings';
import { originPattern } from '../shared/autoopen';
import { ph } from '../shared/hugeicons';

// What you see when you click the Lucid icon (user's pick, 2026-12-15): a Reader View
// card with one button, then one card per tool. Each tool has a switch; while it's on,
// its settings show inside its card (Read aloud has none: its player bar on the page has them; Reading guide: the same rows as
// Reader View's guide panel, from shared/guidespec.ts; Side panel: which tab). "Floating toolbar" (header button)
// puts the same tools in Lucid's dock on the page. "AI tools" turns Explain, Simplify,
// Ask, Translate and Summary on or off everywhere (also in Settings).

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const readerCard = $<HTMLElement>('reader-card');
const reader = $<HTMLButtonElement>('reader');
const desc = $<HTMLSpanElement>('reader-desc');
const alwaysRow = $<HTMLLabelElement>('always-row');
const always = $<HTMLInputElement>('always');
const listen = $<HTMLInputElement>('listen');
const guide = $<HTMLInputElement>('guide');
const panel = $<HTMLInputElement>('panel');
const toolbar = $<HTMLButtonElement>('toolbar');
const ai = $<HTMLInputElement>('ai');
const gHeight = $<HTMLInputElement>('g-height');
const gAmount = $<HTMLInputElement>('g-amount');
const gWidth = $<HTMLInputElement>('g-width');
const gPosition = $<HTMLInputElement>('g-position');
const gDim = $<HTMLInputElement>('g-dim');
const gFollow = $<HTMLInputElement>('g-follow');
const statusEl = $<HTMLDivElement>('status');
const inTest = new URLSearchParams(location.search).has('tab');
const DESC = 'Just the article, in your own font, size and colours';
const TAB_KEY = 'lucid-popup-tab';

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
  buildColours();
  render();
  // No transitions on the first paint: open trays are simply open.
  requestAnimationFrame(() => document.body.classList.add('ready'));
  if (!reader.disabled) reader.focus({ focusVisible: false } as FocusOptions);
}

// A tool card: off (can't run here) and on (its settings show).
function setCard(id: string, on: boolean, off: boolean): void {
  const c = $(id);
  c.classList.toggle('on', on && !off);
  c.classList.toggle('off', off);
  const more = c.querySelector<HTMLElement>('.more');
  if (more) {
    const open = on && !off && more.dataset.empty !== 'true';
    more.classList.toggle('open', open);
    more.inert = !open;
  }
}

function panelTabs(): PanelTab[] {
  if (!hasArticle() || !canRun) return ['highlights'];
  // In Reader View the Summary sits under the headline, not in the side panel.
  if (page?.open) return ['contents', 'highlights'];
  return settings.aiTools ? ['summary', 'contents', 'highlights'] : ['contents', 'highlights'];
}

function render(): void {
  const article = canRun && hasArticle();
  const open = !!page?.open;
  reader.setAttribute('aria-pressed', String(open));
  reader.textContent = open ? 'Back to the original page' : 'Start reading';
  reader.disabled = !article;
  readerCard.classList.toggle('off', !article);
  desc.textContent = !canRun ? cantRunWhy : article ? DESC : 'No article on this page';

  // "Always on this site" shows while Reader View is on, or while the rule is set.
  const showAlways = canRun && !!host && (open || ruleOn());
  if (showAlways && alwaysRow.hidden) alwaysRow.classList.add('show');
  alwaysRow.hidden = !showAlways;
  always.checked = ruleOn();

  // Read aloud: the switch starts or stops it; the player bar on the page has every control.
  const st = page?.listen ?? null;
  listen.checked = st !== null && article;
  listen.disabled = !article;
  setCard('c-listen', listen.checked, !article);

  // Reading guide.
  guide.checked = !!page?.ruler;
  guide.disabled = !canRun;
  setCard('c-guide', guide.checked, !canRun);
  renderGuide(settings.ruler);

  // Side panel: one switch, and which tab it shows.
  const tabs = panelTabs();
  const shown = page?.panel ?? null;
  panel.checked = shown !== null;
  panel.disabled = !canRun;
  const more = $('c-panel').querySelector<HTMLElement>('.more')!;
  more.dataset.empty = String(tabs.length < 2);
  setCard('c-panel', panel.checked, !canRun);
  $('sd-panel').textContent = tabs.length < 2 ? 'Your highlights and notes' : tabs.includes('summary') ? 'Summary, outline and your highlights' : 'Outline and your highlights';
  for (const b of $('p-tabs').querySelectorAll<HTMLButtonElement>('button')) {
    const t = b.dataset.tab as PanelTab;
    b.hidden = !tabs.includes(t);
    b.setAttribute('aria-pressed', String(shown === t));
  }

  ai.checked = settings.aiTools;
  setCard('c-ai', ai.checked, false);
  const pinned = settings.pageToolbar;
  toolbar.setAttribute('aria-pressed', String(pinned));
}

function renderGuide(r: RulerSettings): void {
  // The rows Reader View's panel shows for these settings, in its order (shared/guidespec.ts).
  const rows = new Set(guideRows(r));
  for (const el of document.querySelectorAll<HTMLElement>('#c-guide [data-row]')) el.hidden = !rows.has(el.dataset.row as GuideRow);
  for (const b of $('g-span').querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.span === r.span));
  for (const b of $('g-colours').querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.tint === r.color));
  const L = RULER_LIMITS;
  const range = (el: HTMLInputElement, lim: { min: number; max: number; step: number }, v: number, unit: string) => {
    Object.assign(el, { min: lim.min, max: lim.max, step: lim.step });
    el.value = String(v);
    $(el.id + '-v').textContent = `${v}${unit}`;
  };
  range(gWidth, L.width, r.width, 'px');
  range(gHeight, L.height, r.height, 'px');
  const k = opacityKey(r);
  range(gAmount, L[k], r[k], '%');
  range(gPosition, L.position, r.position, '%');
  gDim.checked = r.style === 'focus';
  gFollow.checked = r.mode === 'follow';
}

function buildColours(): void {
  $('g-colours').replaceChildren(...TINTS.map((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.tint = t.id;
    b.style.background = `rgb(${t.rgb})`;
    b.setAttribute('aria-label', t.name);
    b.title = t.name;
    return b;
  }));
}

async function send(req: LucidRequest): Promise<boolean> {
  if (tabId === undefined || !canRun) return false;
  const res = await sendToTab(tabId, req);
  if (!res.ok) { statusEl.textContent = res.error; return false; }
  page = { ...res, article: res.article ?? page?.article ?? null };
  statusEl.textContent = '';
  return true;
}

reader.addEventListener('click', async () => {
  if (reader.disabled) return;
  await send({ type: page?.open ? 'lucid:close' : 'lucid:open' });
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

// Read aloud: the switch starts or stops it.
listen.addEventListener('change', async () => {
  if (listen.checked) { if (!page?.listen) await send({ type: 'lucid:listen' }); }
  else await send({ type: 'lucid:listenCtl', act: 'stop' });
  render();
});

guide.addEventListener('change', async () => {
  await send({ type: 'lucid:ruler', on: guide.checked });
  render();
});

// Guide settings are remembered for every page; a guide that's on follows them as you change them.
let pending: Partial<RulerSettings> = {};
let timer = 0;
function setGuide(patch: Partial<RulerSettings>, now = false): void {
  Object.assign(settings.ruler, patch);
  Object.assign(pending, patch);
  renderGuide(settings.ruler);
  clearTimeout(timer);
  const flush = () => { const p = pending; pending = {}; void updateSettings((s) => { Object.assign(s.ruler, p); }); };
  if (now) flush(); else timer = window.setTimeout(flush, 60);
}
$('g-span').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-span]');
  if (b) setGuide({ span: b.dataset.span as RulerSettings['span'] }, true);
});
$('g-colours').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tint]');
  if (b) setGuide({ color: b.dataset.tint as RulerSettings['color'] }, true);
});
gWidth.addEventListener('input', () => setGuide({ width: Number(gWidth.value) }));
gHeight.addEventListener('input', () => setGuide({ height: Number(gHeight.value) }));
gDim.addEventListener('change', () => setGuide({ style: gDim.checked ? 'focus' : 'ruler' }, true));
gAmount.addEventListener('input', () => setGuide({ [opacityKey(settings.ruler)]: Number(gAmount.value) }));
gPosition.addEventListener('input', () => setGuide({ position: Number(gPosition.value) }));
gFollow.addEventListener('change', () => setGuide({ mode: gFollow.checked ? 'follow' : 'fixed' }, true));

// Side panel: the switch opens it on the tab you used last; the tabs switch it.
function lastTab(): PanelTab {
  const tabs = panelTabs();
  let t: PanelTab | null = null;
  try { t = localStorage.getItem(TAB_KEY) as PanelTab | null; } catch { /* no storage */ }
  return t && tabs.includes(t) ? t : tabs.includes('contents') ? 'contents' : tabs[0];
}
async function showTab(tab: PanelTab): Promise<void> {
  try { localStorage.setItem(TAB_KEY, tab); } catch { /* no storage */ }
  await send({ type: 'lucid:panel', tab });
  // Reader View's panel opens on its own tab; the content script reports it back.
  render();
}
panel.addEventListener('change', async () => {
  if (panel.checked) await showTab(lastTab());
  else { await send({ type: 'lucid:panelClose' }); render(); }
});
$('p-tabs').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tab]');
  if (b) void showTab(b.dataset.tab as PanelTab);
});

// One setting for every page; the page you're on follows straight away.
toolbar.addEventListener('click', async () => {
  const on = toolbar.getAttribute('aria-pressed') !== 'true';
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

$('options').addEventListener('click', () => { chrome.runtime.openOptionsPage(); if (!inTest) window.close(); });

void init();
