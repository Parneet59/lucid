// Reader View side panel (float / push, fold), outline rows, full screen, progress band and the page player, light and dark.
// Usage: node tests/reader-panel.mjs [outDir]
import { chromium } from 'playwright'; import path from 'node:path'; import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs'; import { tmpdir } from 'node:os';
const mode = 'after', out = process.argv[2] || 'test-results/reader-panel'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const P = (n) => `<p>${n}. A calm page helps you keep your place and finish what you started reading. Steady lines and one focus point make long text easier to follow, and fewer distractions leave more attention for the words themselves. ${'Good spacing lets the eye find the next line without effort. '.repeat(4)}</p>`;
const heads = [[2,'Overview'],[2,'History and relationships to other fields'],[3,'Artificial intelligence'],[3,'Data mining'],[3,'Optimization'],[4,'Gradient descent'],[2,'Theory'],[2,'Approaches'],[3,'Supervised learning'],[3,'Unsupervised learning'],[4,'Self-learning'],[4,'Feature learning'],[2,'Models'],[2,'Limitations']];
const html = `<!doctype html><html lang=en><head><meta charset=utf-8><title>Machine learning</title><style>body{font:16px/1.6 Arial;max-width:760px;margin:40px auto}</style></head><body><main><article><h1>Machine learning</h1>${P(0)}${heads.map(([l, t], i) => `<h${l}>${t}<span class="mw-editsection">[<a href="/e">edit</a>]</span></h${l}>${P(i + 1)}${P(i + 1)}`).join('')}</article></main></body></html>`;
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(html); }).listen(0); const url = `http://localhost:${server.address().port}/`;
let fails = 0; const check = (ok, t) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${t}`); if (!ok) fails++; };
const run = async (scheme) => {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, colorScheme: scheme, deviceScaleFactor: 2, viewport: { width: 1360, height: 820 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
  const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e))); await page.goto(url);
  const inject = () => sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] });
    await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => { speechSynthesis.speak = (u) => { setTimeout(() => u.onstart?.(), 30); setTimeout(() => u.onend?.(), 60000); }; speechSynthesis.cancel = () => {}; } }); }, url);
  await inject();
  const send = (msg) => sw.evaluate(async ([u, msg]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); return chrome.tabs.sendMessage(t.id, msg); }, [url, msg]);
  const wait = (ms) => page.waitForTimeout(ms), shot = (n, clip) => page.screenshot({ path: `${out}/${scheme}-${n}.png`, clip });
  const R = page.locator('#lucid-reader-host'), D = page.locator('#lucid-dock-host'), G = page.locator('#lucid-page-panel-host'), T = page.locator('#lucid-page-tools-host');
  const col = () => R.locator('.lucid-article').evaluate((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; });
  // page panel + player
  await send({ type: 'lucid:panel', tab: 'contents' }); await wait(500); await page.mouse.move(900, 500); await shot('page-panel');
  if (mode === 'after') {
    const rows = await G.locator('.outline li').allTextContents(); check(!rows.some((r) => /edit/.test(r)) && rows.length === 15, `${scheme} page outline: 15 rows, no [edit]`);
    const ml = () => page.evaluate(() => getComputedStyle(document.documentElement).marginLeft);
    check(await G.locator('[data-act=fold]').count() === 0 && await ml() === '300px', `${scheme} page panel: no collapse button (user, 2026-12-22)`);
    const o = await G.locator('.head').evaluate((e) => { const b = [...e.querySelectorAll('[role=tab]')].at(-1).getBoundingClientRect(), f = e.querySelector('[data-act=float], [data-act=mode], .icon').getBoundingClientRect(); return f.left - b.right; }); check(o >= 4, `${scheme} header fits (gap ${o})`);
  }
  await send({ type: 'lucid:panelClose' });
  await send({ type: 'lucid:dock', on: true }); await wait(500); await D.locator('[data-dock="listen"]').dispatchEvent('click'); await wait(700);
  await shot('page-player-full'); const pb = await T.locator('.lucid-player').boundingBox(); await shot('page-player', { x: pb.x - 16, y: pb.y - 12, width: pb.width + 32, height: pb.height + 24 });
  if (mode === 'after') { await T.locator('.lucid-player [data-act=toggle]').click(); check(await T.locator('.lucid-player').getAttribute('data-state') === 'paused', `${scheme} player pauses`); await T.locator('.lucid-speed').selectOption('1.5'); await wait(200); check(await sw.evaluate(async () => (await chrome.storage.local.get('voice')).voice.rate) === 1.5, `${scheme} speed saves`); }
  await T.locator('.lucid-player [data-act=stop]').click(); await send({ type: 'lucid:dock', on: false });
  // reader
  await send({ type: 'lucid:open' }); await wait(900); await D.locator('[data-dock="listen-toggle"]').click(); await wait(500);
  if (mode === 'after') {
    const hs = await R.locator('.lucid-body :is(h2,h3,h4)').allTextContents();
    check(hs.length === 14 && !hs.some((t) => /edit/.test(t)), `${scheme} Reader View headings have no [edit] (${hs.length}: ${hs.slice(0, 2)})`);
    const sc = await R.locator('.lucid-scroller').evaluate((e) => { const c = getComputedStyle(e); return { scheme: c.colorScheme, sb: c.scrollbarColor, tone: e.dataset.tone, bg: c.backgroundColor }; });
    check(sc.scheme === (sc.tone === 'dark' ? 'dark' : 'light') && sc.sb !== 'auto' && (scheme === 'light' || sc.tone === 'dark'), `${scheme} scrollbar follows the reading theme (${JSON.stringify(sc)})`);
    await shot('reader-right-edge', { x: 1300, y: 200, width: 60, height: 300 });
  }
  const hb = await D.locator('.player').boundingBox(); await shot('reader-player', { x: hb.x - 16, y: hb.y - 8, width: hb.width + 32, height: hb.height + 16 }); await D.locator('[data-dock="listen-toggle"]').click();
  await R.locator('.lucid-scroller').evaluate((e) => { e.scrollTop = 2600; }); await wait(500); await shot('reader-band'); await shot('reader-band-zoom', { x: 0, y: 0, width: 700, height: 60 });
  await send({ type: 'lucid:panel', tab: 'contents' }); await wait(500); await page.mouse.move(900, 500); await shot('reader-float');
  if (mode === 'after') {
    const c0 = await col(); const topText = () => R.locator('.lucid-body').evaluate((b) => { const p = [...b.querySelectorAll('p')].find((x) => x.getBoundingClientRect().bottom > 64); return [p.textContent.slice(0, 3), Math.round(p.getBoundingClientRect().top)]; });
    const t0 = await topText(); const mb = R.locator('.lucid-side [data-act=mode]');
    check(await mb.getAttribute('aria-pressed') === 'true', `${scheme} reader floats by default`);
    await mb.click(); await wait(400); const c1 = await col(), t1 = await topText();
    check(c1[0] >= 300 && Math.abs((c1[0] - 300) - (1360 - c1[1])) < 20, `${scheme} push: article centered beside panel ${c0} -> ${c1}`);
    check(t0[0] === t1[0] && Math.abs(t0[1] - t1[1]) < 30, `${scheme} push keeps place ${t0} -> ${t1}`); await page.mouse.move(900, 500); await shot('reader-push');
    check(await R.locator('.lucid-side [data-act=fold]').count() === 0, `${scheme} reader panel: no collapse button`);
    await send({ type: 'lucid:close' }); await wait(400); await send({ type: 'lucid:open' }); await wait(700); await send({ type: 'lucid:panel', tab: 'contents' }); await wait(400);
    check((await col())[0] === c1[0], `${scheme} push is remembered`);
    await page.setViewportSize({ width: 900, height: 700 }); await wait(400); check((await col())[0] < 300 && !(await mb.isVisible()), `${scheme} 900px: floats, button hidden`); await shot('reader-900'); 
    await send({ type: 'lucid:panelClose' }); await wait(200); await page.setViewportSize({ width: 420, height: 700 }); await wait(400); await shot('reader-420');
    const over = await D.locator('.dock.rail').evaluate((e) => e.scrollWidth - e.clientWidth); check(over <= 0, `${scheme} 420px header fits (${over})`);
    await page.setViewportSize({ width: 1360, height: 820 }); await wait(400);
    const fs = D.locator('[data-dock=fullscreen]'); await fs.click(); await wait(700);
    const f = () => page.evaluate(() => !!document.fullscreenElement); check(await f() && await fs.getAttribute('aria-label') === 'Exit full screen', `${scheme} full screen on`); await page.mouse.move(600, 500); await wait(200); await shot('reader-fullscreen');
    await fs.click(); await wait(500); check(!(await f()) && await fs.getAttribute('aria-label') === 'Full screen', `${scheme} full screen off`);
    await fs.click(); await wait(500); await D.locator('[data-dock=hide]').click(); await wait(600); check(!(await f()) && !(await R.count()), `${scheme} closing Reader View leaves full screen`);
  }
  check(!errs.length, `${scheme} no page errors ${errs}`); await ctx.close();
};
await Promise.all(['light', 'dark'].map((s) => run(s).catch((e) => { fails++; console.log(`FAIL ${s} threw ${e.message.slice(0, 600)}`); })));
server.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
