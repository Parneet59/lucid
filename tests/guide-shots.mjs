// Screenshots and a keyboard walk of the Reading guide panel (reading view header
// and the dock on the original page), at a wide and a narrow window.
// Usage: node tests/guide-shots.mjs <outDir> [distDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const out = process.argv[2] ?? 'test-results/guide';
const src = process.argv[3] ?? 'dist';
mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync(src, dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>'];
manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const server = http.createServer((req, res) => {
  const file = req.url === '/' ? 'article.html' : req.url.slice(1);
  let data;
  try { data = readFileSync(path.join('tests/fixtures', file)); } catch { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': file.endsWith('.svg') ? 'image/svg+xml' : 'text/html' });
  res.end(data);
}).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), {
  channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings ?? {}), pageToolbar: true } }); }); // the toolbar is off by default
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url);
// UI_DARK=1: system dark mode (Lucid's panels follow it).
if (process.env.UI_DARK) await page.emulateMedia({ colorScheme: 'dark' });
const send = (msg) => sw.evaluate(async ([pageUrl, msg]) => {
  const tab = (await chrome.tabs.query({})).find((t) => t.url === pageUrl);
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  return chrome.tabs.sendMessage(tab.id, msg);
}, [url, msg]);
const wait = (ms = 200) => page.waitForTimeout(ms);
// What has focus inside Lucid's shadow roots (tag, role, label).
const focused = () => page.evaluate(() => {
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  if (!a) return null;
  const lbl = a.getAttribute('aria-label') || (a.getAttribute('aria-labelledby') && a.getRootNode().getElementById(a.getAttribute('aria-labelledby'))?.textContent) || a.closest('label')?.textContent || a.textContent;
  return `${a.tagName.toLowerCase()}${a.getAttribute('role') ? '[' + a.getAttribute('role') + ']' : ''}${a.type ? '(' + a.type + ')' : ''} "${(lbl || '').trim().slice(0, 30)}"`;
});
const state = () => page.evaluate(() => {
  const r = document.getElementById('lucid-dock-host').shadowRoot;
  const m = r.querySelector('.menu');
  const box = m.getBoundingClientRect();
  return { open: !m.hidden, x: Math.round(box.left), y: Math.round(box.top), w: Math.round(box.width), h: Math.round(box.height), vh: innerHeight, vw: innerWidth };
});
const ruler = () => sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings?.ruler ?? {});
const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const log = [];
const note = (s) => { log.push(s); console.log(s); };

// Reading view, wide (THEME=dark etc. to check Lucid's panel keeps its own colors)
if (process.env.THEME) await sw.evaluate(async (theme) => { const { appearance } = await chrome.storage.local.get('appearance'); await chrome.storage.local.set({ appearance: { ...(appearance ?? {}), theme } }); }, process.env.THEME);
await send({ type: 'lucid:open' });
await wait(400);
await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="ruler"]').click());
await wait(300);
note(`reader wide: panel ${JSON.stringify(await state())}; focus after open: ${await focused()}`);
await shot('reader-guide-wide');
// Keyboard walk: Tab through every control, noting what gets focus.
for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); await wait(60); note(`  Tab ${i + 1}: ${await focused()}`); }
await shot('reader-guide-keyboard');
await page.keyboard.press('Escape');
await wait(200);
note(`after Esc: open=${(await state()).open}, focus ${await focused()}, reader=${!!(await page.$('#lucid-reader-host'))}`);
// Keyboard: open with Enter on the focused header button, change things with keys.
await page.keyboard.press('Enter');
await wait(300);
note(`Enter on button: open=${(await state()).open}, focus ${await focused()}`);
const before = await ruler();
await page.keyboard.press('Tab'); await wait(60); // to Tinted line | Focus window
note(`  on: ${await focused()}`);
await page.keyboard.press('ArrowRight'); await wait(250);
note(`  ArrowRight -> mode ${(await ruler()).style} (was ${before.style}); focus ${await focused()}`);
await page.keyboard.press('Tab'); await wait(60);
note(`  on: ${await focused()}`);
await page.keyboard.press('ArrowRight'); await wait(250);
note(`  ArrowRight -> width ${(await ruler()).focusWidth} (was ${before.focusWidth}); focus ${await focused()}`);
await page.keyboard.press('End'); await wait(250);
note(`  End -> width ${(await ruler()).focusWidth}`);
await shot('reader-guide-focus-mode');
await page.keyboard.press('Shift+Tab'); await wait(60);
await page.keyboard.press('ArrowLeft'); await wait(250);
note(`  back to ${(await ruler()).style}; focus ${await focused()}`);
await page.keyboard.press('Escape'); await wait(200);

// Mouse: drag a slider, click a switch label and a swatch.
await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="ruler"]').click());
await wait(300);
const sliderBox = await page.evaluate(() => {
  const m = document.getElementById('lucid-dock-host').shadowRoot.querySelector('.menu');
  const row = [...m.querySelectorAll('.row')].find((r) => r.textContent.startsWith('Height'));
  const t = row.querySelector('[data-part="control"], input[type=range]').getBoundingClientRect();
  return { x: t.left, y: t.top + t.height / 2, w: t.width };
});
await page.mouse.move(sliderBox.x + sliderBox.w * 0.2, sliderBox.y);
await page.mouse.down();
await page.mouse.move(sliderBox.x + sliderBox.w * 0.6, sliderBox.y, { steps: 6 });
await page.mouse.up();
await wait(250);
note(`mouse drag Height -> ${(await ruler()).lineHeight}`);
await shot('reader-guide-after-drag');
await page.keyboard.press('Escape'); await wait(200);

// Short window: the panel must fit and scroll, not run off screen.
await page.setViewportSize({ width: 1280, height: 340 });
await wait(200);
await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="ruler"]').click());
await wait(300);
note(`short window: ${JSON.stringify(await state())}`);
await shot('reader-guide-short');
await page.keyboard.press('Escape'); await wait(200);

// Narrow
await page.setViewportSize({ width: Number(process.env.NARROW ?? 400), height: 760 });
await wait(300);
await page.evaluate(() => { const r = document.getElementById('lucid-dock-host').shadowRoot; (r.querySelector('[data-dock="ruler"]') ?? r.querySelector('[data-dock="more"]')).click(); });
await wait(300);
const viaMore = await page.evaluate(() => { const r = document.getElementById('lucid-dock-host').shadowRoot; return !r.querySelector('[data-dock="ruler"]'); });
if (viaMore) {
  await page.evaluate(() => { const r = document.getElementById('lucid-dock-host').shadowRoot; [...r.querySelectorAll('.menu button')].find((b) => /Reading guide/.test(b.textContent))?.click(); });
  await wait(300);
}
note(`narrow (${viaMore ? 'via More' : 'direct'}): ${JSON.stringify(await state())}`);
await shot('reader-guide-narrow');
await page.keyboard.press('Escape'); await wait(200);
// Scroll the article while the panel is open: it must stay attached to its button.
await page.setViewportSize({ width: 1280, height: 800 });
await wait(300);
await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="ruler"]').click());
await wait(300);
const s1 = await state();
await page.setViewportSize({ width: 1000, height: 800 });
await wait(400);
const s2 = await state();
const btn = await page.evaluate(() => { const b = document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="ruler"]').getBoundingClientRect(); return { x: Math.round(b.left), w: Math.round(b.width), bottom: Math.round(b.bottom) }; });
note(`resize while open: before ${JSON.stringify(s1)} after ${JSON.stringify(s2)} button ${JSON.stringify(btn)}`);
await page.keyboard.press('Escape'); await wait(200);

// Original page: the dock's guide options panel.
await page.setViewportSize({ width: 1280, height: 800 });
await send({ type: 'lucid:close' });
await wait(300);
await send({ type: 'lucid:dock', on: true });
await wait(400);
const hasDock = await page.evaluate(() => !!document.getElementById('lucid-dock-host')?.shadowRoot?.querySelector('[data-more="ruler"]'));
if (hasDock) {
  await page.evaluate(() => { const r = document.getElementById('lucid-dock-host').shadowRoot; const d = r.querySelector('.dot'); if (!r.querySelector('.dock.expanded')) d?.click(); });
  await wait(300);
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-more="ruler"]').click());
  await wait(300);
  note(`page dock options: ${JSON.stringify(await state())}; focus ${await focused()}`);
  note(`  rows: ${await page.evaluate(() => [...document.getElementById('lucid-dock-host').shadowRoot.querySelectorAll('.menu > *')].map((r) => `${(r.textContent || '').slice(0, 12)}=${Math.round(r.getBoundingClientRect().height * 10) / 10}`).join(', '))}`);
  await shot('page-dock-guide');
  await page.keyboard.press('Escape'); await wait(200);
  note(`page Esc: open=${(await state()).open}, focus ${await focused()}`);
} else note('page dock: not shown');
note(`console errors: ${errors.length ? errors.join(' | ') : 'none'}`);
writeFileSync(path.join(out, 'walk.txt'), log.join('\n') + '\n');
await ctx.close();
server.close();
