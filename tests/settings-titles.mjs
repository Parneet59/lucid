// Every section title in Settings (page and the window on the page) has the same size.
import { chromium } from 'playwright';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const dist = path.resolve('dist');
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1100, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
const ext = `chrome-extension://${sw.url().split('/')[2]}`;
let fails = 0;
for (const q of ['', '?embed=1']) {
  const p = await ctx.newPage(); await p.goto(`${ext}/options.html${q}`); await p.waitForTimeout(800);
  const s = await p.evaluate(() => [...document.querySelectorAll('h2')].map((h) => `${h.textContent}:${getComputedStyle(h).fontSize}/${getComputedStyle(h).fontWeight}`));
  const ok = new Set(s.map((x) => x.split(':')[1])).size === 1;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${q || 'page'}: ${s.join(' | ')}`);
}
await ctx.close();
process.exit(fails ? 1 : 0);
