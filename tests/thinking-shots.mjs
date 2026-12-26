// Every AI working state shows the same dots + shimmer. Usage: node tests/thinking-shots.mjs [outDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || '/tmp/thinking'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, deviceScaleFactor: 2, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
await ctx.route('https://api.anthropic.com/**', async () => { /* never answers: stays in the working state */ });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
const ext = `chrome-extension://${new URL(sw.url()).host}`;
await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-opus-5-5' }, aiConfirmed: 'anthropic|claude-opus-5-5|',  }));
let fails = 0; const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const page = await ctx.newPage(); await page.goto(url);
const send = (req) => sw.evaluate(async ([u, r]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, r); }, [url, req]);
// 1. Original page: Summary tab.
await send({ type: 'lucid:panel', tab: 'summary' }); await page.waitForTimeout(600);
const p1 = await page.evaluate(() => { const r = document.getElementById('lucid-page-panel-host').shadowRoot; return { dots: !!r.querySelector('.lucid-dots'), text: r.querySelector('.lucid-shimmer')?.textContent, anim: getComputedStyle(r.querySelector('.lucid-shimmer')).animationName }; });
check(p1.dots && p1.text === 'Reading the article' && p1.anim === 'lucid-shimmer', `page panel Summary shows dots + shimmer (${JSON.stringify(p1)})`);
await page.screenshot({ path: path.join(out, '1-page-summary.png'), clip: { x: 0, y: 0, width: 420, height: 200 } });
await page.evaluate(() => document.getElementById('lucid-page-panel-host').shadowRoot.querySelector('.icon').click());
// 2. Reader View: Summary under the headline, then Explain.
await send({ type: 'lucid:open' }); await page.waitForTimeout(900);
await send({ type: 'lucid:panel', tab: 'summary' }); await page.waitForTimeout(600);
const p2 = await page.evaluate(() => { const r = document.getElementById('lucid-reader-host').shadowRoot; const k = r.querySelector('.lucid-keypoints'); return { dots: !!k.querySelector('.lucid-dots'), text: k.querySelector('.lucid-shimmer')?.textContent }; });
check(p2.dots && p2.text === 'Reading the article', `reader Summary shows dots + shimmer (${JSON.stringify(p2)})`);
await page.screenshot({ path: path.join(out, '2-reader-summary.png'), clip: { x: 260, y: 60, width: 760, height: 260 } });
for (const t of ['dark', 'sepia']) {
  await sw.evaluate(async (t) => chrome.storage.local.set({ appearance: { theme: t, custom: [] } }), t); await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(out, `2-reader-summary-${t}.png`), clip: { x: 260, y: 60, width: 760, height: 260 } });
}
await sw.evaluate(async () => chrome.storage.local.set({ appearance: { theme: 'default', custom: [] } })); await page.waitForTimeout(300);
await page.evaluate(() => { const root = document.getElementById('lucid-reader-host').shadowRoot; const p = root.querySelectorAll('.lucid-body p')[2]; p.scrollIntoView({ block: 'center' });
  const range = document.createRange(); range.setStart(p.firstChild, 0); range.setEnd(p.firstChild, 60); const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });
await page.waitForTimeout(300); await page.keyboard.press('s'); await page.waitForTimeout(700);
const p3 = await page.evaluate(() => { const c = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card'); return { dots: !!c?.querySelector('.lucid-dots'), text: c?.querySelector('.lucid-shimmer')?.textContent }; });
check(p3.dots && p3.text === 'Thinking', `Simplify card shows dots + shimmer (${JSON.stringify(p3)})`);
// 3. Settings: Test.
const opt = await ctx.newPage(); await opt.goto(`${ext}/options.html`); await opt.waitForTimeout(800);
await opt.evaluate(() => document.getElementById('test').click()); await opt.waitForTimeout(500);
const p4 = await opt.evaluate(() => { const s = document.getElementById('status'); return { dots: !!s.querySelector('.lucid-dots i'), text: s.querySelector('.lucid-shimmer')?.textContent, anim: s.querySelector('.lucid-shimmer') && getComputedStyle(s.querySelector('.lucid-shimmer')).animationName }; });
check(p4.dots && p4.text === 'Testing' && p4.anim === 'lucid-shimmer', `Settings test shows dots + shimmer (${JSON.stringify(p4)})`);
const box = await opt.evaluate(() => { const r = document.getElementById('status').getBoundingClientRect(); return { x: r.x - 20, y: r.y - 20, width: r.width + 40, height: r.height + 40 }; });
await opt.screenshot({ path: path.join(out, '3-settings-testing.png'), clip: box });
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
