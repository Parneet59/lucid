// Sample opacity of panels just after closing, to confirm they fade rather than vanish.
import { chromium } from 'playwright';
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os'; import path from 'node:path'; import http from 'node:http';
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8')); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lu-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings ?? {}), pageToolbar: true } }); }); // the toolbar is off by default
const page = await ctx.newPage(); await page.goto(url);
const send = (msg) => sw.evaluate(async ([u, msg]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, msg); }, [url, msg]);
await send({ type: 'lucid:open' }); await page.waitForTimeout(800);
const dockQ = (sel) => page.evaluate((sel) => document.getElementById('lucid-dock-host').shadowRoot.querySelector(sel).click(), sel);
await dockQ('[data-dock="aa"]'); await page.waitForTimeout(400);
const op = () => page.evaluate(() => { const p = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-appearance'); return `${p.hidden ? 'hidden' : 'shown'} display=${getComputedStyle(p).display} opacity=${(+getComputedStyle(p).opacity).toFixed(2)}`; });
console.log('open:', await op());
await page.keyboard.press('Escape');
await page.waitForTimeout(60); console.log('60ms after Esc:', await op());
await page.waitForTimeout(250); console.log('310ms after Esc:', await op());
await dockQ('[data-dock="settings"]'); await page.waitForTimeout(20);
console.log('reading settings 20ms after open:', await page.evaluate(() => { const p = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-panel:not(.lucid-appearance):not([hidden])'); return p ? (+getComputedStyle(p).opacity).toFixed(2) : 'none'; }));
await ctx.close(); server.close();
