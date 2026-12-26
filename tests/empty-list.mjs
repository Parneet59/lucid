// Reading view drops word-less lists (tick-mark tables of contents) and in-page TOC link lists,
// and keeps real lists. Usage: node tests/empty-list.mjs
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const base = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
async function lists(file) {
  const page = await ctx.newPage(); await page.goto(base + file);
  await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); await chrome.tabs.sendMessage(t.id, { type: 'lucid:open' }); }, base + file);
  await page.waitForTimeout(900);
  const res = await page.evaluate(() => [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-body ul, .lucid-body ol')].map((l) => [...l.children].map((li) => li.textContent.trim())));
  if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], `${file}.png`) });
  await page.close();
  return res;
}
const toc = await lists('toc.html');
check(!toc.some((l) => l.some((t) => !t)), `no empty list items (${JSON.stringify(toc)})`);
check(!toc.some((l) => l.includes('Section 1')), 'in-page TOC link list dropped');
check(toc.some((l) => l.join('|') === 'First real point|Second real point|An outside link'), 'real list kept');
check(toc.some((l) => l.join('|') === 'Step one|Step two'), 'list with one empty item keeps its real items');
const art = await lists('article.html');
const img = await lists('images.html');
console.log('article lists', JSON.stringify(art), 'images lists', JSON.stringify(img));
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
