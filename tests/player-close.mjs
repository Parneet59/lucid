// Page read-aloud player: the Reader View header pill's look, × "Stop and close" stops and hides it.
// Light and dark system settings. Usage: node tests/player-close.mjs [outDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || '/tmp/player-close'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
for (const scheme of ['light', 'dark']) {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, colorScheme: scheme, deviceScaleFactor: 2, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const page = await ctx.newPage(); await page.goto(url);
  const tab = (msg) => sw.evaluate(async ([u, msg]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); return chrome.tabs.sendMessage(t.id, msg); }, [url, msg]);
  await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] });
    await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => { speechSynthesis.speak = (u) => { setTimeout(() => u.onstart?.(), 30); setTimeout(() => u.onend?.(), 60000); }; window.__cancels = 0; speechSynthesis.cancel = () => { window.__cancels++; }; } }); }, url);
  await tab({ type: 'lucid:listen', on: true }).catch(() => {});
  await page.waitForTimeout(700);
  let has = await page.evaluate(() => !!document.getElementById('lucid-page-tools-host')?.shadowRoot.querySelector('.lucid-player'));
  if (!has) { await tab({ type: 'lucid:dock', on: true }); await page.waitForTimeout(600); await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="listen"]').click()); await page.waitForTimeout(700); }
  // A selection toolbar beside it, for comparison.
  await page.evaluate(() => {
    const p = [...document.querySelectorAll('p')][3]; p.scrollIntoView({ block: 'center' });
    const r = document.createRange(); r.setStart(p.firstChild, 0); r.setEnd(p.firstChild, 40);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r); const b = r.getBoundingClientRect();
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: b.left + 5, clientY: b.top + 5 }));
  });
  await page.waitForTimeout(400);
  const g = await page.evaluate(() => {
    const root = document.getElementById('lucid-page-tools-host').shadowRoot;
    const pl = root.querySelector('.lucid-player'), bar = root.querySelector('.lucid-selbar'), x = pl.querySelector('[data-act="stop"]');
    const cs = (e) => { const c = getComputedStyle(e); return { r: c.borderTopLeftRadius, shape: c.cornerShape || c.getPropertyValue('corner-shape') }; };
    const box = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; };
    return { player: cs(pl), bar: cs(bar), btnP: cs(pl.querySelector('.lucid-pbtn')), btnB: cs(bar.querySelector('button')), look: ((b) => `${getComputedStyle(pl).backgroundColor}|${getComputedStyle(b).color}|${b.offsetWidth}x${b.offsetHeight}`)(pl.querySelector('.lucid-pbtn')), x: { label: x.getAttribute('aria-label'), title: x.title, svg: !!x.querySelector('svg'), text: x.textContent.trim() }, pb: box(pl), bb: box(bar) };
  });
  check(g.player.r === '16px' && g.btnP.r === '13px' && g.look === 'rgb(224, 231, 255)|rgb(79, 70, 229)|28x28', `${scheme}: player has the header pill's colors, corners and sizes (${g.look} ${JSON.stringify([g.player, g.bar, g.btnP, g.btnB])})`);
  check(g.x.label === 'Stop and close' && g.x.title === 'Stop and close' && g.x.svg && !g.x.text, `${scheme}: × button labeled "Stop and close" (${JSON.stringify(g.x)})`);
  const pad = 16, x0 = Math.min(g.pb[0], g.bb[0]) - pad, y0 = Math.min(g.pb[1], g.bb[1]) - pad;
  const x1 = Math.max(g.pb[0] + g.pb[2], g.bb[0] + g.bb[2]) + pad, y1 = Math.max(g.pb[1] + g.pb[3], g.bb[1] + g.bb[3]) + pad;
  await page.screenshot({ path: path.join(out, `page-${scheme}-player-and-toolbar.png`), clip: { x: Math.max(0, x0), y: Math.max(0, y0), width: x1 - x0, height: y1 - y0 } });
  await page.screenshot({ path: path.join(out, `page-${scheme}-player.png`), clip: { x: g.pb[0] - 14, y: g.pb[1] - 14, width: g.pb[2] + 28, height: g.pb[3] + 28 } });
  // Hover the × for the tooltip target, then click it.
  const xb = await page.evaluate(() => { const b = document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-player [data-act="stop"]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  await page.mouse.move(xb[0], xb[1]); await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(out, `page-${scheme}-x-hover.png`), clip: { x: g.pb[0] + g.pb[2] - 120, y: g.pb[1] - 14, width: 134, height: g.pb[3] + 28 } });
  const cancels = () => sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); const [r] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => window.__cancels }); return r.result; }, url);
  const before = await cancels();
  await page.mouse.click(xb[0], xb[1]); await page.waitForTimeout(400);
  const canceled = await cancels();
  const gone = await page.evaluate(() => !document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-player'));
  check(gone && canceled > before, `${scheme}: × stops reading and closes the bar (gone ${gone}, cancel calls ${canceled - before})`);
  await ctx.close();
}
server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
