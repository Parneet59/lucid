import type { Article } from './extract';
import { MOTION_CSS, watchMotion } from './motion';
import { READER_CSS } from './styles';
import { buildControls, typographyVars, type ControlsState } from './controls';
import { addWordAnchors, ParagraphFocus } from './aids';
import { ensureFonts } from './fonts';
import { ArticleMap, articleKey, flash, ResumeTracker } from './nav';
import { hidePausePrompt, readerClosed } from './pause';
import { closePagePanel } from './pagepanel';
import { h } from './dom';
import { raiseRuler } from './ruler';
import { SelectionTools } from './selection';
import type { Highlights } from './highlights';
import { reloadPageHighlights } from './pagehl';
import { pageTools } from './pagetools';
import { SidePanel } from './sidepanel';
import { HL_LIST_CSS } from './hllist';
import { onPopupOpened, onUiChange, popupOpened, uiChanged } from './events';
import { KeyPoints } from './keypoints';
import { ICONS } from './icons';
import { besideRect, dockAnchor, isFlat, isRailShown, raiseDock, railFollow, readerGone, showRail } from './dock';
import { loadSettings, onSettingsChanged, presetById, typographyFor, type Typography } from '../shared/settings';

const HOST_ID = 'lucid-reader-host';

let host: HTMLElement | null = null;
let state: ControlsState | null = null;
let refreshControls: (() => void) | null = null;
let savedOverflow = '';
let savedScrollY = 0;
let listening = false;
let focus: ParagraphFocus | null = null;
let map: ArticleMap | null = null;
let resume: ResumeTracker | null = null;
let tools: SelectionTools<Highlights> | null = null;
let side: SidePanel | null = null;
let panelEl: HTMLElement | null = null;
let columnWatch: ResizeObserver | null = null;
let keyPoints: KeyPoints | null = null;
let offUi: (() => void) | null = null;

export function isOpen(): boolean {
  return host !== null && host.isConnected;
}

export async function openOverlay(article: Article, presetId?: string): Promise<void> {
  if (isOpen()) return;
  const settings = await loadSettings();
  // A preset asked for by name (one click from the dock), else whatever was
  // saved for this page, this site or everywhere, else the default preset.
  const pageKey = articleKey();
  const chosen = presetById(settings, presetId);
  const start = chosen ? { presetId: chosen.id, typography: { ...chosen.typography }, source: null } : typographyFor(settings, location.hostname, pageKey);
  state = { settings, ...start, host: location.hostname, pageKey };

  savedScrollY = window.scrollY;
  savedOverflow = document.documentElement.style.overflow;

  host = document.createElement('div');
  host.id = HOST_ID;
  // Everything lives in a shadow root so page CSS can't leak in and ours can't leak out.
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  root.appendChild(Object.assign(document.createElement('style'), { textContent: READER_CSS + HL_LIST_CSS + MOTION_CSS }));
  watchMotion(host);

  const scroller = document.createElement('div');
  scroller.className = 'lucid-scroller';
  scroller.tabIndex = -1;

  ensureFonts();
  const articleEl = renderArticle(article);
  const body = articleEl.querySelector('.lucid-body') as HTMLElement;
  focus = new ParagraphFocus(scroller, body);

  map = new ArticleMap(scroller, body, article.title);
  map.setMinutes(Number(articleEl.querySelector<HTMLElement>('.lucid-time')?.dataset.minutes) || 0);
  // The dock replaces the old top bar; only the Aa panel from controls is used.
  const { panel, refresh, setOnHide } = buildControls(state, (t) => { applyStyle(scroller, body, t); uiChanged(); }, () => lineLength());
  setOnHide(() => uiChanged());
  refreshControls = refresh;
  panelEl = panel;

  // A main landmark for screen readers, holding the article.
  scroller.append(map.progress, panel, h('main', { class: 'lucid-main' }, articleEl));
  root.appendChild(scroller);
  applyStyle(scroller, body, state.typography);

  tools = SelectionTools.forReader(root, scroller, body, article.title);
  // Click an image or diagram to see it full size.
  body.addEventListener('click', (e) => {
    const img = (e.target as Element).closest?.('img');
    if (!img || !(img instanceof HTMLImageElement)) return;
    e.preventDefault();
    openLightbox(scroller, img);
  });
  // Key points, under the headline. (Listen lives on the dock, next to the player.)
  keyPoints = new KeyPoints(scroller, body, article.title);
  const kp = keyPoints;
  const kpBtn = h('button', { type: 'button', class: 'lucid-act', 'data-act': 'keypoints', onclick: () => { kp.toggle(); syncActs(); } });
  kpBtn.innerHTML = `${ICONS.spark}<span>Key points</span>`;
  const syncActs = () => {
    kpBtn.classList.toggle('on', kp.isOpen());
  };
  syncActs();
  offUi = onUiChange(syncActs);
  body.before(h('div', { class: 'lucid-acts' }, kpBtn), kp.el);
  side = new SidePanel(scroller, map, tools.highlights, () => uiChanged());
  scroller.append(side.el, side.handle);
  void side.restore();

  document.documentElement.appendChild(host);
  raiseDock();
  void showRail(); // reading view: the header replaces the dock
  pageTools()?.dismissBar();
  pageTools()?.closeCard();
  columnWatch = new ResizeObserver(() => railFollow());
  columnWatch.observe(articleEl);
  raiseRuler();
  document.documentElement.style.overflow = 'hidden';
  // Window capture runs before the page's own shortcut handlers.
  window.addEventListener('keydown', onKeyDown, true);
  // Keep the page from reacting to input meant for the reader: its key
  // shortcuts, and wheel/touch handlers that would block our scrolling.
  for (const type of ['keydown', 'keyup', 'keypress', 'wheel', 'touchmove', 'mousedown', 'mouseup', 'click']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }
  scroller.focus({ preventScroll: true });
  window.addEventListener('pagehide', onPageHide);

  void tools.highlights.restore();
  resume = new ResumeTracker(scroller, body);
  const r = resume;
  // Wait a frame so fonts/layout settle before measuring.
  hidePausePrompt();
  closePagePanel();
  const m = map;
  requestAnimationFrame(async () => {
    const at = await r.restore();
    if (!at || !isOpen()) return;
    // Show where you paused: a mark beside the paragraph, a brief tint,
    // and "Paused here" in the outline.
    at.el.classList.add('lucid-paused');
    at.el.title = 'You paused here last time';
    flash(at.el);
    m.markPaused(at.el, at.pct);
    showResumeToast(scroller, at.pct, r, () => { at.el.classList.remove('lucid-paused'); at.el.removeAttribute('title'); m.clearPaused(); });
  });

  // Keep presets in sync if they change elsewhere (popup, another tab).
  if (!listening) {
    listening = true;
    onSettingsChanged((s) => {
      if (!state || !isOpen()) return;
      state.settings = s;
      refreshControls?.();
    });
  }
  uiChanged();
}

// Whole-article read aloud: start, or pause/resume if already reading.
export function toggleListen(): void {
  if (!tools) return;
  if (tools.isSpeaking()) tools.togglePause();
  else tools.listen();
}

export function setListenRate(rate: number): void {
  tools?.setRate(rate);
}

// Quick text tweaks from the dock (this page only, like Text settings).
export function currentTypography(): Typography | null {
  return isOpen() && state ? { ...state.typography } : null;
}

export function tweakTypography(patch: Partial<Typography>): void {
  if (!state || !isOpen()) return;
  state.typography = { ...state.typography, ...patch };
  const scroller = host!.shadowRoot!.querySelector('.lucid-scroller') as HTMLElement;
  applyStyle(scroller, scroller.querySelector('.lucid-body') as HTMLElement, state.typography);
  refreshControls?.();
  uiChanged();
}

export function listenState(): 'playing' | 'paused' | null {
  return tools?.playerState() ?? null;
}

export function isTypographyOpen(): boolean { return !!panelEl && !panelEl.hidden; }
export function isSideOpen(): boolean { return !!side?.isOpen(); }

// Another popup opened: the full text panel closes.
onPopupOpened((who) => { if (who !== 'text' && panelEl && !panelEl.hidden) toggleTypography(false); });

export function toggleTypography(force?: boolean): void {
  if (!panelEl) return;
  panelEl.hidden = force === undefined ? !panelEl.hidden : !force;
  // One popup at a time: the dock's menus and panels close.
  if (!panelEl.hidden) { popupOpened('text'); placeTypography(panelEl); }
  refreshControls?.();
  uiChanged();
}

// The full text panel sits beside the dock's Text button, on the side away
// from the screen edge, so it reads as part of the dock.
function placeTypography(el: HTMLElement): void {
  const r = dockAnchor('aa');
  if (!r) { el.style.left = ''; el.style.top = ''; el.classList.remove('lucid-panel-docked'); return; }
  let { x, y } = besideRect(r, el.offsetWidth, el.offsetHeight, isFlat());
  // Under the header: always below it, scrolling inside if it's taller than the room left.
  if (isRailShown()) { y = Math.round(r.bottom + 10); el.style.maxHeight = `${window.innerHeight - y - 8}px`; }
  else el.style.maxHeight = '';
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.classList.add('lucid-panel-docked');
}

// Characters per line in the reading column, measured with the current font.
export function lineLength(): number {
  const article = host?.shadowRoot?.querySelector<HTMLElement>('.lucid-article');
  const body = article?.querySelector<HTMLElement>('.lucid-body');
  if (!article || !body) return 0;
  const probe = document.createElement('span');
  probe.textContent = 'the quick brown fox jumps over a lazy dog and reads on '.repeat(2); // ~110 chars of ordinary text
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;';
  body.append(probe);
  const per = probe.getBoundingClientRect().width / probe.textContent.length;
  probe.remove();
  const cs = getComputedStyle(article);
  const inner = article.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  return per > 0 ? Math.round(inner / per) : 0;
}

// Room at the top for the header bar (reading view with the dock off).
export function setHeaderSpace(on: boolean): void {
  host?.shadowRoot?.querySelector('.lucid-scroller')?.classList.toggle('lucid-has-header', on);
}

// The reader's colours for the header bar, so it matches the theme.
export function readerPalette(): { bg: string; fg: string; line: string; ring: string; accent: string; accentSoft: string } | null {
  const sc = host?.shadowRoot?.querySelector<HTMLElement>('.lucid-scroller');
  if (!sc) return null;
  const cs = getComputedStyle(sc);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return { bg: v('--bg'), fg: v('--fg'), line: v('--line'), ring: v('--muted'), accent: v('--accent'), accentSoft: v('--accent-soft') };
}

// The text column on screen (the header lines up with it).
export function readingColumn(): DOMRect | null {
  const el = host?.shadowRoot?.querySelector<HTMLElement>('.lucid-article');
  const r = el?.getBoundingClientRect();
  return r && r.width ? r : null;
}

export function toggleSide(force?: boolean): void {
  side?.toggle(force);
}

// Switch preset from outside the overlay (popup one-click apply).
export function applyPreset(presetId: string): boolean {
  if (!state || !isOpen()) return false;
  const p = presetById(state.settings, presetId);
  if (!p) return false;
  state.presetId = p.id;
  state.typography = { ...p.typography };
  const scroller = host!.shadowRoot!.querySelector('.lucid-scroller') as HTMLElement;
  applyStyle(scroller, scroller.querySelector('.lucid-body') as HTMLElement, state.typography);
  refreshControls?.();
  uiChanged();
  return true;
}

export function currentPresetId(): string | undefined {
  return isOpen() ? state?.presetId : undefined;
}

export function closeOverlay(): void {
  if (!host) return;
  resume?.saveNow();
  resume = null;
  map = null;
  side = null;
  panelEl = null;
  tools?.destroy();
  tools = null;
  keyPoints?.destroy();
  keyPoints = null;
  offUi?.();
  offUi = null;
  window.removeEventListener('pagehide', onPageHide);
  host.remove();
  host = null;
  state = null;
  refreshControls = null;
  focus = null;
  document.documentElement.style.overflow = savedOverflow;
  window.removeEventListener('keydown', onKeyDown, true);
  readerClosed();
  readerGone();
  void reloadPageHighlights(); // reading view may have changed them
  columnWatch?.disconnect();
  columnWatch = null;
  window.scrollTo(0, savedScrollY);
  uiChanged();
}

function renderArticle(article: Article): HTMLElement {
  const articleEl = document.createElement('article');
  articleEl.className = 'lucid-article';
  // So screen readers (and hyphenation) use the article's own language.
  if (article.lang) articleEl.lang = article.lang;

  const h1 = document.createElement('h1');
  h1.className = 'lucid-title';
  h1.textContent = article.title;
  articleEl.appendChild(h1);

  const body = document.createElement('div');
  body.className = 'lucid-body';
  // Readability output: scripts, styles and event handlers are already stripped.
  body.innerHTML = article.contentHtml;
  hardenLinks(body);
  dropDuplicateTitle(body, article.title);
  articleEl.appendChild(articleInfo(article, body));
  articleEl.appendChild(body);
  return articleEl;
}

// Reading time: ~230 words a minute, plus a little for each figure.
export function readingMinutes(words: number, figures: number): number {
  return Math.max(1, Math.round(words / 230 + (figures * 10) / 60));
}

// The info under the headline: who and where, when, and how long it takes.
function articleInfo(article: Article, body: HTMLElement): HTMLElement {
  const site = article.siteName || location.hostname.replace(/^www\./, '');
  const by = article.byline && !site.toLowerCase().includes(article.byline.toLowerCase()) ? `By ${article.byline}` : null;
  const date = article.published
    ? article.published.toLocaleDateString(article.lang || undefined, { year: 'numeric', month: 'short', day: 'numeric' })
    : null;
  const figures = body.querySelectorAll('img, svg, video').length;
  const mins = readingMinutes(article.words, figures);
  const sep = () => h('span', { class: 'lucid-sep', 'aria-hidden': 'true' }, '·');
  const join = (parts: (HTMLElement | null)[]) => parts.filter((x): x is HTMLElement => !!x).flatMap((x, i) => (i ? [sep(), x] : [x]));

  const who = join([
    by ? h('span', { class: 'lucid-by' }, by) : null,
    h('span', { class: 'lucid-site' }, site),
    date ? h('time', { datetime: article.published!.toISOString() }, date) : null,
  ]);
  const stats = join([
    h('span', { class: 'lucid-time', 'data-minutes': String(mins) }, `${mins} min read`),
    h('span', {}, `${article.words.toLocaleString()} words`),
    figures ? h('span', {}, `${figures} ${figures === 1 ? 'image' : 'images'}`) : null,
  ]);
  return h('div', { class: 'lucid-info' },
    h('p', { class: 'lucid-meta' }, ...who),
    h('p', { class: 'lucid-stats' }, ...stats),
  );
}

function applyStyle(scroller: HTMLElement, body: HTMLElement, t: Typography): void {
  scroller.setAttribute('style', typographyVars(t));
  scroller.dataset.theme = t.theme;
  if (t.anchors) addWordAnchors(body);
  scroller.classList.toggle('lucid-anchors-on', t.anchors);
  // Let layout settle so focus measures the restyled text.
  requestAnimationFrame(() => focus?.setEnabled(t.focus));
}

function onPageHide(): void {
  resume?.saveNow();
}

function showResumeToast(scroller: HTMLElement, pct: number, r: ResumeTracker, unmark: () => void): void {
  const toast = h('div', { class: 'lucid-toast', role: 'status' },
    h('span', {}, `Back where you paused (${pct}%).`),
    h('button', {
      type: 'button',
      onclick: () => { scroller.scrollTo({ top: 0 }); void r.forget(); unmark(); toast.remove(); },
    }, 'Start from the top'),
    h('button', { type: 'button', 'aria-label': 'Dismiss', onclick: () => toast.remove() }, '×'),
  );
  scroller.append(toast);
  window.setTimeout(() => toast.remove(), 8000);
}

function openLightbox(scroller: HTMLElement, img: HTMLImageElement): void {
  closeLightbox();
  const src = img.currentSrc || img.src;
  const caption = img.closest('figure')?.querySelector('figcaption')?.textContent?.trim() || img.alt;
  const box = h('div', { class: 'lucid-lightbox', role: 'dialog', 'aria-label': 'Image', onclick: (e: Event) => { if ((e.target as Element).tagName !== 'A') closeLightbox(); } },
    h('img', { src, alt: img.alt }),
    h('p', {}, ...(caption ? [caption, ' · '] : []), h('a', { href: src, target: '_blank', rel: 'noopener noreferrer' }, 'Open original')),
  );
  scroller.append(box);
}

function closeLightbox(): boolean {
  const box = host?.shadowRoot?.querySelector('.lucid-lightbox');
  box?.remove();
  return !!box;
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.stopPropagation();
    if (closeLightbox()) return;
    // Esc closes the innermost thing first.
    if (tools?.hasCard()) tools.closeCard();
    else if (tools?.dismissBar()) return;
    else if (tools?.isSpeaking()) tools.stopReading();
    else if (isTypographyOpen()) toggleTypography(false);
    else closeOverlay();
    return;
  }
  // j / k step through paragraphs while paragraph focus is on.
  const typing = (e.composedPath()[0] as HTMLElement)?.matches?.('input, textarea, select, [contenteditable]');
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (tools?.hasSelection() && tools.handleKey(e.key)) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (e.key === 'm' && side) {
    e.preventDefault();
    e.stopPropagation();
    side.toggle();
    return;
  }
  if (!focus?.isEnabled()) return;
  if (e.key === 'j' || e.key === 'k') {
    e.preventDefault();
    e.stopPropagation();
    focus.step(e.key === 'j' ? 1 : -1);
  }
}

function hardenLinks(root: HTMLElement): void {
  for (const a of root.querySelectorAll('a[href]')) {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  }
  for (const el of root.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      if (attr.name.startsWith('on')) el.removeAttribute(attr.name);
    }
  }
}

// Readability sometimes keeps the article's own <h1>; we already show the title.
function dropDuplicateTitle(root: HTMLElement, title: string): void {
  const first = root.querySelector('h1, h2');
  if (first && (first.textContent ?? '').trim() === title.trim()) first.remove();
}
