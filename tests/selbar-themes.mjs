// The selection toolbar on every reading theme (+ a custom one). Usage: node tests/selbar-themes.mjs [outDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || '/tmp/selbar'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, deviceScaleFactor: 2, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
const page = await ctx.newPage(); await page.goto(url);
await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); await chrome.tabs.sendMessage(t.id, { type: 'lucid:open' }); }, url);
await page.waitForTimeout(900);
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const lum = (c) => { const v = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const themes = [['default'], ['light'], ['dark'], ['yellow'], ['blue'], ['contrast'], ['lowlight'], ['lowdark'], ['sepia'], ['custom-dark', '#0b3d2e', '#e8f5e9'], ['custom-light', '#fde2e4', '#3a1f24']];
for (const [t, bg, fg] of themes) {
  await sw.evaluate(async ([t, bg, fg]) => chrome.storage.local.set({ appearance: bg ? { theme: 'draft', custom: [], draft: { bg, fg, accent: '#4f46e5' } } : { theme: t, custom: [] } }), [t, bg, fg]);
  await page.waitForTimeout(500);
  const box = await page.evaluate(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const p = root.querySelectorAll('.lucid-body p')[2];
    p.scrollIntoView({ block: 'center' });
    const range = document.createRange(); range.setStart(p.firstChild, 0); range.setEnd(p.firstChild, 60);
    const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return null;
  });
  await page.waitForTimeout(400);
  const c = await page.evaluate(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const bar = root.querySelector('.lucid-selbar'), b = bar.getBoundingClientRect();
    return { bar: getComputedStyle(bar).backgroundColor, ink: getComputedStyle(bar.querySelector('button')).color, page: getComputedStyle(root.querySelector('.lucid-scroller')).backgroundColor, r: [b.left, b.top, b.width, b.height] };
  });
  const textR = ratio(c.ink, c.bar), sep = ratio(c.bar, c.page);
  check(textR >= 4.5, `${t}: toolbar text ${textR.toFixed(1)}:1, toolbar vs page ${sep.toFixed(2)}:1 (${c.bar} on ${c.page})`);
  await page.screenshot({ path: path.join(out, `${t}.png`), clip: { x: Math.max(0, c.r[0] - 40), y: Math.max(0, c.r[1] - 30), width: Math.min(1280, c.r[2] + 80), height: 140 } });
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
}
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
