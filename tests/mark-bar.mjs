// The toolbar on an existing highlight: the colors (each showing itself, the chosen one too), then a note and a remove
// icon with names for tooltips and screen readers, and nothing else. The AI tools come when its text is selected again (user, 2026-12-24). Screenshots in test-results/mark-bar.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/mark-bar'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, t) => { console.log(`${c ? 'PASS' : 'FAIL'} ${t}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const ext = `chrome-extension://${new URL(sw.url()).host}`;
  const page = await ctx.newPage(); await page.goto(url);
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const send = async (msg) => { await sw.evaluate(async (m) => { const t = (await chrome.tabs.query({})).find((x) => x.url.startsWith('http://localhost')); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, msg); await page.waitForTimeout(600); };
  const reader = page.locator('#lucid-reader-host');
  const set = async (o) => { await sw.evaluate((o) => chrome.storage.local.set(o), o); await page.waitForTimeout(450); };
  await set({ highlights: { [url]: [{ id: 'a', quote: 'Paragraph 1. Reading on', prefix: '', at: 1 }] } });
  const bar = (host) => page.locator(`${host} .lucid-selbar`);
  const look = async (host) => bar(host).evaluate((b) => [...b.querySelectorAll('button')].map((x) => { const r = x.getBoundingClientRect(); return { k: x.dataset.color ?? x.dataset.action, text: x.textContent, name: x.getAttribute('aria-label'), tip: x.title, svg: !!x.querySelector('svg path'), on: x.classList.contains('on'), bg: getComputedStyle(x).backgroundColor, own: `rgb(${x.style.getPropertyValue('--c').split(',').map((v) => v.trim()).join(', ')})`, w: r.width, h: r.height }; }));
  const verify = async (host, name) => {
    const b = await look(host), tools = b.filter((x) => ['note', 'remove-highlight'].includes(x.k));
    check(b.map((x) => x.k).join() === 'yellow,green,blue,pink,purple,note,remove-highlight', `${name}: only colors, note and remove (${b.map((x) => x.k)})`);
    check(tools.every((x) => !x.text && x.svg && x.name && x.tip.replace(' (N)', '') === x.name && x.w === x.h && x.w >= 28), `${name}: icons only, named (${tools.map((x) => `${x.name} ${x.w}px`)})`);
    const got = [];
    for (const c of ['green', 'blue', 'pink', 'purple', 'yellow']) { await bar(host).locator(`[data-color="${c}"]`).click(); await page.mouse.move(900, 780); await page.waitForTimeout(300); const x = (await look(host)).find((y) => y.k === c); got.push(x.on && x.bg === x.own); }
    check(got.every(Boolean), `${name}: every chosen color shows as itself (${got})`);
  };
  await send({ type: 'lucid:open' });
  for (const t of ['default', 'sepia', 'dark']) {
    await set({ appearance: { theme: t, custom: [] } });
    await reader.locator('mark.lucid-hl').first().click(); await page.waitForTimeout(400);
    await verify('#lucid-reader-host', t);
    const r = await bar('#lucid-reader-host').boundingBox(); await page.screenshot({ path: `${out}/${t}.png`, clip: { x: r.x - 40, y: r.y - 20, width: r.width + 160, height: r.height + 60 } });
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  }
  const click = async () => { await reader.locator('mark.lucid-hl').first().click(); await page.waitForTimeout(350); };
  const keys = async () => (await look('#lucid-reader-host')).map((x) => x.k).join();
  const card = () => reader.evaluate((h) => h.shadowRoot.querySelector('.lucid-explain-card')?.dataset.action);
  // Drag over text in the first paragraph, from one character to another.
  const drag = async (a, b) => {
    const pts = await reader.evaluate((h, [a, b]) => { const p = [...h.shadowRoot.querySelectorAll('.lucid-body p')].find((x) => x.textContent.includes('Paragraph 1.')); const at = (i) => { const w = document.createTreeWalker(p, 4); let n; while ((n = w.nextNode())) { if (i <= n.length) { const r = document.createRange(); r.setStart(n, i); r.collapse(true); const q = r.getBoundingClientRect(); return [q.left, q.top + q.height / 2]; } i -= n.length; } }; return [at(a), at(b)]; }, [a, b]);
    await page.mouse.move(...pts[0]); await page.mouse.down(); await page.mouse.move(...pts[1], { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(400);
  };
  const ALL = 'explain,simplify,ask,listen,highlight,translate', MARK = 'yellow,green,blue,pink,purple,note,remove-highlight';
  // A highlight's own keys: only the note.
  await click(); await page.keyboard.press('a'); await page.waitForTimeout(300); const none = await card(); await page.keyboard.press('n'); await page.waitForTimeout(300);
  check(!none && await card() === 'note', `on a clicked highlight, A does nothing and N opens the note (${none})`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  // Its text selected again: the AI tools.
  await drag(2, 20); check(await keys() === ALL, `selecting highlighted text brings the tools (${await keys()})`);
  await page.screenshot({ path: `${out}/again.png` });
  await bar('#lucid-reader-host').locator('[data-action="ask"]').click(); await page.waitForTimeout(400);
  check(await card() === 'ask' && await keys() === ALL, 'and they work on it'); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  await drag(2, 20); await bar('#lucid-reader-host').locator('[data-action="highlight"]').click(); await page.waitForTimeout(400);
  check(await keys() === MARK && await reader.locator('mark.lucid-hl').evaluateAll((l) => new Set(l.map((x) => x.dataset.hl ?? x.dataset.id)).size) === 1, 'Highlight on it opens its colors, note and eraser instead of a second highlight');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  // New text: select, Highlight.
  await drag(40, 70); const before = await keys(); await bar('#lucid-reader-host').locator('[data-action="highlight"]').click(); await page.waitForTimeout(500);
  check(before === ALL && await keys() === MARK, `right after highlighting: only colors, note and eraser (${await keys()})`);
  await page.screenshot({ path: `${out}/after.png` });
  await bar('#lucid-reader-host').locator('[data-action="remove-highlight"]').click(); await page.waitForTimeout(400);
  await drag(40, 70); await page.keyboard.press('h'); await page.waitForTimeout(700);
  check(await keys() === MARK && await bar('#lucid-reader-host').isVisible(), `the H key does the same, and the toolbar stays (${await keys()})`);
  await bar('#lucid-reader-host').locator('[data-action="remove-highlight"]').click(); await page.waitForTimeout(400);
  for (const w of [700, 390]) {
    await page.setViewportSize({ width: w, height: 860 }); await page.waitForTimeout(300); await click();
    const r = await bar('#lucid-reader-host').boundingBox(); check(r.x >= 0 && r.x + r.width <= w && r.height < 50, `${w}px: it fits in one row (${Math.round(r.width)} by ${Math.round(r.height)})`);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  }
  await page.setViewportSize({ width: 1280, height: 860 }); await page.waitForTimeout(200);
  await click();
  await bar('#lucid-reader-host').locator('[data-action="remove-highlight"]').click(); await page.waitForTimeout(400);
  check(await reader.locator('mark.lucid-hl').count() === 0, 'the eraser removes the highlight');
  check(errors.length === 0, `no errors (${errors.join(' | ')})`);
} catch (e) { check(false, String(e)); }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
