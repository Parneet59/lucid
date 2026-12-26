import { clearSecrets, forgetOnClose, setForgetOnClose, type KeyGroup } from '../shared/secrets';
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

// Forget the AI key, or the voice keys, when Chrome closes (each by its key fields): they then live only in memory for this session.
export function initForgetKeys(): void {
  const wire = (id: string, statusId: string, group: KeyGroup, what: string) => {
    const box = document.getElementById(id) as HTMLInputElement;
    void forgetOnClose(group).then((on) => { box.checked = on; });
    box.addEventListener('change', async () => {
      await setForgetOnClose(group, box.checked);
      setStatus(document.getElementById(statusId) as HTMLDivElement, `${what} will be ${box.checked ? 'forgotten when Chrome closes' : 'remembered on this device'}.`, 'ok');
    });
  };
  wire('p-forget', 'status', 'ai', 'Your AI key');
  wire('v-forget', 'tts-status', 'voice', 'Your voice keys');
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
