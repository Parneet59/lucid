// Checks read-aloud word highlighting with a browser voice that never reports word
// boundaries (like Chrome's online Google voices). Usage: node tests/word-check.mjs [reader|page]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings ?? {}), pageToolbar: true } }); }); // the toolbar is off by default
const page = await ctx.newPage(); await page.goto(url);
// A voice that never reports word boundaries (like Chrome's online Google voices), stubbed in the content script's world.
await sw.evaluate(async (u) => { const tab = (await chrome.tabs.query({})).find((t) => t.url === u); await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => { speechSynthesis.speak = (u) => { setTimeout(() => u.onstart?.(), 30); setTimeout(() => u.onend?.(), 6000); }; speechSynthesis.cancel = () => {}; } }); }, url);
const mode = process.argv[2] || 'reader';
if (mode === 'reader') await sw.evaluate(async (u) => { const tab = (await chrome.tabs.query({})).find((t) => t.url === u); return chrome.tabs.sendMessage(tab.id, { type: 'lucid:open' }); }, url);
await page.waitForTimeout(600);
if (mode === 'reader') await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.player [data-dock="listen-toggle"]').click());
else { await sw.evaluate(async (u) => { const tab = (await chrome.tabs.query({})).find((t) => t.url === u); return chrome.tabs.sendMessage(tab.id, { type: 'lucid:dock', on: true }); }, url); await page.waitForTimeout(800); await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="listen"]').click()); }
const seen = await page.evaluate(async () => { const out = []; const end = Date.now() + 4000; while (Date.now() < end) { const h = CSS.highlights.get('lucid-word'); const w = h && [...h][0]?.toString(); if (w && out.at(-1) !== w) out.push(w); await new Promise((r) => setTimeout(r, 30)); } return out; });
console.log(mode, seen.slice(0, 12).join(' | '));
if (seen.length < 2) { console.log('FAIL: no word highlighting'); process.exitCode = 1; }
await page.screenshot({ path: `/tmp/word-${mode}.png` });
await ctx.close(); server.close();
