// Reader View's toolbar: the order, bare icons of one size and line, evenly spaced, next to the player's box; the theme's accent under the pointer and as a
// square behind the one whose panel is open, the keyboard's ring, in every theme and with the Focus window. Screenshots in test-results/toolbar.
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
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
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
  // The line under the bar: not at the top, only once the article is scrolled under it.
  const line = () => dock.locator('.dock').evaluate((e) => +getComputedStyle(e, '::after').opacity);
  const scroll = async (y) => { await page.evaluate((y) => { document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller').scrollTop = y; }, y); };
  const lineTop = await line(); await scroll(300); await page.waitForTimeout(100); const lineMid = await line(); await page.waitForTimeout(400);
  const lineDown = await line(); await page.screenshot({ path: path.join(out, 'line-scrolled.png') });
  await scroll(0); await page.waitForTimeout(500);
  check(lineTop === 0 && lineMid > 0 && lineMid < 1 && lineDown === 1 && (await line()) === 0, `the line under the bar fades in once you scroll, and out at the top (${lineTop}, ${lineMid.toFixed(2)}, ${lineDown}, ${await line()})`);
  await page.screenshot({ path: path.join(out, 'line-top.png') });
  // What's drawn, not the buttons around it: size, line and the space between one icon and the next.
  const drawn = await dock.locator('.items > button').evaluateAll((all) => all.map((b) => {
    const v = b.querySelector('svg'), k = v.getBoundingClientRect().width / 24, o = v.getBoundingClientRect(); let l = 99, r = 0, t = 99, m = 0;
    for (const p of v.querySelectorAll('path, circle, rect, line')) { const g = p.getBBox(); l = Math.min(l, g.x); r = Math.max(r, g.x + g.width); t = Math.min(t, g.y); m = Math.max(m, g.y + g.height); }
    const cs = [...v.querySelectorAll('[stroke]')].map((p) => `${getComputedStyle(p).strokeWidth} ${getComputedStyle(p).vectorEffect}`);
    return { k: b.dataset.dock, size: +(Math.max(r - l, m - t) * k).toFixed(1), l: o.left + l * k, r: o.left + r * k, mid: b.getBoundingClientRect().left + 18, line: [...new Set(cs)].join() };
  }));
  check((await dock.locator('.items > button, .player').evaluateAll((all) => [...new Set(all.map((b) => getComputedStyle(b).borderRadius))].join())) === '16px', 'the hover shape is a rounded square, like the player');
  const playerLine = await dock.locator('.player svg [stroke]').evaluateAll((all) => [...new Set(all.map((p) => getComputedStyle(p).strokeWidth))].join());
  const sizes = drawn.filter((d) => d.k !== 'hide').map((d) => d.size);
  check(Math.max(...sizes) - Math.min(...sizes) <= 1.2, `the icons are drawn the same size (${drawn.map((d) => `${d.k} ${d.size}`).join(', ')})`);
  check(new Set(drawn.map((d) => d.line)).size === 1 && drawn[0].line === '1.5px non-scaling-stroke' && playerLine === '1.5px', `one line thickness, the player included (${drawn[0].line}, ${playerLine})`);
  check(drawn.slice(1).every((d, i) => d.mid - drawn[i].mid === 40), `evenly spaced (${drawn.slice(1).map((d, i) => d.mid - drawn[i].mid)})`);
  const dots = await dock.locator('[data-dock="listen-more"] svg').evaluate((v) => Math.max(...[...v.querySelectorAll('path, circle')].map((p) => p.getBoundingClientRect().right)));
  const first = drawn[0].l - dots, between = drawn.slice(1).map((d, i) => d.l - drawn[i].r);
  check(Math.abs(first - between.reduce((x, y) => x + y) / between.length) <= 2, `the player's last icon is as far from the first tool as the tools are from each other (${first.toFixed(1)}; ${between.map((x) => x.toFixed(1))})`);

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
    check(flat && ok.box === 0 && ok.icon >= 4.4 && ok.tint >= 6 && ok.hoverIcon >= 4.4, `${name}: no box, a readable icon, an accent under the pointer (${JSON.stringify(ok)})`);
    const player = (await dock.locator('.player').evaluate((e) => getComputedStyle(e).backgroundColor)).match(/\d+/g).map(Number);
    if (name === 'light') check(player.join() === '224,231,255' && hover.join() === '224,231,255' && hoverFg.join() === '79,70,229', `a white page has Lucid's lavender and indigo (${player} | ${hover} | ${hoverFg})`);
    if (['sepia', 'yellow', 'lowlight', 'lowdark', 'custom-faint'].includes(name)) check(player[0] > player[2] && hover[0] > hover[2] && hoverFg[0] > hoverFg[2], `${name}: a warm page keeps a warm player and hover, no purple (${player} | ${hover} | ${hoverFg})`);
    if (name === 'custom-mint') check(player[1] > player[0] && hover[1] > hover[2], `${name}: a green player and hover (${player} | ${hover})`);
    return plain;
  };
  for (const t of ['light', 'dark', 'sepia', 'yellow', 'blue', 'contrast', 'lowlight', 'lowdark']) await look(t, () => set({ appearance: { theme: t, custom: [] } }));
  // Customize colors: usual ones, then a middle gray, hard-to-read text and Lucid's own indigo.
  for (const [n, bg, fg] of [['mint', '#d9f2e6', '#12372a'], ['navy', '#14213d', '#f1f5f9'], ['gray', '#7d7d7d', '#111111'], ['faint', '#fbe9d0', '#d9b48a'], ['indigo', '#4f46e5', '#ffffff']])
    await look(`custom-${n}`, () => set({ appearance: { theme: 'draft', custom: [], draft: { bg, fg, accent: '#4f46e5' } } }));
  await set({ appearance: { theme: 'light', custom: [] } });
  await tool('aa').click(); await page.mouse.move(500, 700); await page.waitForTimeout(400);
  // Its panel is open: a square of the accent. Only running (the guide): the color alone.
  const css = (k) => tool(k).evaluate((e) => { const c = getComputedStyle(e); return { bg: c.backgroundColor, fg: c.color, accent: c.getPropertyValue('--t-accent').trim(), dot: getComputedStyle(e, '::after').content }; });
  const rgb = (x) => (x.startsWith('#') ? [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16)) : x.match(/[\d.]+/g).slice(0, 3).map(Number));
  const square = async (k) => { const c = await css(k); return rgb(c.bg).join() === rgb(c.accent).join() && c.bg !== 'rgba(0, 0, 0, 0)' && ratio(rgb(c.fg), rgb(c.bg)) >= 4.4 && c.dot === 'none'; };
  const running = async (k) => { const c = await css(k); return c.bg === 'rgba(0, 0, 0, 0)' && rgb(c.fg).join() === rgb(c.accent).join(); };
  check(await square('aa') && !(await square('settings')), 'the icon whose panel is open sits on an accent square');
  await page.screenshot({ path: path.join(out, 'on.png'), clip: { x: 0, y: 0, width: 1280, height: 110 } });
  // Every theme and custom color, and stronger than the hover.
  for (const [n, a] of [...['dark', 'sepia', 'yellow', 'blue', 'contrast', 'lowlight', 'lowdark'].map((t) => [t, { theme: t, custom: [] }]), ...[['mint', '#d9f2e6', '#12372a'], ['navy', '#14213d', '#f1f5f9'], ['gray', '#7d7d7d', '#111111'], ['faint', '#fbe9d0', '#d9b48a'], ['indigo', '#4f46e5', '#ffffff']].map(([n, bg, fg]) => [n, { theme: 'draft', custom: [], draft: { bg, fg, accent: '#4f46e5' } }])]) {
    await set({ appearance: a }); await page.waitForTimeout(200); await tool('settings').hover(); await page.waitForTimeout(250);
    const bar = await barPx(), open = await px('aa'), hover = await px('settings');
    await page.screenshot({ path: path.join(out, `open-${n}.png`), clip: { x: 0, y: 0, width: 1280, height: 52 } });
    check(await square('aa') && far(open, hover) >= 40 && ratio(open, bar) >= 4.4, `${n}: the open one stands apart from the page and from a hover (${bar} | hover ${hover} | open ${open})`);
    await page.mouse.move(500, 700);
  }
  await set({ appearance: { theme: 'light', custom: [] } });
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  check(!(await square('aa')), 'closing the panel takes the square away');
  for (const k of ['settings', 'notes', 'ruler']) {
    await tool(k).click(); await page.mouse.move(500, 700); await page.waitForTimeout(500); const yes = await square(k);
    await page.screenshot({ path: path.join(out, `open-${k}.png`), clip: { x: 0, y: 0, width: 1280, height: 110 } });
    if (k === 'notes') await tool(k).click(); else await page.keyboard.press('Escape');
    await page.mouse.move(500, 700); await page.waitForTimeout(400);
    await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.activeElement?.blur()); await page.waitForTimeout(250);
    check(yes && !(await square(k)) && (k !== 'ruler' || await running(k)), `${k}: a square while its panel is open, ${k === 'ruler' ? 'just the color while the guide is on' : 'gone after'}`);
  }
  await tool('settings').click(); await page.mouse.move(300, 700); await page.waitForTimeout(900);
  const all = await square('settings');
  await page.screenshot({ path: path.join(out, 'open-all-settings.png') });
  await dock.locator('[aria-label="Close settings"]').click(); await page.mouse.move(300, 700); await page.waitForTimeout(400);
  check(all && !(await square('settings')), 'the gear keeps its square while Settings is open');
  await dock.locator('[data-dock="listen-more"]').click(); await page.mouse.move(500, 700); await page.waitForTimeout(400);
  check(await dock.locator('[data-dock="listen-more"]').evaluate((e) => getComputedStyle(e).backgroundColor) === 'rgb(79, 70, 229)', "the player's \u22ef too");
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await tool('print').focus(); await page.keyboard.press('Tab'); await page.waitForTimeout(200);
  const ring = await tool('fullscreen').evaluate((e) => { const c = getComputedStyle(e); return [e.matches(':focus-visible'), c.outlineStyle, c.outlineWidth]; });
  await page.screenshot({ path: path.join(out, 'keyboard.png'), clip: { x: 0, y: 0, width: 1280, height: 110 } });
  check(ring.join() === 'true,solid,2px', `the keyboard's ring shows (${ring})`);
  await tool('ruler').click(); await page.waitForTimeout(500);
  await dock.locator('.menu .seg label').nth(1).click(); await page.waitForTimeout(500); await page.keyboard.press('Escape');
  await look('focus-window');
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.activeElement?.blur()); await page.waitForTimeout(250);
  check(await running('ruler'), 'Focus window: Reading guide shows it is on');
  const dimTo = (dimness) => async () => { const o = (await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings)); await set({ settings: { ...o, ruler: { ...o.ruler, dimness } } }); };
  for (const d of [10, 20, 30, 40, 50]) await look(`focus-window-${d}`, dimTo(d));
  await dimTo(70)();
  await look('focus-window-dark', () => set({ appearance: { theme: 'dark', custom: [] } }));
  for (const w of [700, 560, 480, 420, 360]) {
    await page.setViewportSize({ width: w, height: 860 }); await page.waitForTimeout(450);
    const r = await row(), over = r.slice(1).some((x, i) => x.l < r[i].r);
    if (w === 360) { await tool('more').click(); await page.mouse.move(200, 700); await page.waitForTimeout(350); const yes = await square('more'); await page.keyboard.press('Escape'); await page.mouse.move(200, 700); await page.waitForTimeout(350); check(yes && !(await css('more')).bg.startsWith('rgb('), 'More tools gets the square while its menu is open'); }
    await page.screenshot({ path: path.join(out, `narrow-${w}.png`), clip: { x: 0, y: 0, width: w, height: 60 } });
    const g = new Set(r.slice(1).map((x, i) => x.l - r[i].r)); check(!over && g.size === 1 && r[0].l >= 0 && r.at(-1).r <= w, `${w}px: everything fits, evenly (${[...g]}px; ${r.map((x) => x.k).join()}; ${r[0].l} to ${r.at(-1).r})`);
  }
  check(errors.length === 0, `no errors on the page (${errors.join(' | ')})`);
} catch (e) { check(false, String(e)); }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
