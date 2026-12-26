// The popup's Floating toolbar button always opens the full toolbar, not the circle (user, 2026-12-26).
// Folding it is remembered on other pages, until the popup's button turns it on again.
// Usage: node tests/toolbar-full.mjs
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => r.end(readFileSync('tests/fixtures/article.html'))).listen(0);
const base = `http://localhost:${server.address().port}`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
const ext = `chrome-extension://${new URL(sw.url()).host}`;
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const open = async (name) => {
  const page = await ctx.newPage(); await page.goto(`${base}/${name}`);
  const id = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u).id, `${base}/${name}`);
  await sw.evaluate((id) => chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] }), id);
  await page.waitForTimeout(700);
  return { page, id };
};
const press = async (id) => { const p = await ctx.newPage(); await p.goto(`${ext}/popup.html?tab=${id}`); await p.waitForTimeout(600); await p.click('#toolbar'); await p.waitForTimeout(700); await p.close(); };
const look = (page) => page.evaluate(() => {
  const r = document.getElementById('lucid-dock-host')?.shadowRoot, d = r?.querySelector('.dock');
  if (!d) return 'none';
  return d.classList.contains('rail') ? 'header' : d.classList.contains('expanded') ? 'full' : 'circle';
});
const hello = (page) => page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.hello')?.textContent ?? '');
const dot = async (page) => { await page.locator('#lucid-dock-host .dot').click(); await page.waitForTimeout(400); };

const a = await open('a'), b = await open('b');
await press(a.id); await a.page.bringToFront();
check(await look(a.page) === 'full', `the first time, the popup opens the full toolbar (${await look(a.page)})`);
check(await look(b.page) === 'full', `and it is full on the other open page (${await look(b.page)})`);
const box = await a.page.evaluate(() => { const r = document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dock').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); });
check(box[0] >= 0 && box[1] >= 0 && box[2] <= 1280 && box[3] <= 800, `all of it is on the screen (${box})`);
const said = await hello(a.page);
check(!!said && !/open them/.test(said) && /fold/.test(said), `the first message fits a toolbar that is already open (${said})`);
await a.page.waitForTimeout(600); await a.page.screenshot({ path: '/tmp/look/toolbar-full.png' }).catch(() => {});
await dot(a.page);
check(await look(a.page) === 'circle', 'a click on the Lucid button still folds it');
const c = await open('c');
check(await look(c.page) === 'circle', 'the next page keeps it folded');
await press(c.id); await c.page.bringToFront();
check(await look(c.page) === 'none', 'the popup turns it off');
await press(c.id); await c.page.bringToFront();
check(await look(c.page) === 'full' && await look(a.page) === 'full', `turned on again, it is full even though it was folded before (${await look(c.page)}, ${await look(a.page)})`);
// Folded, then Reader View and back: Reader View doesn't unfold it.
await dot(c.page);
await sw.evaluate((id) => chrome.tabs.sendMessage(id, { type: 'lucid:open' }), c.id); await c.page.waitForTimeout(900);
await sw.evaluate((id) => chrome.tabs.sendMessage(id, { type: 'lucid:close' }), c.id); await c.page.waitForTimeout(900);
check(await look(c.page) === 'circle', `leaving Reader View brings it back folded, as you left it (${await look(c.page)})`);
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
await ctx.close(); server.close(); process.exit(fails ? 1 : 0);
