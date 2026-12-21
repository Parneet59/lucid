import { clearSecrets, forgetOnClose, setForgetOnClose } from '../shared/secrets';
import { DEFAULT_SETTINGS, updateSettings } from '../shared/settings';
import { setDockEverywhere, ALL_SITES } from '../shared/autoopen';
import { setStatus } from './status';
import { confirmDelete } from './confirm';

// Privacy & data → Clear data. Each button asks first, in a dialog that says what goes.
const WHAT: Record<string, { ask: [title: string, text: string, action: string]; label: string; run: () => Promise<void> }> = {
  highlights: { ask: ['Clear highlights and notes?', "This deletes every highlight and note you've saved, on every page. You can't undo this.", 'Clear highlights'],
    label: 'Highlights and notes cleared.', run: () => chrome.storage.local.remove(['highlights']) },
  positions: { ask: ['Clear reading places?', "Lucid will forget where you left off in every article. You can't undo this.", 'Clear places'],
    label: 'Reading places cleared.', run: () => chrome.storage.local.remove(['positions']) },
  prefs: {
    ask: ['Clear saved text settings?', "This deletes the text size, font and spacing you saved for pages and sites. You can't undo this.", 'Clear text settings'],
    label: 'Saved text settings for pages and sites cleared.',
    run: async () => { await updateSettings((s) => {
      s.pageTypography = {};
      for (const [h, r] of Object.entries(s.siteRules)) { delete r.typography; delete r.presetId; if (!r.autoOpen) delete s.siteRules[h]; }
    }); },
  },
  keys: {
    ask: ['Clear API keys?', "This removes your AI and voice keys from Lucid. To use those services again, you'll need to enter the keys again.", 'Clear keys'],
    label: 'API keys removed. AI tools will use the built-in AI if your browser has one.',
    run: async () => {
      const { explain } = await chrome.storage.local.get('explain');
      const keep = explain && (explain as { provider?: string }).provider === 'chrome' ? { explain } : {};
      await clearSecrets();
      await chrome.storage.local.remove(['explain', 'ttsKeys']);
      if (keep.explain) await chrome.storage.local.set(keep);
    },
  },
  all: {
    ask: ['Clear everything?', "This deletes your highlights, notes, reading places, color themes, API keys and all settings. Lucid goes back to how it was when installed. You can't undo this.", 'Clear everything'],
    label: 'Everything cleared. Lucid is back to how it was when installed.',
    run: async () => {
      await clearSecrets();
      await chrome.storage.local.clear();
      await chrome.storage.session.clear().catch(() => {});
      await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
      await setDockEverywhere(false).catch(() => {});
      await chrome.permissions.remove({ origins: [ALL_SITES] }).catch(() => {});
    },
  },
};

// Forget keys when Chrome closes (AI provider card, beside the key field): keys then live only in memory for this session.
export function initForgetKeys(): void {
  const forget = document.getElementById('p-forget') as HTMLInputElement | null;
  const st = document.getElementById('status') as HTMLDivElement | null;
  if (!forget) return;
  void forgetOnClose().then((on) => { forget.checked = on; });
  forget.addEventListener('change', async () => {
    await setForgetOnClose(forget.checked);
    if (st) setStatus(st, forget.checked ? 'Keys will be forgotten when Chrome closes.' : 'Keys will be remembered on this device.', 'ok');
  });
}

export function initPrivacy(): void {
  const st = document.getElementById('p-status') as HTMLDivElement;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-clear]')) {
    b.addEventListener('click', async () => {
      const w = WHAT[b.dataset.clear!];
      if (document.querySelector('dialog[open]') || !(await confirmDelete(...w.ask))) return;
      await w.run();
      setStatus(st, w.label, 'ok');
      // In Lucid's settings window the dock reloads it (with a fresh one-time token).
      if (b.dataset.clear === 'all' || b.dataset.clear === 'keys') window.setTimeout(() => {
        if (window.top !== window) parent.postMessage('lucid:reload-settings', '*'); else location.reload();
      }, 900);
    });
  }
}
