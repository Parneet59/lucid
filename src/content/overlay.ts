import { BIG_CURSOR_CSS, setBigCursor } from './bigcursor';
import { closeVoiceMenu, isVoiceMenuOpen } from './voicemenu';
import type { Article } from './extract';
import { MOTION_CSS, scrollBehavior, watchMotion, leave } from './motion';
import { READER_CSS } from './styles';
import { buildControls, typographyVars, type ControlsState } from './controls';
import { buildReadingSettings } from './readsettings';
import { loadContent, onContentChanged, type ReadingContent } from '../shared/reading';
import { addWordAnchors } from './aids';
import { ensureFonts } from './fonts';
import { ArticleMap, articleKey, flash, ResumeTracker } from './nav';
import { removeWhenScrolledPast, RESUME_BAR_CSS, resumeBar } from './resumebar';
import { hidePausePrompt, readerClosed } from './pause';
import { closePagePanel } from './pagepanel';
import { h, hasTypedText, iconNode } from './dom';
import { raiseRuler, rulerReaderClosed } from './ruler';
import { swapTheme, type Spot } from './themeswap';
import { dismissUndo } from './undo';
import { letterKeysOn } from './letterkeys';
import { SelectionTools } from './selection';
import type { Highlights } from './highlights';
import { reloadPageHighlights } from './pagehl';
import { pageTools } from './pagetools';
import { SidePanel } from './sidepanel';
import { HL_LIST_CSS } from './hllist';
import { PRINT_CSS, printArticle, readyToPrint } from './print';
import { beforeShow, onBeforeShow, onPopupOpened, onUiChange, popupOpened, uiChanged } from './events';
import { REMOVE_CSS, SectionRemover } from './remove';
import { KeyPoints } from './keypoints';
import { aiHintSeen, aiOn, markAiHintSeen, onAiChange, onAiHintSeen } from './aiswitch';
import { ICONS } from './icons';
import { readerKeyOf } from '../shared/readerkeys';
import { runReaderKey, besideRect, closeHeaderPopup, closeSettingsWindow, dockAnchor, focusHeaderTool, headerLine, openFullSettings, isFlat, isRailShown, isSettingsOpen, raiseDock, railFollow, readerGone, showRail } from './dock';
import { loadSettings, onSettingsChanged, presetById, typographyFor, type Typography } from '../shared/settings';
import { isDarkBg, loadAppearance, onAppearanceChanged, resolveTheme, saveAppearance, themeVars, type Appearance } from '../shared/colors';

const HOST_ID = 'lucid-reader-host';

let host: HTMLElement | null = null;
let state: ControlsState | null = null;
let refreshControls: (() => void) | null = null;
let persistTypography: ((now?: boolean) => void) | null = null;
let panelBack: (() => boolean) | null = null;
let savedOverflow = '';
let savedScrollY = 0;
// The page behind Reader View is switched off (inert), so Tab and screen readers stay
// in Reader View. On close it comes back, with the keyboard where it was.
let bodyWasInert = false;
let focusBefore: Element | null = null;
let listening = false;
let map: ArticleMap | null = null;
let resume: ResumeTracker | null = null;
let tools: SelectionTools<Highlights> | null = null;
let side: SidePanel | null = null;
let panelEl: HTMLElement | null = null;
let readingEl: HTMLElement | null = null;
let readingRefresh: (() => void) | null = null;
let readingBack: (() => boolean) | null = null;
let offContent: (() => void) | null = null;
let columnWatch: ResizeObserver | null = null;
let keyPoints: KeyPoints | null = null;
let remover: SectionRemover | null = null;
let offUi: (() => void) | null = null;
// Colors are separate from text settings: one choice for every article.
let appearance: Appearance = { theme: 'default', custom: [] };
let offLook: (() => void) | null = null;
let offScheme: (() => void) | null = null;
let saveLookTimer = 0;

export function isOpen(): boolean {
  return host !== null && host.isConnected;
}

// Full screen, from the header's button. The whole page goes full screen (Reader View covers it),
// so Lucid's header, menus and guide come along. Esc leaves it, as everywhere in the browser.
let wentFull = false; // by our button: closing Reader View leaves it again
export function isFullScreen(): boolean { return !!document.fullscreenElement; }
export async function toggleFullScreen(): Promise<void> {
  try {
    if (document.fullscreenElement) { await document.exitFullscreen(); return; }
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    if (isOpen()) wentFull = true; else await document.exitFullscreen();
  } catch { /* the browser or the site refused */ }
}
function onFullScreen(): void {
  if (!document.fullscreenElement) wentFull = false;
  uiChanged();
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
  appearance = await loadAppearance(start.typography.theme);

  savedScrollY = window.scrollY;
  savedOverflow = document.documentElement.style.overflow;

  host = document.createElement('div');
  host.id = HOST_ID;
  // Everything lives in a shadow root so page CSS can't leak in and ours can't leak out.
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  root.appendChild(Object.assign(document.createElement('style'), { textContent: READER_CSS + RESUME_BAR_CSS + HL_LIST_CSS + MOTION_CSS + BIG_CURSOR_CSS + REMOVE_CSS + PRINT_CSS }));
  watchMotion(host);

  const scroller = document.createElement('div');
  scroller.className = 'lucid-scroller';
  scroller.tabIndex = -1;
  headerLine(false);
  scroller.addEventListener('scroll', () => headerLine(scroller.scrollTop > 0), { passive: true });

  ensureFonts();
  const articleEl = renderArticle(article);
  const body = articleEl.querySelector('.lucid-body') as HTMLElement;

  map = new ArticleMap(scroller, body, article.title);
  map.setMinutes(Number(articleEl.querySelector<HTMLElement>('.lucid-time')?.dataset.minutes) || 0);
  // The dock replaces the old top bar; only the Aa panel from controls is used.
  const { panel, flyout, refresh, setOnHide, back, persist } = buildControls(state, (t) => { applyStyle(scroller, body, t); uiChanged(); }, {
    get: () => appearance,
    set: (a, from, smooth) => {
      appearance = a;
      if (smooth) recolor(from); else applyColors();
      // Saved a moment later, so dragging a color picker doesn't write on every step.
      window.clearTimeout(saveLookTimer);
      saveLookTimer = window.setTimeout(() => void saveAppearance(appearance), 250);
    },
  });
  // Closed with its ×: the keyboard goes back to the button that opened it.
  setOnHide(() => { uiChanged(); focusHeaderTool('aa'); });
  refreshControls = refresh;
  panelBack = back;
  persistTypography = persist;
  panelEl = panel;

  // A main landmark for screen readers, holding the article.
  // Reading settings (the header's gear): content, listening, motion.
  const applyContent = (c: ReadingContent) => {
    scroller.classList.toggle('lucid-hide-images', !c.images);
    scroller.classList.toggle('lucid-hide-videos', !c.videos);
    scroller.classList.toggle('lucid-hide-links', !c.links);
  };
  void loadContent().then(applyContent);
  scroller.classList.toggle('lucid-plain-links', !settings.underlineLinks);
  setBigCursor(settings.bigCursor);
  offContent = onContentChanged(applyContent);
  const rs = buildReadingSettings({
    outlineOn: () => !!side?.isOpen() && side.currentTab === 'contents',
    setOutline: (on) => (on ? side?.show('contents') : side?.toggle(false)),
    applyContent,
    openAllSettings: () => openFullSettings(),
    removed: () => remover?.count() ?? 0,
    removeSections: () => startRemoving(),
    lang: () => article.lang || document.documentElement.lang || navigator.language,
  });
  rs.setOnHide(() => { uiChanged(); focusHeaderTool('settings'); });
  readingEl = rs.panel;
  panel.tabIndex = rs.panel.tabIndex = -1; // focused when they open
  window.addEventListener('pointerdown', onOutsidePanels, true);
  readingRefresh = rs.refresh;
  readingBack = rs.back;

  scroller.append(map.progress, panel, flyout, rs.panel, rs.flyout, h('main', { class: 'lucid-main' }, articleEl));
  root.appendChild(scroller);
  applyStyle(scroller, body, state.typography);
  // Another tab (or Settings) changed the colors.
  offLook = onAppearanceChanged((a) => {
    if (JSON.stringify(a) === JSON.stringify(appearance)) return;
    appearance = a;
    recolor();
    refreshControls?.();
  });
  // Auto follows the system's light or dark setting, live.
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  const onScheme = () => { if (appearance.theme === 'default') recolor(); };
  scheme.addEventListener('change', onScheme);
  offScheme = () => scheme.removeEventListener('change', onScheme);

  tools = SelectionTools.forReader(root, scroller, body, article.title);
  remover = new SectionRemover(scroller, body, () => map?.update(), () => focusHeaderTool('settings'));
  onBeforeShow((el) => remover?.reveal(el));
  // Click an image or diagram to see it full size, or press Enter or Space on it.
  makeImagesReachable(body);
  body.addEventListener('click', (e) => {
    const t = e.target as Element;
    // Enter on a link around an image lands on the link, not the image.
    const img = t.closest?.('img') ?? (e.detail === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey ? imageLink(t.closest?.('a')) : null);
    if (!img || !(img instanceof HTMLImageElement)) return;
    e.preventDefault();
    openLightbox(scroller, img);
  });
  body.addEventListener('keydown', (e) => {
    const img = e.target as Element;
    if ((e.key !== 'Enter' && e.key !== ' ') || e.ctrlKey || e.metaKey || e.altKey || !(img instanceof HTMLImageElement)) return;
    e.preventDefault(); // Space would scroll
    if (!e.repeat) openLightbox(scroller, img);
  });
  // Summary, under the headline. (Listen lives on the dock, next to the player.)
  keyPoints = new KeyPoints(scroller, body, article.title);
  const kp = keyPoints;
  const kpBtn = h('button', { type: 'button', class: 'lucid-act', 'data-act': 'keypoints', onclick: () => { kp.toggle(); syncActs(); } });
  kpBtn.innerHTML = `${ICONS.spark}<span>Summary</span>`;
  const acts = h('div', { class: 'lucid-acts' }, kpBtn);
  // One-time hint: AI tools are there when you select text.
  const hint = h('div', { class: 'lucid-aihint', role: 'note', hidden: true },
    iconNode(ICONS.spark), h('span', {}, 'Select any text to explain, simplify or translate'),
    h('button', { type: 'button', class: 'lucid-x', 'aria-label': 'Dismiss', title: 'Dismiss', onclick: () => markAiHintSeen() }, iconNode(ICONS.close)));
  let hintWanted = false;
  const syncActs = () => {
    kpBtn.classList.toggle('on', kp.isOpen());
    // AI tools off: no Summary chip or panel, no hint.
    acts.hidden = !aiOn();
    if (!aiOn() && kp.isOpen()) kp.toggle(false);
    hint.hidden = !(hintWanted && aiOn());
  };
  void aiHintSeen().then((seen) => { hintWanted = !seen; syncActs(); });
  const offHint = onAiHintSeen(() => { hintWanted = false; syncActs(); });
  const offAi = onAiChange(syncActs);
  syncActs();
  const offActs = onUiChange(syncActs);
  offUi = () => { offActs(); offHint(); offAi(); };
  body.before(acts, hint, kp.el);
  side = new SidePanel(scroller, map, tools.highlights, article.title, () => { readingRefresh?.(); uiChanged(); railFollow(); });
  scroller.append(side.el, side.handle);
  void side.restore();

  focusBefore = document.activeElement;
  closeSettingsWindow();
  bodyWasInert = document.body.inert;
  document.body.inert = true;
  dismissUndo();
  document.documentElement.appendChild(host);
  readyToPrint(true);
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
  window.addEventListener('resize', onWinResize);
  document.addEventListener('fullscreenchange', onFullScreen);

  void tools.highlights.restore();
  resume = new ResumeTracker(scroller, body);
  const r = resume;
  hidePausePrompt();
  closePagePanel();
  // If there's a saved spot in this article, offer it above the headline.
  // Nothing moves until the reader chooses.
  void r.find().then((at) => {
    if (!at || !isOpen() || resume !== r) return;
    const title = scroller.querySelector('.lucid-title');
    if (!title) return;
    let stop = () => {};
    const bar = resumeBar(at.text,
      () => { stop(); bar.remove(); r.jump(at); flash(at.el); },
      () => { stop(); bar.remove(); void r.forget(); },
    );
    title.before(bar);
    stop = removeWhenScrolledPast(bar, scroller, () => scroller.getBoundingClientRect().top,
      (dy) => { scroller.scrollTop += dy; }, () => {});
  });

  // Keep presets in sync if they change elsewhere (popup, another tab).
  if (!listening) {
    listening = true;
    onSettingsChanged((s) => {
      if (!state || !isOpen()) return;
      state.settings = s;
      host?.shadowRoot?.querySelector('.lucid-scroller')?.classList.toggle('lucid-plain-links', !s.underlineLinks);
      setBigCursor(s.bigCursor);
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

export function listenRestart(): void {
  tools?.restart();
}

// Remove distractions (remove.ts): click sections of the article to take them out.
function startRemoving(): void {
  tools?.closeCard();
  tools?.dismissBar();
  remover?.start();
}

export function toggleRemoving(): void {
  if (remover?.isOn()) { remover.stop(); return; }
  toggleReadingSettings(false);
  toggleTypography(false);
  closeHeaderPopup();
  startRemoving();
}

export function printReader(): void {
  void printArticle(host?.shadowRoot?.querySelector<HTMLElement>('.lucid-body'));
}

export function listenStop(): void {
  tools?.stopReading();
}

export function listenSkip(d: number): void {
  tools?.skipParagraph(d);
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

// Another popup opened: the full text panel closes (and Reading settings).
onPopupOpened((who) => {
  if (who !== 'text' && panelEl && !panelEl.hidden) toggleTypography(false);
  if (who !== 'reading' && readingEl && !readingEl.hidden) toggleReadingSettings(false);
});

// A click anywhere outside Appearance or Reading settings (and their side lists) closes
// them, like Esc and their ×. Clicks on the header's own buttons are left to those buttons,
// and a theme name being typed keeps Appearance open.
function onOutsidePanels(e: Event): void {
  const path = e.composedPath();
  if (path.some((n) => n instanceof HTMLElement && (n.id === 'lucid-dock-host' || n.id === 'lucid-undo-host' || n.classList.contains('lucid-ap-fly')))) return;
  if (panelEl && !panelEl.hidden && !path.includes(panelEl)) {
    const fly = host?.shadowRoot?.querySelector('.lucid-ap-fly:not(.lucid-rs-fly)');
    if (!hasTypedText(fly) && !hasTypedText(panelEl)) toggleTypography(false);
  }
  if (readingEl && !readingEl.hidden && !path.includes(readingEl)) toggleReadingSettings(false);
}

export function isReadingSettingsOpen(): boolean { return !!readingEl && !readingEl.hidden; }

export function toggleReadingSettings(force?: boolean): void {
  if (!readingEl) return;
  readingEl.hidden = force === undefined ? !readingEl.hidden : !force;
  if (!readingEl.hidden) { popupOpened('reading'); readingRefresh?.(); placeTypography(readingEl, 'settings'); }
  else readingBack?.();
  readingRefresh?.();
  uiChanged();
  if (!readingEl.hidden) readingEl.focus({ preventScroll: true });
}

export function toggleTypography(force?: boolean): void {
  if (!panelEl) return;
  panelEl.hidden = force === undefined ? !panelEl.hidden : !force;
  // One popup at a time: the dock's menus and panels close.
  if (!panelEl.hidden) { popupOpened('text'); placeTypography(panelEl); }
  else panelBack?.(); // next time it opens on the main view
  refreshControls?.();
  uiChanged();
  if (!panelEl.hidden) panelEl.focus({ preventScroll: true });
}

// The full text panel sits beside the dock's Text button, on the side away
// from the screen edge, so it reads as part of the dock.
function placeTypography(el: HTMLElement, key = 'aa'): void {
  const r = dockAnchor(key);
  if (!r) { el.style.left = ''; el.style.top = ''; el.style.maxHeight = ''; el.classList.remove('lucid-panel-docked'); return; }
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

// The reader's colors for the header bar, so it matches the theme.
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

// Highlights and notes for this article, whatever "Show outline" is set to:
// the header's Highlights button opens the panel on that tab without changing
// the Show outline preference.
export function highlightCount(): number { return tools?.highlights.count() ?? 0; }
export function isHighlightsOpen(): boolean { return !!side?.isOpen() && side.currentTab === 'highlights'; }
export function toggleHighlights(): void {
  if (!side) return;
  if (isHighlightsOpen()) side.toggle(false, false);
  else side.show('highlights', false);
}

// The popup's Outline (or Highlights) in reading view: opens the side panel on that tab,
// without changing the Show outline preference.
export function openReaderPanel(tab: 'contents' | 'highlights'): void {
  side?.show(tab, false);
}

// Which tab the side panel shows, if it's open (for the popup).
export function readerPanelTab(): 'contents' | 'highlights' | null {
  return side?.isOpen() ? side.currentTab as 'contents' | 'highlights' : null;
}

// Shown or hidden without a slide (as Reader View opens).

export function closeReaderSide(): void {
  side?.toggle(false, false);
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
  persistTypography?.();
  uiChanged();
  return true;
}

export function currentPresetId(): string | undefined {
  return isOpen() ? state?.presetId : undefined;
}

export function closeOverlay(): void {
  if (!host) return;
  setBigCursor(false);
  persistTypography?.(true);
  resume?.saveNow();
  resume = null;
  map = null;
  side = null;
  panelEl = null;
  tools?.destroy();
  tools = null;
  remover?.stop();
  remover = null;
  onBeforeShow(null);
  keyPoints?.destroy();
  keyPoints = null;
  offUi?.();
  offUi = null;
  offLook?.();
  offLook = null;
  offScheme?.();
  offScheme = null;
  window.clearTimeout(saveLookTimer);
  void saveAppearance(appearance);
  window.removeEventListener('pagehide', onPageHide);
  window.removeEventListener('resize', onWinResize);
  document.removeEventListener('fullscreenchange', onFullScreen);
  if (wentFull && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  wentFull = false;
  host.remove();
  host = null;
  readyToPrint(false);
  document.body.inert = bodyWasInert;
  dismissUndo();
  state = null;
  refreshControls = null;
  offContent?.();
  offContent = null;
  readingEl = null;
  window.removeEventListener('pointerdown', onOutsidePanels, true);
  readingRefresh = null;
  readingBack = null;
  persistTypography = null;
  document.documentElement.style.overflow = savedOverflow;
  window.removeEventListener('keydown', onKeyDown, true);
  readerClosed();
  rulerReaderClosed();
  readerGone();
  void reloadPageHighlights(); // reading view may have changed them
  columnWatch?.disconnect();
  columnWatch = null;
  window.scrollTo(0, savedScrollY);
  uiChanged();
  const back = focusBefore;
  focusBefore = null;
  if (back?.id === 'lucid-dock-host') focusHeaderTool('read'); // opened from the floating toolbar
  else if (back instanceof HTMLElement && back !== document.body && back.isConnected) back.focus({ preventScroll: true });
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
  // One muted line under the headline: who, where, when, then the reading time.
  const time = h('span', { class: 'lucid-stats' }, h('span', { class: 'lucid-time', 'data-minutes': String(mins) }, `${mins} min read`));
  return h('div', { class: 'lucid-info' },
    h('p', { class: 'lucid-meta' }, ...join([...who.filter((x) => !x.classList.contains('lucid-sep')), time])),
  );
}

function applyStyle(scroller: HTMLElement, body: HTMLElement, t: Typography): void {
  scroller.setAttribute('style', typographyVars(t));
  setColors(scroller);
  if (t.anchors) addWordAnchors(body);
  scroller.classList.toggle('lucid-anchors-on', t.anchors);
}

// The color theme's variables on the reader (everything else reads them).
function setColors(scroller: HTMLElement): void {
  const theme = resolveTheme(appearance);
  for (const [k, v] of Object.entries(themeVars(theme))) scroller.style.setProperty(k, v);
  scroller.dataset.theme = theme.id;
  scroller.dataset.tone = isDarkBg(theme.bg) ? 'dark' : 'light';
}

// Another theme: its colors spread from where it was picked, or fade in. The same colors under
// another name (Auto and Light, say) need no show.
function recolor(from?: Spot | null): void {
  const scroller = host?.shadowRoot?.querySelector<HTMLElement>('.lucid-scroller');
  if (!scroller) return;
  const t = themeVars(resolveTheme(appearance));
  if (Object.entries(t).every(([k, v]) => scroller.style.getPropertyValue(k) === v)) applyColors();
  else swapTheme(applyColors, from);
}

function applyColors(): void {
  const scroller = host?.shadowRoot?.querySelector<HTMLElement>('.lucid-scroller');
  if (!scroller) return;
  // Swap every color at once: transitions off, apply, flush, back on after the next paint.
  scroller.classList.add('lucid-swap');
  setColors(scroller);
  void scroller.offsetHeight;
  requestAnimationFrame(() => requestAnimationFrame(() => scroller.classList.remove('lucid-swap')));
  uiChanged(); // the header takes the new colors
}

export function currentAppearance(): Appearance { return appearance; }

// The window changed size: the open Appearance panel stays beside its button, on screen.
function onWinResize(): void {
  if (panelEl && !panelEl.hidden) { placeTypography(panelEl); refreshControls?.(); }
  if (readingEl && !readingEl.hidden) { placeTypography(readingEl, 'settings'); readingRefresh?.(); }
}

function onPageHide(): void {
  persistTypography?.(true);
  resume?.saveNow();
}

// The image in a link that holds nothing else.
function imageLink(a: Element | null | undefined): HTMLImageElement | null {
  return a && !(a.textContent ?? '').trim() ? a.querySelector('img') : null;
}

// Tab stops on each image, like a button. Images in a link already have the link's stop, and
// tiny ones (icons, formulas drawn as pictures) gain nothing from a bigger view.
const TINY = 48;
function makeImagesReachable(body: HTMLElement): void {
  for (const img of body.querySelectorAll('img')) {
    if (img.closest('a, button')) continue;
    const sync = () => {
      const tiny = img.complete && img.naturalHeight > 0 && Math.min(img.naturalHeight, img.naturalWidth) < TINY;
      if (tiny) { for (const a of ['tabindex', 'role', 'aria-label', 'aria-haspopup']) img.removeAttribute(a); return; }
      img.tabIndex = 0;
      img.setAttribute('role', 'button');
      img.setAttribute('aria-haspopup', 'dialog');
      img.setAttribute('aria-label', img.alt ? `View image: ${img.alt}` : 'View image');
    };
    sync();
    img.addEventListener('load', sync);
  }
}

let lightboxFrom: HTMLElement | null = null; // where the keyboard goes back to

function openLightbox(scroller: HTMLElement, img: HTMLImageElement): void {
  closeLightbox();
  const link = img.closest('a');
  const src = img.currentSrc || img.src;
  const caption = img.closest('figure')?.querySelector('figcaption')?.textContent?.trim() || img.alt;
  const x = h('button', { type: 'button', class: 'lucid-lightbox-x', 'aria-label': 'Close image', title: 'Close (Esc)' }, iconNode(ICONS.close));
  const box = h('div', { class: 'lucid-lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Image', onclick: (e: Event) => { if ((e.target as Element).tagName !== 'A') closeLightbox(); } },
    h('img', { src, alt: img.alt }),
    h('p', {}, ...(caption ? [caption, ' · '] : []), h('a', { href: src, target: '_blank', rel: 'noopener noreferrer' }, 'Open original'),
      // The image was a link, and opening it here took the link's place.
      ...(link && link.target === '_blank' && link.href !== src ? [' · ', h('a', { href: link.href, target: '_blank', rel: 'noopener noreferrer' }, 'Open link')] : [])),
    x,
  );
  // Tab stays in the viewer: it covers everything else.
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const stops = [...box.querySelectorAll<HTMLElement>('a, button')];
    const at = stops.indexOf((box.getRootNode() as ShadowRoot).activeElement as HTMLElement);
    e.preventDefault();
    stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
  });
  scroller.append(box);
  lightboxFrom = link ?? img;
  x.focus({ preventScroll: true });
}

function closeLightbox(): boolean {
  const box = host?.shadowRoot?.querySelector<HTMLElement>('.lucid-lightbox:not([inert])');
  if (!box) return false;
  leave(box);
  lightboxFrom?.focus({ preventScroll: true });
  lightboxFrom = null;
  return true;
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    // Writing a note in the Highlights tab: Esc closes only its box (hllist.ts), not the panel.
    if ((e.composedPath()[0] as HTMLElement)?.closest?.('.lucid-hl-edit')) return;
    e.stopPropagation();
    if (isSettingsOpen()) { closeHeaderPopup(); return; } // it's over everything else
    if (closeLightbox()) return;
    if (isVoiceMenuOpen()) { closeVoiceMenu(true); return; } // the player's ⋯ menu first
    // Esc closes the innermost thing first (a deliberate close, like the card's ×).
    if (tools?.hasCard()) tools.closeCard();
    else if (tools?.dismissBar()) return;
    else if (remover?.isOn() && !isTypographyOpen() && !isReadingSettingsOpen()) remover.stop();
    else if (tools?.isSpeaking()) tools.stopReading();
    else if (isTypographyOpen()) { if (!panelBack?.()) { toggleTypography(false); focusHeaderTool('aa'); } }
    else if (isReadingSettingsOpen()) { if (!readingBack?.()) { toggleReadingSettings(false); focusHeaderTool('settings'); } }
    else if (closeHeaderPopup()) return;
    else if (side?.isOpen()) side.toggle(false, true); // like the panel's ×
    else closeOverlay();
    return;
  }
  if (isSettingsOpen()) return;
  const field = (e.composedPath()[0] as HTMLElement)?.matches?.('textarea, select, [contenteditable], input:not([type=range], [type=radio], [type=checkbox])');
  const tool = field || host?.shadowRoot?.querySelector('.lucid-lightbox:not([inert])') ? null : readerKeyOf(e);
  if (tool) { e.preventDefault(); e.stopPropagation(); void runReaderKey(tool); return; }
  if (!field && remover?.key(e)) { e.preventDefault(); e.stopPropagation(); return; }
  const typing = (e.composedPath()[0] as HTMLElement)?.matches?.('input, textarea, select, [contenteditable], [role=slider]');
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (tools?.hasSelection() && tools.handleKey(e.key)) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (e.key === 'm' && side && letterKeysOn()) {
    e.preventDefault();
    e.stopPropagation();
    side.toggle();
    return;
  }
}

function hardenLinks(root: HTMLElement): void {
  const page = location.href.split('#')[0];
  for (const a of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    // Footnotes and other links within the article scroll reading view to the spot,
    // instead of opening the page again in a new tab.
    const href = a.getAttribute('href') ?? '';
    const at = href.indexOf('#');
    if (at >= 0 && href.length > at + 1 && (at === 0 || href.slice(0, at) === page)) {
      const id = decodeURIComponent(href.slice(at + 1));
      a.addEventListener('click', (e) => {
        const target = root.querySelector(`[id="${CSS.escape(id)}"], [name="${CSS.escape(id)}"]`);
        const sc = root.closest<HTMLElement>('.lucid-scroller');
        if (!target || !sc) return;
        e.preventDefault();
        beforeShow(target);
        sc.scrollTo({ top: target.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 96, behavior: scrollBehavior() });
      });
      continue;
    }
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
