// Windows high contrast (forced colors): the Reading guide panel shows each switch's state, the
// chosen Line/Focus option, the slider tracks and the guide colors.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/hc-guide'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync('dist', dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>']; manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const page = await ctx.newPage(); await page.goto(url);
  const send = async (msg) => { await sw.evaluate(async ([u, m]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, [url, msg]); await page.waitForTimeout(450); };
  await send({ type: 'lucid:open' });
  const dock = page.locator('#lucid-dock-host');
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
    await dock.locator('[data-dock="ruler"]').click(); await page.waitForTimeout(500);
    const menu = dock.locator('.menu.sp');
    const look = () => menu.evaluate((m) => {
      const c = (e, p) => getComputedStyle(e)[p];
      const sw = [...m.querySelectorAll('.z-switch')].map((s) => ({ on: s.dataset.state === 'checked', bg: c(s, 'backgroundColor'), thumb: c(s.querySelector('.z-thumb'), 'backgroundColor'), border: c(s, 'borderTopColor') }));
      const seg = [...m.querySelectorAll('.seg label')].map((l) => ({ on: l.classList.contains('on'), bg: c(l, 'backgroundColor') }));
      const tints = [...m.querySelectorAll('.swatches .sw')].map((l) => ({ on: l.classList.contains('on'), bg: c(l, 'backgroundColor'), shadow: c(l, 'boxShadow') }));
      const track = [...m.querySelectorAll('.z-track')].map((t) => c(t, 'borderTopStyle'));
      return { sw, seg, tints, track, canvas: c(m, 'backgroundColor') };
    });
    const l = await look();
    const swOk = l.sw.length >= 2 && l.sw.every((s) => s.border !== 'rgba(0, 0, 0, 0)' && s.thumb !== s.bg) && new Set(l.sw.map((s) => `${s.on}${s.bg}`)).size === new Set(l.sw.map((s) => s.on)).size;
    check(swOk, `${scheme}: every switch has an edge and a knob, and on looks different from off (${JSON.stringify(l.sw)})`);
    // Turn one on to compare on and off.
    await menu.locator('.z-row').filter({ hasText: 'Show guide' }).click(); await page.waitForTimeout(400);
    const l2 = await look();
    const on = l2.sw.find((s) => s.on), off = l2.sw.find((s) => !s.on);
    check(!!on && !!off && on.bg !== off.bg, `${scheme}: on and off differ (${JSON.stringify({ on, off })})`);
    const segOn = l2.seg.filter((x) => x.on), segOff = l2.seg.filter((x) => !x.on);
    check(segOn.length === 1 && segOn[0].bg !== l2.canvas && segOff.every((x) => x.bg !== segOn[0].bg), `${scheme}: the chosen Line/Focus option stands out (${JSON.stringify(l2.seg)})`);
    check(l2.tints.length >= 5 && new Set(l2.tints.map((t) => t.bg)).size === l2.tints.length && l2.tints.filter((t) => t.on).length === 1 && l2.tints.find((t) => t.on).shadow.includes('0px 0px 0px 4px'), `${scheme}: every guide color shows, and the chosen one has a ring (${JSON.stringify(l2.tints.map((t) => t.bg + (t.on ? ' ' + t.shadow : '')))})`);
    check(l2.track.every((t) => t === 'solid'), `${scheme}: slider tracks have an edge`);
    await page.screenshot({ path: path.join(out, `guide-${scheme}.png`), clip: { x: 860, y: 40, width: 420, height: 440 } });
    await page.emulateMedia({ forcedColors: null });
    await page.screenshot({ path: path.join(out, `guide-${scheme}-normal.png`), clip: { x: 860, y: 40, width: 420, height: 440 } });
    await menu.locator('.z-row').filter({ hasText: 'Show guide' }).click(); await page.waitForTimeout(300);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  }
} catch (e) { console.error(e); failed++; }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
