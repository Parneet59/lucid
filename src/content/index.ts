import type { LucidRequest, LucidResponse } from '../shared/messages';
import { extractArticle, looksReadable } from './extract';
import { applyPreset, closeOverlay, currentPresetId, isOpen, listenRestart, listenSkip, listenState, listenStop, openOverlay, openReaderPanel, readerPanelTab, readingMinutes, toggleListen, closeReaderSide } from './overlay';
import { isRulerOn, setRuler } from './ruler';
import { hideDock, isDockShown, openSettingsWindow, showDock } from './dock';
import { closePagePanel, openPagePanel, pagePanelTab } from './pagepanel';
import { loadSettings, onSettingsChanged, updateSettings } from '../shared/settings';
import { startPageResume } from './pause';
import { pageListenCtl, pageListenState, startPageTools, toggleListenOnPage } from './pagetools';
import { startMotion } from './motion';
import { watchPopup } from './tour';
import { NO_ARTICLE, showNotice } from './undo';

declare global {
  interface Window { __lucidLoaded?: boolean }
}

// executeScript can run this more than once per page (and a registered copy may have
// loaded it already); only wire up once.
export function install(): boolean {
  if (window.__lucidLoaded) return false;
  window.__lucidLoaded = true;
  // The toolbar (dock) shows only when the popup's Floating toolbar button is on, and follows that
  // switch on every page where Lucid runs.
  void loadSettings().then((s) => { toolbar = s.pageToolbar; if (toolbar) void showDock(); });
  onSettingsChanged((s) => {
    if (s.pageToolbar === toolbar) return;
    toolbar = s.pageToolbar;
    if (toolbar) void showDock(); else hideDock();
  });
  // The green dot on Lucid's icon for this tab.
  void chrome.runtime.sendMessage({ type: 'lucid:active' }).catch(() => {});
  startPageResume();
  void startPageTools();
  startMotion();
  watchPopup();
  chrome.runtime.onMessage.addListener((req: LucidRequest, _sender, sendResponse) => {
    handle(req).then(sendResponse);
    return true; // async response
  });
  return true;
}

let toolbar = false;

// Is this page an article, and how long is it? Worked out once per page, for the popup.
let articleInfo: { url: string; info: { minutes: number; title: string } | null } | null = null;
function pageArticle(): { minutes: number; title: string } | null {
  if (articleInfo?.url === location.href) return articleInfo.info;
  let info: { minutes: number; title: string } | null = null;
  try {
    if (looksReadable()) {
      const a = extractArticle();
      if (a) info = { minutes: readingMinutes(a.words, (a.contentHtml.match(/<img\b/g) ?? []).length), title: a.title };
    }
  } catch { info = null; }
  articleInfo = { url: location.href, info };
  return info;
}

const status = (): LucidResponse => ({
  ok: true, open: isOpen(), presetId: currentPresetId(), host: location.hostname, ruler: isRulerOn(),
  dock: isDockShown(), toolbar, listen: isOpen() ? listenState() : pageListenState(), panel: isOpen() ? readerPanelTab() : pagePanelTab(),
  lang: document.documentElement.lang || navigator.language, article: pageArticle(),
});

async function handle(req: LucidRequest): Promise<LucidResponse> {
  try {
    switch (req.type) {
      case 'lucid:status':
        return status();
      case 'lucid:close':
        closeOverlay();
        return status();
      case 'lucid:open':
        return open(req.presetId);
      case 'lucid:toggle':
        if (isOpen()) {
          closeOverlay();
          return status();
        }
        return open(req.presetId);
      case 'lucid:ruler':
        await setRuler(req.on ?? !isRulerOn());
        return status();
      case 'lucid:settings':
        await openSettingsWindow();
        return status();
      case 'lucid:dock':
        toolbar = req.on;
        if (req.on) await showDock(true); else hideDock();
        await updateSettings((s) => { s.pageToolbar = req.on; });
        return status();
      case 'lucid:listen':
        if (isOpen()) toggleListen(); else await toggleListenOnPage();
        return status();
      case 'lucid:listenCtl':
        if (isOpen()) {
          if (req.act === 'stop') listenStop();
          else if (req.act === 'restart') listenRestart();
          else listenSkip(req.act === 'next' ? 1 : -1);
        } else pageListenCtl(req.act);
        return status();
      case 'lucid:panelClose':
        if (isOpen()) closeReaderSide(); else closePagePanel();
        return status();
      case 'lucid:panel':
        if (isOpen()) openReaderPanel(req.tab); else await openPagePanel(req.tab);
        return status();
      case 'lucid:applyPreset':
        if (isOpen()) applyPreset(req.presetId);
        else return open(req.presetId);
        return status();
    }
  } catch (err) {
    console.error('[Lucid]', err);
    return { ok: false, error: String((err as Error)?.message ?? err) };
  }
}

export async function open(presetId?: string): Promise<LucidResponse> {
  if (isOpen()) return status();
  const article = extractArticle();
  if (!article) {
    // Some pages finish loading late, so the notice offers another look.
    showNotice(NO_ARTICLE, { label: 'Try again', run: () => void open(presetId) });
    return { ok: false, error: NO_ARTICLE };
  }
  await openOverlay(article, presetId);
  return status();
}
