// Entry injected on demand (popup, shortcuts) and, when "Show the dock on every
// site" is on, on every page. Sites with auto-open also open reading view here,
// since only one Lucid script wires up per page.
import { looksReadable } from './extract';
import { install, open } from './index';
import { loadSettings } from '../shared/settings';
import { autoOpenRule, isListPage } from '../shared/autoopen';
import { ensureFonts } from './fonts';

if (install()) {
  ensureFonts(); // Inter for Lucid's own UI (Clean Slate), declared once on the page
  void loadSettings().then((s) => {
    if (autoOpenRule(s.siteRules, location.hostname) && !isListPage(document, location) && looksReadable() && document.readyState !== 'loading') {
      open().catch((err) => console.warn('[Lucid] auto-open failed', err));
    }
  });
}
