// After shots of both read-aloud players. Usage: node tests/player-shots.mjs [outdir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || '/tmp/player-shots'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, deviceScaleFactor: 2, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings ?? {}), pageToolbar: true } }); }); // the toolbar is off by default
const page = await ctx.newPage(); await page.goto(url);
const tab = (fn, msg) => sw.evaluate(async ([u, msg]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); return chrome.tabs.sendMessage(t.id, msg); }, [url, msg]);
await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] });
  await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => { speechSynthesis.speak = (u) => { setTimeout(() => u.onstart?.(), 30); setTimeout(() => u.onend?.(), 60000); }; speechSynthesis.cancel = () => {}; } }); }, url);
const dock = (sel) => page.evaluate((sel) => document.getElementById('lucid-dock-host').shadowRoot.querySelector(sel).click(), sel);
const pill = async (name) => { const b = await page.evaluate(() => { const r = document.getElementById('lucid-dock-host').shadowRoot.querySelector('.player').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
  await page.screenshot({ path: `${out}/${name}.png`, clip: { x: b[0] - 12, y: b[1] - 8, width: b[2] + 24, height: b[3] + 16 } }); };
await tab(0, { type: 'lucid:open' }); await page.waitForTimeout(800);
await pill('1-header-pill-stopped');
await dock('.player [data-dock="listen-toggle"]'); await page.waitForTimeout(700);
await pill('2-header-pill-playing');
await page.screenshot({ path: `${out}/3-reader-reading-headline.png` });
const geo = await page.evaluate(() => [...document.getElementById('lucid-dock-host').shadowRoot.querySelectorAll('.player button')].map((b) => { const r = b.getBoundingClientRect(); const s = b.querySelector('svg')?.getBoundingClientRect(); return `${b.dataset.dock}:${r.width}x${r.height}${s ? ` icon ${s.width}` : ''}`; }));
console.log(geo.join(' | '));
await tab(0, { type: 'lucid:close' }); await page.waitForTimeout(500);
await tab(0, { type: 'lucid:dock', on: true }); await page.waitForTimeout(800);
await dock('[data-dock="listen"]'); await page.waitForTimeout(700);
const pb = await page.evaluate(() => { const r = document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-player').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
await page.screenshot({ path: `${out}/4-page-player.png`, clip: { x: pb[0] - 12, y: pb[1] - 12, width: pb[2] + 24, height: pb[3] + 24 } });
await page.screenshot({ path: `${out}/5-page-reading-headline.png` });
await page.evaluate(() => document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-player [data-act="toggle"]').click()); await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/6-page-player-paused.png`, clip: { x: pb[0] - 12, y: pb[1] - 12, width: pb[2] + 24, height: pb[3] + 24 } });
console.log(await page.evaluate(() => { const p = document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-player'); const v = p.querySelector('.lucid-pvoice'); return JSON.stringify({ text: p.textContent.replace(/\s+/g, ' '), voice: v.options[v.selectedIndex]?.text, n: v.options.length, voiceBtn: !!p.querySelector('button.lucid-pvoice') }); }));
await ctx.close(); server.close();
