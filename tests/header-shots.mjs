// After shots of the article header (headline, info line, Summary) across themes and widths.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || '/tmp/header-shots'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, deviceScaleFactor: 2, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
const page = await ctx.newPage(); await page.goto(url);
const send = (msg) => sw.evaluate(async ([u, msg]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); return chrome.tabs.sendMessage(t.id, msg); }, [url, msg]);
const shot = async (name) => { await page.waitForTimeout(400); const b = await page.evaluate(() => { const r = document.getElementById('lucid-reader-host').shadowRoot; const a = r.querySelector('.lucid-title').getBoundingClientRect(); const p = r.querySelector('.lucid-body > *').getBoundingClientRect(); return [a.x - 24, a.y - 24, a.width + 48, p.bottom - a.y + 48]; });
  await page.screenshot({ path: `${out}/${name}.png`, clip: { x: Math.max(0, b[0]), y: Math.max(0, b[1]), width: Math.min(b[2], page.viewportSize().width), height: b[3] } }); };
await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); }, url);
await send({ type: 'lucid:open' }); await page.waitForTimeout(900);
await shot('1-default');
for (const t of ['dark', 'yellow', 'contrast']) { await sw.evaluate(async (t) => chrome.storage.local.set({ appearance: { theme: t, custom: [] } }), t); await shot(`2-${t}`); }
await sw.evaluate(async () => chrome.storage.local.set({ appearance: { theme: 'default', custom: [] } }));
await page.setViewportSize({ width: 420, height: 800 }); await shot('3-narrow');
const geo = await page.evaluate(() => { const r = document.getElementById('lucid-reader-host').shadowRoot; const g = (s) => r.querySelector(s).getBoundingClientRect(); return { titleToMeta: Math.round(g('.lucid-meta').top - g('.lucid-title').bottom), metaToActs: Math.round(g('.lucid-acts').top - g('.lucid-info').bottom), actsToBody: Math.round(g('.lucid-body > *').top - g('.lucid-acts').bottom) }; });
console.log(JSON.stringify(geo));
await ctx.close(); server.close();
