import { DEFAULT_SETTINGS, updateSettings } from '../shared/settings';
import { setDockEverywhere, ALL_SITES } from '../shared/autoopen';
import { setStatus } from './status';

// Privacy & data → Clear data. Each button asks once more before it deletes.
const WHAT: Record<string, { label: string; run: () => Promise<void> }> = {
  highlights: { label: 'Highlights and notes cleared.', run: () => chrome.storage.local.remove(['highlights']) },
  positions: { label: 'Reading places cleared.', run: () => chrome.storage.local.remove(['positions']) },
  prefs: {
    label: 'Saved text settings for pages and sites cleared.',
    run: async () => { await updateSettings((s) => {
      s.pageTypography = {};
      for (const [h, r] of Object.entries(s.siteRules)) { delete r.typography; delete r.presetId; if (!r.autoOpen) delete s.siteRules[h]; }
    }); },
  },
  keys: {
    label: 'API keys removed. AI tools will use the built-in AI if your browser has one.',
    run: async () => {
      const { explain } = await chrome.storage.local.get('explain');
      const keep = explain && (explain as { provider?: string }).provider === 'chrome' ? { explain } : {};
      await chrome.storage.local.remove(['explain', 'ttsKeys']);
      if (keep.explain) await chrome.storage.local.set(keep);
    },
  },
  all: {
    label: 'Everything cleared. Lucid is back to how it was when installed.',
    run: async () => {
      await chrome.storage.local.clear();
      await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
      await setDockEverywhere(false).catch(() => {});
      await chrome.permissions.remove({ origins: [ALL_SITES] }).catch(() => {});
    },
  },
};

export function initPrivacy(): void {
  const st = document.getElementById('p-status') as HTMLDivElement;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-clear]')) {
    const original = b.textContent ?? 'Clear';
    let armed = 0;
    b.addEventListener('click', async () => {
      const w = WHAT[b.dataset.clear!];
      if (!armed) {
        b.textContent = 'Click again to confirm';
        armed = window.setTimeout(() => { armed = 0; b.textContent = original; }, 4000);
        return;
      }
      window.clearTimeout(armed);
      armed = 0;
      b.textContent = original;
      await w.run();
      setStatus(st, w.label, 'ok');
      if (b.dataset.clear === 'all' || b.dataset.clear === 'keys') window.setTimeout(() => location.reload(), 900);
    });
  }
}
