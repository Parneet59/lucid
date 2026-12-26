// "Pick up where you left off?" on every reading theme, custom colors, and the page itself. Usage: node tests/resume-shots.mjs [outDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || '/tmp/resume-shots'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, deviceScaleFactor: 2, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
const page = await ctx.newPage(); await page.goto(url);
const send = (msg) => sw.evaluate(async ([u, msg]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); await chrome.tabs.sendMessage(t.id, msg); }, [url, msg]);
const R = (fn) => page.evaluate(new Function(`return (${fn})(document.getElementById('lucid-reader-host').shadowRoot)`));
await send({ type: 'lucid:open' }); await page.waitForTimeout(900);
await R((r) => { const sc = r.querySelector('.lucid-scroller'); sc.scrollTop = (sc.scrollHeight - sc.clientHeight) * 0.5; });
await page.waitForTimeout(1200);
await send({ type: 'lucid:close' }); await page.waitForTimeout(200);
await send({ type: 'lucid:open' }); await page.waitForTimeout(800);
await R((r) => { r.querySelector('.lucid-scroller').scrollTop = 0; });
const shot = async (name) => {
  await page.waitForTimeout(500);
  const b = await R((r) => { const e = r.querySelector('.lucid-resume'); if (!e) return null; const x = e.getBoundingClientRect(); return [x.x, x.y, x.width, x.height]; });
  if (!b) return console.log(`${name}: no bar`);
  await page.screenshot({ path: `${out}/${name}.png`, clip: { x: b[0] - 24, y: b[1] - 16, width: b[2] + 48, height: b[3] + 72 } });
  console.log(`${name}: ok`);
};
for (const t of ['default', 'light', 'dark', 'yellow', 'blue', 'contrast', 'lowlight', 'lowdark', 'sepia']) {
  await sw.evaluate(async (t) => chrome.storage.local.set({ appearance: { theme: t, custom: [] } }), t);
  await shot(t);
}
await sw.evaluate(async () => chrome.storage.local.set({ appearance: { theme: 'draft', custom: [], draft: { bg: '#20302a', fg: '#e8efe9', accent: '#f59e0b' } } }));
await shot('custom-dark-amber');
await page.mouse.move(1000, 400);
await ctx.close(); server.close();
