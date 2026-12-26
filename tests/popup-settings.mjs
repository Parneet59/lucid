// The popup's gear opens Settings as a window on the page (like the floating toolbar's gear):
// plain page, floating toolbar on, Reader View; and a new tab where Lucid can't run.
// Usage: node tests/popup-settings.mjs [outDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || '/tmp/popup-settings'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
const ext = `chrome-extension://${new URL(sw.url()).host}`;
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const page = await ctx.newPage(); await page.goto(url);
const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).filter((t) => t.url === u).pop().id, url);
const send = (msg) => sw.evaluate(async ([id, msg]) => chrome.tabs.sendMessage(id, msg), [tabId, msg]);
const gear = async (id = tabId) => {
  const p = await ctx.newPage(); await p.goto(`${ext}/popup.html?tab=${id}`); await p.waitForTimeout(600);
  await p.click('#options'); await p.waitForTimeout(900); await p.close();
};
const state = () => page.evaluate(() => {
  const r = document.getElementById('lucid-dock-host')?.shadowRoot; const box = r?.querySelector('.settings');
  const b = box && !box.hidden ? box.getBoundingClientRect() : null;
  return { open: !!b, dim: !!r && !r.querySelector('.scrim')?.hidden, frame: !!box?.querySelector('iframe[src*="options.html?embed=1"]'),
    dockVisible: !!r && getComputedStyle(r.querySelector('.dock')).display !== 'none', box: b && [Math.round(b.left), Math.round(b.top), Math.round(b.right)] };
});
const tabs = () => sw.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.url));
await page.bringToFront();
// 1. Plain page, no floating toolbar.
await gear();
let s = await state();
check(s.open && s.frame && s.dim && !s.dockVisible && Math.abs(s.box[0] - (1280 - s.box[2])) <= 1, `plain page: Settings opens in the middle over the dimmed page, no toolbar appears (${JSON.stringify(s)})`);
await page.screenshot({ path: path.join(out, '1-page.png') });
check(!(await tabs()).some((u) => u.includes('options.html')), 'no Settings tab was opened');
await page.keyboard.press('Escape'); await page.waitForTimeout(500);
check(!(await page.$('#lucid-dock-host')), 'Esc closes it and nothing is left on the page');
await gear(); await page.mouse.click(60, 400); await page.waitForTimeout(500);
check(!(await page.$('#lucid-dock-host')), 'an outside click closes it too');
// 2. Floating toolbar on.
await send({ type: 'lucid:dock', on: true }); await page.waitForTimeout(700);
await gear();
s = await state();
check(s.open && s.dockVisible, `floating toolbar: the same window opens over the toolbar (${JSON.stringify(s)})`);
await page.screenshot({ path: path.join(out, '2-toolbar.png') });
await page.keyboard.press('Escape'); await page.waitForTimeout(400);
s = await state();
check(!s.open && s.dockVisible, 'closing it keeps the floating toolbar');
await send({ type: 'lucid:dock', on: false }); await page.waitForTimeout(400);
// 3. Reader View.
await send({ type: 'lucid:open' }); await page.waitForTimeout(900);
await gear();
s = await state();
check(s.open && s.frame, `Reader View: the same window opens over the article (${JSON.stringify(s)})`);
await page.screenshot({ path: path.join(out, '3-reader.png') });
await page.keyboard.press('Escape'); await page.waitForTimeout(400);
const readerStill = await page.evaluate(() => !!document.getElementById('lucid-reader-host'));
check(!(await state()).open && readerStill, 'Esc closes Settings first, Reader View stays');
await send({ type: 'lucid:close' }); await page.waitForTimeout(400);
// 4. Solo window, then the user turns the floating toolbar on.
await gear(); await send({ type: 'lucid:dock', on: true }); await page.waitForTimeout(600);
s = await state();
check(s.dockVisible, `turning the toolbar on while Settings is open shows the toolbar (${JSON.stringify(s)})`);
await page.keyboard.press('Escape'); await page.waitForTimeout(400);
check((await state()).dockVisible, 'and it stays after Settings closes');
await send({ type: 'lucid:dock', on: false }); await page.waitForTimeout(300);
// 5. Where Lucid can't run: a new tab.
const blank = await ctx.newPage(); await blank.goto('chrome://version'); await blank.waitForTimeout(300);
const bid = await sw.evaluate(async () => (await chrome.tabs.query({})).find((t) => t.url.startsWith('chrome://version')).id);
await gear(bid);
check((await tabs()).some((u) => u.includes('options.html')), 'on a browser page the gear opens Settings in a tab');
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
