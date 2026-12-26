// Remove distractions (user, 2026-12-24): from Appearance, click sections of the article to take them out; Undo,
// Bring all back; the keyboard; what's left out of the outline, read aloud and print. Pictures in test-results/remove-sections.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/remove-sections'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const words = (n) => Array.from({ length: n }, (_, i) => ['reading', 'on', 'the', 'web', 'is', 'calmer', 'without', 'clutter'][i % 8]).join(' ');
const p = (id, n = 45) => `<p id="${id}">${id} ${words(n)}.</p>`;
const pic = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='240'%3E%3Crect width='600' height='240' fill='%2399b'/%3E%3C/svg%3E";
const html = `<!doctype html><html lang="en"><head><title>Bridges</title></head><body><article><h1>Bridges</h1>${p('one')}
<h2 id="hA">First part</h2>${p('two')}<ul id="list"><li>Related: ${words(8)}</li><li>Related: ${words(8)}</li></ul>${p('three')}
<figure id="fig"><img src="${pic}" width="600" height="240" alt="A bridge"><figcaption>A bridge at dusk</figcaption></figure>
<p id="linked">linked <a id="lnk" href="https://example.com/">a link</a> ${words(30)}. See <a id="toB" href="#hB">the second part</a>.</p>
<h2 id="hB">Second part</h2>${p('four')}<table id="tab"><tr><th>Span</th><th>Year</th></tr><tr><td>120</td><td>1900</td></tr></table>${p('five')}${p('six')}${p('last')}</article></body></html>`;
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(html); }).listen(0);
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0; const check = (c, t) => { console.log(`${c ? 'PASS' : 'FAIL'} ${t}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const page = await ctx.newPage(); await page.goto(`http://localhost:${server.address().port}/a-bridge-story`);
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const send = async (msg) => { await sw.evaluate(async (m) => { const t = (await chrome.tabs.query({})).find((x) => x.url.startsWith('http://localhost')); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, msg); await page.waitForTimeout(600); };
  await send({ type: 'lucid:open' });
  const R = page.locator('#lucid-reader-host'), D = page.locator('#lucid-dock-host');
  const at = (id) => R.locator(`.lucid-body #${id}`), bar = R.locator('.lucid-remove-bar');
  const start = async () => { await D.locator('[data-dock="aa"]').click(); await page.waitForTimeout(350); await R.locator('[data-k="remove"]').click(); await page.waitForTimeout(350); };
  const gone = (id) => at(id).evaluate((e) => !e.getClientRects().length);
  const outlined = () => R.evaluate((h) => [...h.shadowRoot.querySelectorAll('.lucid-remove-at')].map((e) => e.id || e.tagName).join());
  const settle = () => page.waitForTimeout(950);
  const order = await D.locator('.items > [data-dock]').evaluateAll((l) => l.map((x) => x.dataset.dock));
  check(!order.includes('remove'), 'no icon of its own on the toolbar (user, 2026-12-24)');
  await D.locator('[data-dock="aa"]').click(); await page.waitForTimeout(350);
  await R.locator('.lucid-ap-content').scrollIntoViewIfNeeded(); await R.locator('.lucid-appearance').screenshot({ path: `${out}/row.png` });
  await R.locator('[data-k="remove"]').click(); await page.waitForTimeout(350);
  check(await R.locator('.lucid-appearance').isHidden() && /Click a section to remove it/.test(await bar.textContent()) && await bar.locator('button:visible').allTextContents().then((x) => x.join()) === 'Done', 'Appearance closes, and a bar says what to do');
  // Pointing
  const hover = async (sel) => { await R.locator(`.lucid-body ${sel}`).hover(); return outlined(); };
  const got = [await hover('#two'), await hover('#list li:last-child'), await hover('#hA'), await hover('#three')];
  check(got.join('|') === 'two|list|hA|three', `pointing outlines one section; a list goes whole (${got.join('|')})`);
  await page.screenshot({ path: `${out}/pointing.png` });
  // The frame: red, nothing inside it, and clear on every theme's page, custom ones too (user, 2026-12-24).
  const custom = [['#cc0000', '#ffffff'], ['#808080', '#000000'], ['#0b3d2e', '#f0fff0'], ['#ffd6d6', '#2b0a0a'], ['#e11d48', '#ffffff']].map(([bg, fg], i) => ({ id: `c${i}`, name: `C${i}`, bg, fg, accent: '#4f46e5' }));
  const frames = [];
  for (const theme of ['light', 'dark', 'sepia', 'yellow', 'blue', 'contrast', 'lowlight', 'lowdark', ...custom.map((c) => c.id)]) {
    await sw.evaluate((appearance) => chrome.storage.local.set({ appearance }), { theme, custom }); await page.waitForTimeout(900); await page.mouse.move(5, 400); await hover('#three');
    frames.push(await at('three').evaluate((e, theme) => {
      const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const cs = getComputedStyle(e), bg = getComputedStyle(e.closest('.lucid-scroller')).backgroundColor, [x, y] = [lum(cs.outlineColor), lum(bg)].sort((m, n) => n - m);
      const [r, g, b] = cs.outlineColor.match(/\d+/g).map(Number);
      return { theme, bg, ratio: +((x + 0.05) / (y + 0.05)).toFixed(2), red: r > g * 1.1 && r > b * 1.1, only: cs.outlineStyle === 'dashed' && cs.backgroundColor === 'rgba(0, 0, 0, 0)' && cs.boxShadow === 'none' };
    }, theme));
    await page.screenshot({ path: `${out}/frame-${theme}.png`, clip: { x: 260, y: 560, width: 760, height: 250 } });
  }
  check(new Set(frames.map((f) => f.bg)).size === frames.length && frames.every((f) => f.red && f.only && f.ratio >= (f.theme[0] === 'c' && f.theme.length === 2 ? 3 : 4.5)), `only a red frame, clear on every theme (${frames.map((f) => `${f.theme} ${f.ratio}${f.red && f.only ? '' : ' BAD'}`).join(', ')})`);
  await sw.evaluate(() => chrome.storage.local.set({ appearance: { theme: 'default', custom: [] } })); await page.waitForTimeout(900);
  const cap = await hover('#fig figcaption'); check(cap === 'fig', `a picture goes with its caption (${cap})`);
  await R.evaluate((h) => { h.shadowRoot.querySelector('.lucid-scroller').scrollTop = 0; });
  // Removing: frames
  await at('three').scrollIntoViewIfNeeded(); await at('two').hover();
  const y0 = await at('three').evaluate((e) => e.getBoundingClientRect().top);
  await at('list').click({ position: { x: 40, y: 10 } });
  await page.waitForTimeout(160); await page.screenshot({ path: `${out}/sweep-1.png` });
  await page.waitForTimeout(60); await page.screenshot({ path: `${out}/sweep-2.png` });
  const held = await R.evaluate(async (h) => { const s = h.shadowRoot, n = s.querySelector('#three'); for (let i = 0; i < 200; i++) { const a = n.getAnimations()[0]; if (a) { a.pause(); a.currentTime = 0; const t0 = n.getBoundingClientRect().top; const d = a.effect.getComputedTiming().duration; a.currentTime = d - 0.01; const t1 = n.getBoundingClientRect().top; a.finish(); return [t0, t1, n.getBoundingClientRect().top]; } await new Promise(requestAnimationFrame); } return null; });
  check(held && Math.abs(held[0] - y0) < 1.5 && Math.abs(held[1] - held[2]) < 1.5 && held[2] < y0 - 40, `the text below starts where it was and glides to its new place, no jump (${y0} ${held})`);
  await settle();
  check(await gone('list') && await R.locator('.lucid-dust').count() === 0 && /1 section removed/.test(await bar.textContent()), 'the section is gone, its dust too, and the bar counts it');
  // Links don't open, pictures don't zoom
  const pages = ctx.pages().length; await at('lnk').click(); await settle(); await at('fig').locator('img').click(); await settle();
  check(ctx.pages().length === pages && await R.locator('.lucid-lightbox').count() === 0 && await gone('linked') && await gone('fig'), 'clicking a link or a picture removes its section instead of opening it');
  await page.screenshot({ path: `${out}/removed.png` });
  check((await bar.locator('button:visible').allTextContents()).join() === 'Undo,Bring all back,Done', 'Undo and Bring all back appear');
  // Coming back: the section fades in, and nothing colors its background (user, 2026-12-24).
  const back = async (button, id) => {
    await bar.getByText(button).click();
    return at(id).evaluate(async (e) => { const o = []; let clean = true; for (let i = 0; i < 40; i++) { const c = getComputedStyle(e); o.push(+c.opacity); clean &&= c.backgroundColor === 'rgba(0, 0, 0, 0)' && c.boxShadow === 'none' && c.maskImage === 'none' && !e.className.includes('flash'); await new Promise((r) => setTimeout(r, 15)); } return clean && o[0] < 0.5 && o.at(-1) === 1 && o.every((x, i) => !i || x >= o[i - 1]); });
  };
  const fades = [await back('Undo', 'fig')]; await settle(); check(!(await gone('fig')) && await gone('linked'), 'Undo returns the last one');
  await at('fig').click(); await settle(); fades.push(await back('Bring all back', 'linked')); await settle();
  check(fades.every(Boolean), `Undo and Bring all back only fade sections in, with no color behind them (${fades})`);
  await at('list').click(); await settle(); await at('linked').click(); await settle();
  await page.keyboard.press('Control+z'); await settle(); check(!(await gone('linked')) && await gone('list'), 'so does Ctrl+Z');
  const y1 = await at('three').evaluate((e) => { const b = e.previousElementSibling.previousElementSibling; return e.getBoundingClientRect().top - b.getBoundingClientRect().top; });
  await bar.getByText('Undo').click(); await settle();
  const last = await R.evaluate((h) => { const t = (i) => h.shadowRoot.querySelector(i).getBoundingClientRect(); return [t('#three').top - t('#list').bottom, t('#list').top - t('#two').bottom, h.shadowRoot.querySelector('#three').style.marginTop]; });
  check(!(await gone('list')) && last[0] > 5 && last[1] > 5 && last[2] === '' && y1 > 0 && await bar.getByText('Undo').isHidden(), `everything is back in place (${last})`);
  // Quick clicks, and undo in the middle of a sweep
  await at('two').click(); await at('hA').click(); await page.keyboard.press('Control+z'); await settle();
  check(await gone('two') && !(await gone('hA')) && await at('hA').evaluate((e) => getComputedStyle(e).opacity === '1' && getComputedStyle(e).maskImage === 'none'), 'undoing mid-sweep leaves the section whole');
  await bar.getByText('Undo').click(); await settle();
  // Keyboard
  await R.evaluate((h) => { h.shadowRoot.querySelector('.lucid-scroller').scrollTop = 0; }); await page.mouse.move(5, 400);
  await page.keyboard.press('ArrowDown'); const k1 = await outlined(); await page.keyboard.press('ArrowDown'); const k2 = await outlined(); const said = await bar.textContent();
  await page.keyboard.press('Delete'); await settle(); const k3 = await outlined();
  check(k1 === 'one' && k2 === 'hA' && /Press Delete to remove “First part”/.test(said) && await gone('hA') && k3 === 'two', `arrows and Delete (${k1} ${k2} ${k3}; ${said})`);
  // After Done
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  check(await bar.count() === 0 && await R.count() === 1 && await gone('hA') && await outlined() === '', 'Esc ends it, not Reader View; what was removed stays out');
  const outline = async () => { await page.keyboard.press('Alt+Shift+O'); await page.waitForTimeout(500); const l = await R.locator('.lucid-map li:visible').allTextContents(); await page.keyboard.press('Alt+Shift+O'); await page.waitForTimeout(400); return l.join('|'); };
  check(await outline() === 'Bridges|Second part', `a removed heading leaves the outline (${await outline()})`);
  await page.keyboard.press('Alt+Shift+X'); await page.waitForTimeout(300); await at('hB').click(); await settle(); await at('four').click(); await settle(); await bar.getByText('Done').click(); await page.waitForTimeout(300);
  await page.emulateMedia({ media: 'print' }); check(await gone('four') && !(await gone('five')), "they're not on paper either"); await page.emulateMedia({ media: 'screen' });
  await at('toB').click(); await settle(); check(!(await gone('hB')) && await gone('four'), 'a link in the article to a removed part brings that part back');
  await D.locator('[data-dock="aa"]').click(); await page.waitForTimeout(350); check(/2 removed/.test(await R.locator('[data-k="remove"]').textContent()), 'Appearance says how many are out');
  await R.locator('[data-k="remove"]').click(); await page.waitForTimeout(350); await bar.getByText('Bring all back').click(); await settle();
  check(!(await gone('hA')) && !(await gone('four')), 'Bring all back');
  // Dark, narrow, reduced motion
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, motion: 'reduce' } }); }); await page.waitForTimeout(400);
  await at('one').click(); await page.waitForTimeout(20); const dust = await R.locator('.lucid-dust').count(); await page.waitForTimeout(400);
  check(dust === 0 && await gone('one'), 'with Reduce motion it only fades');
  await page.emulateMedia({ colorScheme: 'dark' }); await page.setViewportSize({ width: 390, height: 760 }); await at('two').click(); await page.waitForTimeout(400); await page.mouse.move(150, 420); await page.waitForTimeout(300); await page.screenshot({ path: `${out}/narrow-dark.png` });
  check(await bar.evaluate((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), 'the bar fits a narrow window');
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.waitForTimeout(400); await send({ type: 'lucid:open' });
  check(!(await gone('one')) && !(await gone('two')), 'closing and opening Reader View starts whole again');
  check(errors.length === 0, `no errors (${errors.join(' | ')})`);
} catch (e) { check(false, String(e).slice(0, 600)); }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
