import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
process.chdir('/root/work/lucid');
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: process.env.SCHEME === 'dark' ? 'dark' : 'light', args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
// Never answers: the card stays "thinking".
await ctx.route('https://api.anthropic.com/**', () => {});
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-opus-5-5' }, aiConfirmed: 'anthropic|claude-opus-5-5|' }));
const page = await ctx.newPage(); await page.goto(url);
await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); await chrome.tabs.sendMessage(t.id, { type: 'lucid:open' }); }, url);
await page.waitForTimeout(900);
await page.evaluate(() => { const root = document.getElementById('lucid-reader-host').shadowRoot; const p = root.querySelectorAll('.lucid-body p')[2]; p.scrollIntoView({ block: 'center' });
  const range = document.createRange(); range.setStart(p.firstChild, 0); range.setEnd(p.firstChild, 60); const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });
await page.waitForTimeout(300); await page.keyboard.press('e'); await page.waitForTimeout(800);
await page.screenshot({ path: '/tmp/card-1-thinking.png' });
{ const b = await page.evaluate(() => { const r = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-shimmer').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
  for (let i = 0; i < 4; i++) { await page.screenshot({ path: `/tmp/shim-${process.env.SCHEME || 'light'}-${i}.png`, clip: { x: b[0] - 6, y: b[1] - 4, width: b[2] + 12, height: b[3] + 8 } }); await page.waitForTimeout(350); } }
await page.evaluate(() => { document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller').scrollTop += 2500; }); await page.waitForTimeout(400);
await page.mouse.click(200, 600); await page.waitForTimeout(300);
await page.screenshot({ path: '/tmp/card-2-scrolled-clicked.png' });
console.log('kept', await page.evaluate(() => !!document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card')));
await page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-send').click()); await page.waitForTimeout(300);
console.log('after stop', await page.evaluate(() => { const c = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card'); return c.querySelector('.lucid-explain-text').textContent + ' | send=' + c.querySelector('.lucid-send').dataset.state + ' | tools=' + c.querySelectorAll('.lucid-atool').length; }));
await page.screenshot({ path: '/tmp/card-3-stopped.png' });
await ctx.close(); server.close();
