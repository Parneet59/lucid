// Reading guide: switching modes. The panel's height (Reader View and the floating toolbar) and the popup's card glide,
// with nothing jumping; reduced motion changes at once. Also: a switch turned round half-way, the narrow window, and shots.
// Usage: node tests/guide-modes.mjs [outDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] ?? 'test-results/guide-modes'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8')); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { const f = q.url === '/' ? 'article.html' : q.url.slice(1); const d = readFileSync('tests/fixtures/' + f); r.writeHead(200, { 'content-type': f.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1440, height: 760 }, deviceScaleFactor: 2, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const page = await ctx.newPage(); const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url);
const send = (msg) => sw.evaluate(async ([u, msg]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, msg); }, [url, msg]);
const wait = (ms) => page.waitForTimeout(ms);

// Clicks a mode and records every frame: the panel's height, and where Follow cursor sits.
const record = (p, kind, dock, again = 0) => p.evaluate(async ([kind, dock, again]) => {
  const root = dock ? document.getElementById('lucid-dock-host').shadowRoot : document;
  const box = root.querySelector(dock ? '.menu' : '#c-guide'), follow = root.querySelector(dock ? '[data-ctl="lg-follow"]' : '[data-row="follow"]');
  const pick = (k) => root.querySelector(dock ? `.menu .seg input[value="${k}"]` : `#g-kind [data-kind="${k}"]`).click();
  const read = () => ({ h: box.getBoundingClientRect().height, f: follow.getBoundingClientRect().top });
  const frames = [read()];
  pick(kind);
  const t0 = performance.now(); let turned = false;
  while (performance.now() - t0 < 600) {
    await new Promise(requestAnimationFrame); frames.push(read());
    if (again && !turned && performance.now() - t0 > again) { turned = true; pick(kind === 'focus' ? 'ruler' : 'focus'); }
  }
  return frames;
}, [kind, dock, again]);
const verdict = (fr) => {
  const hs = fr.map((x) => x.h), a = hs[0], b = hs.at(-1), step = Math.max(...hs.slice(1).map((h, i) => Math.abs(h - hs[i]))), fs = fr.map((x) => x.f);
  const between = new Set(hs.filter((h) => Math.abs(h - a) > 1 && Math.abs(h - b) > 1).map((h) => h.toFixed(1))).size;
  const over = Math.max(0, Math.min(a, b) - Math.min(...hs), Math.max(...hs) - Math.max(a, b));
  return { from: Math.round(a), to: Math.round(b), between, step: Math.round(step), over: Math.round(over), fstep: Math.round(Math.max(...fs.slice(1).map((h, i) => Math.abs(h - fs[i])))) };
};
const glides = (v) => v.from !== v.to && v.between >= 4 && v.over <= 1;

await send({ type: 'lucid:open' }); await wait(700);
const D = (fn, a) => page.evaluate(([fn, a]) => new Function('r', 'a', `return (${fn})(r, a)`)(document.getElementById('lucid-dock-host').shadowRoot, a), [fn.toString(), a]);
await D((r) => r.querySelector('[data-dock="ruler"]').click()); await wait(1300);
await page.mouse.move(715, 372, { steps: 3 }); await wait(500);
await page.screenshot({ path: path.join(out, 'line.png') });
let v = verdict(await record(page, 'focus', true)); check(glides(v), `Reader View: Tinted line to Focus window glides (${JSON.stringify(v)})`);
await page.mouse.move(640, 388, { steps: 3 }); await wait(500);
await page.screenshot({ path: path.join(out, 'focus.png') });
v = verdict(await record(page, 'ruler', true)); check(glides(v), `Reader View: and back (${JSON.stringify(v)})`);
let fr = await record(page, 'focus', true, 90); v = verdict(fr);
check(Math.abs(v.from - v.to) <= 1 && v.step < 30, `turned round half-way it goes back without a jump (${JSON.stringify(v)})`);
await D((r) => r.querySelector('.cp-any').click()); await wait(500);
await page.screenshot({ path: path.join(out, 'any-color.png') });
const fit = await D((r) => { const x = r.querySelector('.menu'); return [x.scrollWidth, x.clientWidth]; });
check(fit[0] <= fit[1], `nothing sticks out sideways (${fit})`);
// Tab reaches the colors while none of the ready-made tints is chosen.
await D((r) => r.querySelector('[data-ctl="lg-height"] [role=slider]').focus());
await page.keyboard.press('Tab');
const on = await D((r) => r.activeElement.closest('[data-ctl]')?.dataset.ctl); check(on === 'lg-color', `Tab goes from Height to the colors (${on})`);
await page.keyboard.press('Tab'); const on2 = await D((r) => r.activeElement.className); check(/cp-any/.test(on2), `then to Any color (${on2})`);
await D((r) => r.querySelector('.swatches input[value="yellow"]').click()); await wait(400);

// Reduced motion: at once.
await page.emulateMedia({ reducedMotion: 'reduce' }); await wait(200);
v = verdict(await record(page, 'focus', true)); check(v.from !== v.to && v.between === 0, `reduced motion: changes at once (${JSON.stringify(v)})`);
await page.emulateMedia({ reducedMotion: 'no-preference' });
await page.keyboard.press('Escape'); await wait(300);
await page.screenshot({ path: path.join(out, 'off-button-dimmed.png') });
await page.setViewportSize({ width: 480, height: 700 }); await wait(500);
await page.screenshot({ path: path.join(out, 'narrow.png') });
await page.setViewportSize({ width: 1440, height: 760 });
await page.emulateMedia({ colorScheme: 'dark' }); await wait(300);
await D((r) => r.querySelector('[data-dock="ruler"]').click()); await wait(400);
await D((r) => r.querySelector('.menu .seg input[value="ruler"]').click()); await wait(400);
await page.screenshot({ path: path.join(out, 'system-dark.png') });
await page.emulateMedia({ colorScheme: 'light' });
await send({ type: 'lucid:close' }); await wait(500);

// The floating toolbar's panel, on the page itself (placed beside the toolbar).
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.pageToolbar = true; await chrome.storage.local.set({ settings }); });
await send({ type: 'lucid:dock', on: true }); await wait(700);
await D((r) => r.querySelector('.dot')?.click()); await wait(300);
await D((r) => r.querySelector('[data-more="ruler"]').click()); await wait(500);
v = verdict(await record(page, 'focus', true)); check(glides(v), `floating toolbar: the panel glides (${JSON.stringify(v)})`);
await page.screenshot({ path: path.join(out, 'toolbar.png') });

// The popup.
const id = new URL(sw.url()).host;
const tab = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((x) => x.url === u).id, url);
const pp = await ctx.newPage(); pp.on('pageerror', (e) => errors.push(String(e)));
await pp.setViewportSize({ width: 360, height: 900 });
await pp.goto(`chrome-extension://${id}/popup.html?tab=${tab}`); await pp.waitForTimeout(700);
if (!(await pp.isChecked('#guide'))) { await pp.click('label[for="guide"]'); await pp.waitForTimeout(600); }
await pp.screenshot({ path: path.join(out, 'popup-focus.png') });
const hintBox = () => pp.$eval('#g-hint', (e) => { const r = document.createRange(); r.selectNodeContents(e); return { h: e.offsetHeight, spare: Math.round(e.clientWidth - r.getBoundingClientRect().width) }; });
const hintFocus = await hintBox();
v = verdict(await record(pp, 'ruler', false)); check(glides(v), `popup: Focus window to Tinted line glides (${JSON.stringify(v)})`);
v = verdict(await record(pp, 'focus', false)); check(glides(v), `popup: and back (${JSON.stringify(v)})`);
await pp.click('#g-kind [data-kind="ruler"]'); await pp.waitForTimeout(400);
const hintLine = await hintBox();
check(hintFocus.h === 17 && hintLine.h === 17 && hintFocus.spare >= 4 && hintLine.spare >= 4, `popup: each mode's description is one line, the same height (${JSON.stringify({ hintFocus, hintLine })})`);
await pp.click('.cp-any'); await pp.waitForTimeout(400);
await pp.screenshot({ path: path.join(out, 'popup-line.png'), fullPage: true });
check(!errors.length, `no errors (${errors.join('; ')})`);
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
