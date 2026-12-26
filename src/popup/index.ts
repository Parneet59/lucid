import { sendToTab } from '../shared/inject';
import type { LucidRequest, LucidResponse } from '../shared/messages';
import { colorPicker, COLORPICK_CSS } from '../shared/colorpick';
import { GUIDE_LABELS, guideHint, guideRows, heightKey, widthKey, widthText, type GuideRow } from '../shared/guidespec';
import { glideOnClick, setRange, valueOf } from '../shared/tween';
import { showRow } from '../shared/rowmotion';
import { DOCK_EXPANDED_KEY, guideRgb, isHex, loadSettings, RULER_LIMITS, TINTS, updateSettings, type RulerSettings, type Settings } from '../shared/settings';
import { autoOpenRule, originPattern } from '../shared/autoopen';
import { POPUP_PORT, tourWanted } from '../shared/tourseen';
import { ph } from '../shared/hugeicons';

// What you see when you click the Lucid icon (user's pick, 2026-12-15): a Reader View
// card with one button, then one card per tool (folded away while Reader View is open: its
// toolbar has them). Each tool has a switch; while it's on,
// its settings show inside its card (Read aloud has none: its player bar on the page has them; Reading guide: the same rows as
// Reader View's guide panel, from shared/guidespec.ts; Outline: a plain switch). "Floating toolbar" (header button)
// puts the same tools in Lucid's dock on the page. "AI tools" turns Explain, Simplify,
// Ask, Translate and Summary on or off everywhere (also in Settings).

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const readerCard = $<HTMLElement>('reader-card');
const reader = $<HTMLButtonElement>('reader');
const retry = $<HTMLButtonElement>('reader-retry');
const desc = $<HTMLSpanElement>('reader-desc');
const alwaysRow = $<HTMLDivElement>('always-row');
const always = $<HTMLInputElement>('always');
const tools = $<HTMLDivElement>('tools');
const listen = $<HTMLInputElement>('listen');
const guide = $<HTMLInputElement>('guide');
const panel = $<HTMLInputElement>('panel');
const toolbar = $<HTMLButtonElement>('toolbar');
const ai = $<HTMLInputElement>('ai');
const gHeight = $<HTMLInputElement>('g-height');
const gStrength = $<HTMLInputElement>('g-strength');
const gDimming = $<HTMLInputElement>('g-dimming');
const gWidth = $<HTMLInputElement>('g-width');
const gPosition = $<HTMLInputElement>('g-position');
const gFollow = $<HTMLInputElement>('g-follow');
const statusEl = $<HTMLDivElement>('status');
const inTest = new URLSearchParams(location.search).has('tab');
const DESC = 'A clean, distraction-free reading space, customized to your preferences';

for (const el of document.querySelectorAll<SVGElement>('svg[data-ph]')) {
  el.outerHTML = ph(el.dataset.ph!, 20, el.getAttribute('class') ?? '');
}

let settings: Settings;
let tabId: number | undefined;
let page: Extract<LucidResponse, { ok: true }> | null = null;
let host = '';
let canRun = true;
let cantRunWhy = '';
let aiReady = true; // false: AI tools are on but no AI can answer yet

const hasArticle = () => !!page?.article || !!page?.open;
const ruleOn = () => !!autoOpenRule(settings.siteRules, host);

async function init(): Promise<void> {
  settings = await loadSettings();
  // ?tab=<id> lets tests point the popup at a tab.
  const forced = Number(new URLSearchParams(location.search).get('tab'));
  tabId = forced || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (tabId !== undefined) {
    const res = await sendToTab(tabId, { type: 'lucid:status' });
    if (res.ok) {
      page = res;
      host = res.host ?? '';
      chrome.tabs.connect(tabId, { name: POPUP_PORT }); // tells the page the popup is open, until it closes
    } else { canRun = false; cantRunWhy = res.error; }
  } else canRun = false;
  aiReady = (await chrome.runtime.sendMessage({ type: 'lucid:aiReady' }).catch(() => null) as { ready?: boolean } | null)?.ready ?? true;
  buildColors();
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

function render(): void {
  const article = canRun && hasArticle();
  const open = !!page?.open;
  reader.setAttribute('aria-pressed', String(open));
  reader.setAttribute('aria-label', open ? 'Back to the original page' : 'Start reading'); // the labels cross-fade in CSS
  reader.disabled = !article;
  readerCard.classList.toggle('off', !article);
  desc.textContent = !canRun ? cantRunWhy : article ? DESC : "Lucid couldn't find an article here. Open the article itself, then try again.";
  retry.hidden = !canRun || article; // some pages finish loading late

  // The tools are in Reader View's own toolbar, so the popup shows only the card while it's open.
  tools.classList.toggle('shut', open);
  tools.inert = open;

  // "Always on this site" shows while Reader View is on, or while the rule is set.
  const showAlways = canRun && !!host && (open || ruleOn());
  alwaysRow.classList.toggle('open', showAlways);
  alwaysRow.inert = !showAlways;
  readerCard.classList.toggle('live', open); // the green dot on the icon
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

  // Outline (user, 2026-12-16): one switch that opens the panel (Outline and Highlights tabs, as in
  // Reader View) on Outline. Needs an article to have sections.
  panel.checked = (page?.panel ?? null) !== null;
  panel.disabled = !article;
  setCard('c-panel', panel.checked, !article);

  ai.checked = settings.aiTools;
  $('ai-more').dataset.empty = String(aiReady);
  setCard('c-ai', ai.checked, false);
  document.documentElement.classList.toggle('reduce-motion', settings.motion === 'reduce' || (settings.motion === 'system' && matchMedia('(prefers-reduced-motion: reduce)').matches));
  const pinned = settings.pageToolbar;
  toolbar.setAttribute('aria-pressed', String(pinned));
  // Reader View's own toolbar holds the tools, so there's no floating one to show: greyed out until
  // you're back on the page (user, 2026-12-25). It keeps its tooltip, which says why.
  toolbar.setAttribute('aria-disabled', String(open));
  toolbar.dataset.tip = open ? 'Floating toolbar: not used in Reader View' : 'Floating toolbar';
  toolbar.setAttribute('aria-label', toolbar.dataset.tip);
}

let picking = false; // the any-color picker is open
let shownStyle: RulerSettings['style'] | null = null;
const reduced = () => document.documentElement.classList.contains('reduce-motion');
function renderGuide(r: RulerSettings): void {
  // The rows Reader View's panel shows for these settings, in its order (shared/guidespec.ts).
  // Once the popup is up, they open and fold smoothly.
  const rows = new Set(guideRows(r, picking));
  const animate = document.body.classList.contains('ready') && !reduced();
  for (const el of document.querySelectorAll<HTMLElement>('#c-guide [data-row]')) showRow(el, rows.has(el.dataset.row as GuideRow), animate);
  for (const b of $('g-kind').querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.kind === r.style));
  const jump = shownStyle !== r.style; // the other mode has its own sizes
  if (jump) {
    // One mode's line may wrap where the other's doesn't: its height glides too.
    const hint = $('g-hint'), was = hint.offsetHeight;
    hint.textContent = guideHint(r);
    if (shownStyle) hint.animate([{ opacity: 0, ...(animate && { height: `${was}px` }) }, { opacity: 1, ...(animate && { height: `${hint.offsetHeight}px` }) }], { duration: 220, easing: 'cubic-bezier(.22,.61,.36,1)' });
    shownStyle = r.style;
  }
  const own = isHex(r.color);
  for (const b of $('g-colors').querySelectorAll<HTMLButtonElement>('[data-tint]')) b.setAttribute('aria-pressed', String(b.dataset.tint === r.color));
  gAny.setAttribute('aria-pressed', String(own));
  gAny.setAttribute('aria-expanded', String(rows.has('pick')));
  gAny.classList.toggle('on', own);
  if (own) gAny.style.setProperty('--any', r.color);
  const L = RULER_LIMITS;
  const range = (el: HTMLInputElement, lim: { min: number; max: number; step: number }, v: number, text: string) => {
    if (el.step !== 'any') Object.assign(el, { min: lim.min, max: lim.max, step: lim.step }); // 'any': on its way (tween.ts)
    setRange(el, v, animate && jump);
    el.setAttribute('aria-valuetext', text);
    $(el.id + '-v').textContent = text;
  };
  const w = r[widthKey(r)], ht = r[heightKey(r)];
  range(gWidth, L.width, w, widthText(w));
  range(gHeight, L.height, ht, `${ht}px`);
  range(gStrength, L.opacity, r.opacity, `${r.opacity}%`);
  range(gDimming, L.dimness, r.dimness, `${r.dimness}%`);
  range(gPosition, L.position, r.position, `${r.position}%`);
  gFollow.checked = r.mode === 'follow';
}

const gAny = document.createElement('button');
type Hex = `#${string}`;
const hexNow = (): Hex => {
  const r = settings.ruler;
  return isHex(r.color) ? r.color : r.customColor ?? `#${guideRgb(r.color).split(', ').map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
};
const picker = colorPicker('Tint color', '#ffe25a', (hex) => setGuide({ color: hex as Hex, customColor: hex as Hex }));

function buildColors(): void {
  document.head.append(Object.assign(document.createElement('style'), { textContent: COLORPICK_CSS }));
  gAny.type = 'button';
  gAny.className = 'cp-any';
  gAny.title = GUIDE_LABELS.any;
  gAny.setAttribute('aria-label', GUIDE_LABELS.any);
  gAny.setAttribute('aria-controls', 'g-pick');
  $('g-pick').append(picker.el);
  $('g-colors').replaceChildren(...TINTS.map((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.tint = t.id;
    b.style.background = `rgb(${t.rgb})`;
    b.setAttribute('aria-label', t.name);
    b.title = t.name;
    return b;
  }), gAny);
}

async function send(req: LucidRequest): Promise<boolean> {
  if (tabId === undefined || !canRun) return false;
  const res = await sendToTab(tabId, req);
  if (!res.ok) { statusEl.textContent = res.error; return false; }
  page = { ...res, article: res.article ?? page?.article ?? null };
  statusEl.textContent = '';
  return true;
}

// Look again: the page may have finished loading.
retry.addEventListener('click', async () => {
  if (tabId === undefined) return;
  const res = await sendToTab(tabId, { type: 'lucid:status' });
  if (res.ok) { page = res; host = res.host ?? ''; }
  render();
  if (hasArticle()) reader.focus();
});

let busy = false;
reader.addEventListener('click', async () => {
  if (reader.disabled || !page || busy) return;
  busy = true;
  // Change the popup at once, so it moves with the click; the page catches up (and if it fails, the popup goes back).
  const was = page.open;
  page = { ...page, open: !was };
  render();
  const done = await send({ type: was ? 'lucid:close' : 'lucid:open' });
  if (!done) page = { ...page!, open: was };
  // The first time, tips point at the tools right behind this popup: get out of their way (user, 2026-12-26).
  else if (!was && await tourWanted()) window.close();
  busy = false;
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
  const wide = want ? undefined : autoOpenRule(settings.siteRules, host);
  settings = await updateSettings((s) => {
    if (want) { (s.siteRules[host] ??= {}).autoOpen = true; return; }
    for (let key = autoOpenRule(s.siteRules, host); key; key = autoOpenRule(s.siteRules, host)) {
      const rule = s.siteRules[key];
      delete rule.autoOpen;
      if (!rule.presetId && !rule.typography) delete s.siteRules[key];
    }
  });
  // (The background re-registers the auto-open script when settings change.)
  render();
  if (wide?.startsWith('*.')) statusEl.textContent = `Turned off for all of ${wide.slice(2)}.`;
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
$('g-kind').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-kind]');
  if (b) setGuide({ style: b.dataset.kind as RulerSettings['style'] }, true);
});
$('g-colors').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tint]');
  if (b) { picking = false; setGuide({ color: b.dataset.tint as RulerSettings['color'] }, true); }
});
// Any color: the first click uses the last color picked (or starts from the current tint) and opens the picker.
gAny.addEventListener('click', () => {
  picking = !(picking && isHex(settings.ruler.color));
  const color = hexNow();
  picker.set(color);
  setGuide({ color, customColor: color }, true);
});
for (const el of [gWidth, gHeight, gStrength, gDimming, gPosition]) glideOnClick(el, () => !reduced());
// Width and Height belong to the mode: each remembers its own.
gWidth.addEventListener('input', () => setGuide({ [widthKey(settings.ruler)]: valueOf(gWidth) }));
gHeight.addEventListener('input', () => setGuide({ [heightKey(settings.ruler)]: valueOf(gHeight) }));
gStrength.addEventListener('input', () => setGuide({ opacity: valueOf(gStrength) }));
gDimming.addEventListener('input', () => setGuide({ dimness: valueOf(gDimming) }));
gPosition.addEventListener('input', () => setGuide({ position: valueOf(gPosition) }));
gFollow.addEventListener('change', () => setGuide({ mode: gFollow.checked ? 'follow' : 'fixed' }, true));

panel.addEventListener('change', async () => {
  await send(panel.checked ? { type: 'lucid:panel', tab: 'contents' } : { type: 'lucid:panelClose' });
  render();
});

// One setting for every page; the page you're on follows straight away.
toolbar.addEventListener('click', async () => {
  if (toolbar.getAttribute('aria-disabled') === 'true') return;
  const on = toolbar.getAttribute('aria-pressed') !== 'true';
  // It opens in full everywhere, even if it was folded to the circle before (user, 2026-12-26). Saved first,
  // because open pages build the toolbar as soon as the setting changes.
  if (on) await chrome.storage.local.set({ [DOCK_EXPANDED_KEY]: true });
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

$('ai-setup').addEventListener('click', () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL('options.html?pane=ai') });
  if (!inTest) window.close();
});

// The gear opens Settings as a window on the page, like the floating toolbar's gear (user, 2026-12-18).
// Where Lucid can't run (browser pages, the Web Store, PDFs) it opens in a tab instead.
$('options').addEventListener('click', async () => {
  if (!(await send({ type: 'lucid:settings' }))) chrome.runtime.openOptionsPage();
  if (!inTest) window.close();
});

void init();
