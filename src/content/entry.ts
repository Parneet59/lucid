// Entry injected on demand (popup, shortcuts) and, when "Show the dock on every
// site" is on, on every page. Sites with auto-open also open reading view here,
// since only one Lucid script wires up per page.
import { looksReadable } from './extract';
import { install, open } from './index';
import { loadSettings } from '../shared/settings';

if (install()) {
  void loadSettings().then((s) => {
    if (s.siteRules[location.hostname]?.autoOpen && looksReadable() && document.readyState !== 'loading') {
      open().catch((err) => console.warn('[Lucid] auto-open failed', err));
    }
  });
}
