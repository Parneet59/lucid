// The reading view header's tools on every reading theme. Usage: node tests/header-theme-shots.mjs [outDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || '/tmp/header-themes'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, deviceScaleFactor: 2, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings ?? {}), pageToolbar: true } }); }); // the toolbar is off by default
const page = await ctx.newPage(); await page.goto(url);
await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); await chrome.tabs.sendMessage(t.id, { type: 'lucid:open' }); }, url);
await page.waitForTimeout(900);
const res = [];
for (const t of ['default', 'light', 'dark', 'yellow', 'blue', 'contrast', 'lowlight', 'lowdark', 'sepia']) {
  await sw.evaluate(async (t) => chrome.storage.local.set({ appearance: { theme: t, custom: [] } }), t); await page.waitForTimeout(500);
  const info = await page.evaluate(() => { const d = document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dock'); const r = d.getBoundingClientRect(); return { cls: [...d.classList].filter((c) => c.startsWith('blend')).join(' '), x: r.right - 400, y: r.top }; });
  res.push(`${t}: ${info.cls || '-'}`);
  await page.screenshot({ path: `${out}/${t}.png`, clip: { x: 1280 - 400, y: 0, width: 400, height: 56 } });
}
// Custom colours (Customize colours): a lavender page and a white page are measured the same way.
for (const [name, bg] of [['custom-lavender', '#dde4fc'], ['custom-white', '#fdfdfd'], ['custom-mint', '#d9f2e6']]) {
  await sw.evaluate(async (bg) => chrome.storage.local.set({ appearance: { theme: 'draft', custom: [], draft: { bg, fg: '#1e1e1e', accent: '#4f46e5' } } }), bg); await page.waitForTimeout(500);
  const cls = await page.evaluate(() => [...document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dock').classList].filter((c) => c.startsWith('blend')).join(' '));
  res.push(`${name} ${bg}: ${cls || '-'}`);
  await page.screenshot({ path: `${out}/${name}.png`, clip: { x: 1280 - 400, y: 0, width: 400, height: 56 } });
}
console.log(res.join('\n'));
await ctx.close(); server.close();
