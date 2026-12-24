// Reader View's toolbar: the order, lavender boxes on white and the theme's own tint elsewhere, an equal gap apart, a stronger tint under the pointer, the fill on a
// tool that's on, the keyboard's ring, in every theme and with the Focus window. Screenshots in test-results/toolbar.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/toolbar'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync('dist', dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>']; manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  const page = await ctx.newPage(); await page.goto(url);
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const send = async (msg) => { await sw.evaluate(async (m) => { const t = (await chrome.tabs.query({})).find((x) => x.url.startsWith('http://localhost')); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, msg); await page.waitForTimeout(500); };
  const dock = page.locator('#lucid-dock-host'), tool = (k) => dock.locator(`.items > [data-dock="${k}"]`);
  const set = async (o) => { await sw.evaluate((o) => chrome.storage.local.set(o), o); await page.waitForTimeout(450); };
  await set({ highlights: { [url]: [{ id: 'a', quote: 'Paragraph 1. Reading on', prefix: '', at: 1 }] } });
  await send({ type: 'lucid:open' });
  const row = () => dock.locator('.items').evaluate((e) => [...e.children].filter((x) => getComputedStyle(x).display !== 'none').map((x) => { const r = x.getBoundingClientRect(); return { k: x.dataset.dock ?? 'line', l: Math.round(r.left), r: Math.round(r.right), h: r.height }; }));
  const a = await row();
  check(a.map((x) => x.k).join() === 'listen,aa,ruler,notes,print,fullscreen,settings,hide', `the order (${a.map((x) => x.k).join()})`);
  const gaps = a.slice(1).map((x, i) => x.l - a[i].r);
  check(gaps.join() === '12,12,12,12,12,12,12' && a.at(-1).r === 1264 && a.filter((x) => !/listen|line/.test(x.k)).every((x) => x.r - x.l === 36 && x.h === 36), `one gap between everything, each button 36px (${gaps})`);

  const lum = (c) => { const f = c.map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
  const ratio = (x, y) => { const [p, q] = [lum(x), lum(y)].sort((m, n) => n - m); return (p + .05) / (q + .05); };
  const px = async (k) => { const b = await tool(k).boundingBox(); const png = (await page.screenshot({ clip: { x: b.x, y: b.y, width: 36, height: 36 } })).toString('base64');
    return sw.evaluate(async (b64) => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()); const c = new OffscreenCanvas(36, 36).getContext('2d'); c.drawImage(i, 0, 0); return [...c.getImageData(18, 5, 1, 1).data].slice(0, 3); }, png); };
  const barPx = async () => { const png = (await page.screenshot({ clip: { x: 400, y: 26, width: 1, height: 1 } })).toString('base64'); return sw.evaluate(async (b64) => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()); const c = new OffscreenCanvas(1, 1).getContext('2d'); c.drawImage(i, 0, 0); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); }, png); };
  const ink = (k) => tool(k).evaluate((e) => getComputedStyle(e).color.match(/[\d.]+/g).slice(0, 3).map(Number));
  const far = (x, y) => Math.max(...x.map((v, i) => Math.abs(v - y[i])));
  const look = async (name, act = () => {}) => {
    await act(); await page.mouse.move(500, 600); await page.waitForTimeout(350);
    const plain = await px('settings'), bar = await barPx(), flat = await dock.locator('.items > button').evaluateAll((b) => b.every((e) => getComputedStyle(e).boxShadow === 'none')), fg = await ink('settings');
    await tool('settings').hover(); await page.waitForTimeout(300);
    const hover = await px('settings'), hoverFg = await ink('settings');
    await page.screenshot({ path: path.join(out, `${name}.png`), clip: { x: 0, y: 0, width: 1280, height: 110 } });
    await page.mouse.move(500, 600); await page.waitForTimeout(150);
    const ok = { box: far(plain, bar), icon: +ratio(fg, plain).toFixed(1), tint: far(hover, plain), hoverIcon: +ratio(hoverFg, hover).toFixed(1) };
    // (Icons need 3:1; 4.5 is for text.)
    check(flat && ok.box >= 5 && ok.icon >= 4.4 && ok.tint >= 6 && ok.hoverIcon >= 4.4, `${name}: a flat box, a readable icon, a tint under the pointer (${JSON.stringify(ok)})`);
    if (name === 'light') check(plain.join() === '224,231,255' && hover.join() === '199,210,254' && fg.join() === '79,70,229', `a white page has Lucid's lavender and indigo (${plain} | ${hover} | ${fg})`);
    if (['sepia', 'yellow', 'lowlight', 'lowdark', 'custom-faint'].includes(name)) check(plain[0] > plain[2] && hover[0] > hover[2] + 10, `${name}: a warm page keeps warm boxes and hover, no purple (${plain} | ${hover})`);
    if (name === 'custom-mint') check(plain[1] > plain[0] && hover[1] > hover[2], `${name}: green boxes and hover (${plain} | ${hover})`);
    return plain;
  };
  for (const t of ['light', 'dark', 'sepia', 'yellow', 'blue', 'contrast', 'lowlight', 'lowdark']) await look(t, () => set({ appearance: { theme: t, custom: [] } }));
  // Customize colors: usual ones, then a middle gray, hard-to-read text and Lucid's own indigo.
  for (const [n, bg, fg] of [['mint', '#d9f2e6', '#12372a'], ['navy', '#14213d', '#f1f5f9'], ['gray', '#7d7d7d', '#111111'], ['faint', '#fbe9d0', '#d9b48a'], ['indigo', '#4f46e5', '#ffffff']])
    await look(`custom-${n}`, () => set({ appearance: { theme: 'draft', custom: [], draft: { bg, fg, accent: '#4f46e5' } } }));
  await set({ appearance: { theme: 'light', custom: [] } });
  await tool('aa').click(); await page.mouse.move(500, 700); await page.waitForTimeout(400);
  check(far(await px('aa'), await px('settings')) >= 15, 'a tool that is on keeps a soft fill');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await tool('print').focus(); await page.keyboard.press('Tab'); await page.waitForTimeout(200);
  const ring = await tool('fullscreen').evaluate((e) => { const c = getComputedStyle(e); return [e.matches(':focus-visible'), c.outlineStyle, c.outlineWidth]; });
  await page.screenshot({ path: path.join(out, 'keyboard.png'), clip: { x: 0, y: 0, width: 1280, height: 110 } });
  check(ring.join() === 'true,solid,2px', `the keyboard's ring shows (${ring})`);
  await tool('ruler').click(); await page.waitForTimeout(500);
  await dock.locator('.menu .seg label').nth(1).click(); await page.waitForTimeout(500); await page.keyboard.press('Escape');
  await look('focus-window');
  check(far(await px('ruler'), await px('settings')) >= 15, 'Focus window: Reading guide shows it is on');
  const dimTo = (dimness) => async () => { const o = (await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings)); await set({ settings: { ...o, ruler: { ...o.ruler, dimness } } }); };
  for (const d of [10, 20, 30, 40, 50]) await look(`focus-window-${d}`, dimTo(d));
  await dimTo(70)();
  await look('focus-window-dark', () => set({ appearance: { theme: 'dark', custom: [] } }));
  for (const w of [700, 560, 480, 420, 360]) {
    await page.setViewportSize({ width: w, height: 860 }); await page.waitForTimeout(450);
    const r = await row(), over = r.slice(1).some((x, i) => x.l < r[i].r);
    await page.screenshot({ path: path.join(out, `narrow-${w}.png`), clip: { x: 0, y: 0, width: w, height: 60 } });
    const g = new Set(r.slice(1).map((x, i) => x.l - r[i].r)); check(!over && g.size === 1 && r[0].l >= 0 && r.at(-1).r <= w, `${w}px: everything fits, evenly (${[...g]}px; ${r.map((x) => x.k).join()}; ${r[0].l} to ${r.at(-1).r})`);
  }
  check(errors.length === 0, `no errors on the page (${errors.join(' | ')})`);
} catch (e) { check(false, String(e)); }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
