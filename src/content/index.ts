import type { LucidRequest, LucidResponse } from '../shared/messages';
import { extractArticle, looksReadable } from './extract';
import { applyPreset, closeOverlay, currentPresetId, isOpen, openOverlay, readingMinutes } from './overlay';
import { isRulerOn, setRuler } from './ruler';
import { hideDock, isDockShown, showDock } from './dock';
import { startPageResume } from './pause';
import { startPageTools } from './pagetools';
import { startMotion } from './motion';

declare global {
  interface Window { __lucidLoaded?: boolean }
}

// executeScript can run this more than once per page (and a registered copy may have
// loaded it already); only wire up once.
export function install(): boolean {
  if (window.__lucidLoaded) return false;
  window.__lucidLoaded = true;
  void showDock();
  startPageResume();
  void startPageTools();
  startMotion();
  chrome.runtime.onMessage.addListener((req: LucidRequest, _sender, sendResponse) => {
    handle(req).then(sendResponse);
    return true; // async response
  });
  return true;
}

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
  dock: isDockShown(), article: pageArticle(),
});

async function handle(req: LucidRequest): Promise<LucidResponse> {
  // Using Lucid here (a shortcut, a choice in the popup) brings the dock back
  // and has it say hello. Just opening the popup (status) doesn't: you choose there.
  if (req.type !== 'lucid:dock' && req.type !== 'lucid:status') void showDock(true);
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
      case 'lucid:dock':
        if (req.on) await showDock(true); else hideDock();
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
  if (!article) return { ok: false, error: "Couldn't find an article on this page." };
  await openOverlay(article, presetId);
  return status();
}
