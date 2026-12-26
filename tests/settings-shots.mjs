// Screenshots of the Settings page in every layout and provider state.
// Usage: node tests/settings-shots.mjs <outDir> [distDir]
import { chromium } from 'playwright';
import { mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const out = process.argv[2] ?? 'test-results/settings';
const src = process.argv[3] ?? 'dist';
mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync(src, dist, { recursive: true });
const errors = [];
for (const scheme of ['light', 'dark']) {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), {
    channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, colorScheme: scheme,
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  });
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const ext = `chrome-extension://${new URL(sw.url()).host}`;
  if (process.env.SEED) await sw.evaluate(async () => {
    const { settings = {} } = await chrome.storage.local.get('settings');
    const t = { font: 'verdana', fontSize: 22, lineHeight: 1.7, letterSpacing: 0 };
    await chrome.storage.local.set({ settings: { ...settings, defaultTypography: t, siteRules: { 'example.com': { typography: t, autoOpen: true }, 'nytimes.com': { autoOpen: true } }, pageTypography: { 'https://news.example/2026/12/calm-reading': t } } });
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const wait = (ms = 400) => p.waitForTimeout(ms);
  await p.goto(`${ext}/options.html`); await wait(1500);
  await p.screenshot({ path: path.join(out, `${scheme}-01-page-top.png`) });
  await p.screenshot({ path: path.join(out, `${scheme}-02-page-full.png`), fullPage: true });
  if (scheme === 'light') {
    for (const prov of await p.$$eval('#provider option', (o) => o.map((x) => x.value))) {
      await p.evaluate((v) => { const s = document.querySelector('#provider'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, prov); await wait(250);
      await p.locator('#pane-ai').screenshot({ path: path.join(out, `light-03-ai-${prov}.png`) });
    }
    // Keyboard: tab into the nav.
    await p.goto(`${ext}/options.html`); await wait(1500);
    await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Enter'); await wait(500);
    await p.screenshot({ path: path.join(out, 'light-04-keyboard-nav.png') });
    await p.setViewportSize({ width: 700, height: 900 });
    await p.goto(`${ext}/options.html`); await wait(500);
    await p.screenshot({ path: path.join(out, 'light-05-narrow.png'), fullPage: true });
  }
  await p.setViewportSize({ width: 420, height: 720 });
  await sw.evaluate(() => chrome.storage.session.set({ settingsTokens: ['shot'] }));
  await p.goto(`${ext}/options.html?embed=1#shot`); await wait(1500);
  await p.screenshot({ path: path.join(out, `${scheme}-06-window.png`) });
  await p.screenshot({ path: path.join(out, `${scheme}-07-window-full.png`), fullPage: true });
  await p.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
  await wait(300);
  await p.screenshot({ path: path.join(out, `${scheme}-08-window-all-open.png`), fullPage: true });
  await ctx.close();
}
console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
