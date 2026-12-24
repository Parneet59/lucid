// The toolbar on an existing highlight: the colors (each showing itself, the chosen one too), then a note and a remove
// icon with names for tooltips and screen readers, and no Read aloud (user, 2026-12-24). Screenshots in test-results/mark-bar.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/mark-bar'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, t) => { console.log(`${c ? 'PASS' : 'FAIL'} ${t}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  const ext = `chrome-extension://${new URL(sw.url()).host}`;
  const page = await ctx.newPage(); await page.goto(url);
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const send = async (msg) => { await sw.evaluate(async (m) => { const t = (await chrome.tabs.query({})).find((x) => x.url.startsWith('http://localhost')); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, msg); await page.waitForTimeout(600); };
  const reader = page.locator('#lucid-reader-host');
  const set = async (o) => { await sw.evaluate((o) => chrome.storage.local.set(o), o); await page.waitForTimeout(450); };
  await set({ highlights: { [url]: [{ id: 'a', quote: 'Paragraph 1. Reading on', prefix: '', at: 1 }] } });
  const bar = (host) => page.locator(`${host} .lucid-selbar`);
  const look = async (host) => bar(host).evaluate((b) => [...b.querySelectorAll('button')].map((x) => { const r = x.getBoundingClientRect(); return { k: x.dataset.color ?? x.dataset.action, text: x.textContent, name: x.getAttribute('aria-label'), tip: x.title, svg: !!x.querySelector('svg path'), on: x.classList.contains('on'), bg: getComputedStyle(x).backgroundColor, own: `rgb(${x.style.getPropertyValue('--c').split(',').map((v) => v.trim()).join(', ')})`, w: r.width, h: r.height }; }));
  const verify = async (host, name) => {
    const b = await look(host), tools = b.filter((x) => !/^rgb\(\d/.test(x.own));
    check(b.map((x) => x.k).join() === 'yellow,green,blue,pink,purple,note,remove-highlight', `${name}: colors, note, remove (${b.map((x) => x.k)})`);
    check(tools.every((x) => !x.text && x.svg && x.name && x.tip === x.name && x.w === x.h && x.w >= 28), `${name}: icons only, named (${tools.map((x) => `${x.name} ${x.w}px`)})`);
    const got = [];
    for (const c of ['green', 'blue', 'pink', 'purple', 'yellow']) { await bar(host).locator(`[data-color="${c}"]`).click(); await page.mouse.move(900, 780); await page.waitForTimeout(300); const x = (await look(host)).find((y) => y.k === c); got.push(x.on && x.bg === x.own); }
    check(got.every(Boolean), `${name}: every chosen color shows as itself (${got})`);
  };
  await send({ type: 'lucid:open' });
  for (const t of ['default', 'sepia', 'dark']) {
    await set({ appearance: { theme: t, custom: [] } });
    await reader.locator('mark.lucid-hl').first().click(); await page.waitForTimeout(400);
    await verify('#lucid-reader-host', t);
    const r = await bar('#lucid-reader-host').boundingBox(); await page.screenshot({ path: `${out}/${t}.png`, clip: { x: r.x - 40, y: r.y - 20, width: r.width + 160, height: r.height + 60 } });
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  }
  await reader.locator('mark.lucid-hl').first().click(); await page.waitForTimeout(300);
  await bar('#lucid-reader-host').locator('[data-action="remove-highlight"]').click(); await page.waitForTimeout(400);
  check(await reader.locator('mark.lucid-hl').count() === 0, 'the eraser removes the highlight');
  check(errors.length === 0, `no errors (${errors.join(' | ')})`);
} catch (e) { check(false, String(e)); }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
