// Settings → Accessibility → Reading guide: the same rows and values as the guide's own panel, both ways
// and live on an open page; and the popup's Floating toolbar button, greyed out in Reader View.
// Usage: node tests/guide-settings.mjs [outDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || '/tmp/guide-settings'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, deviceScaleFactor: 2, viewport: { width: 1100, height: 900 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
const ext = `chrome-extension://${new URL(sw.url()).host}`;
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const page = await ctx.newPage(); await page.goto(url);
const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).filter((t) => t.url === u).pop().id, url);
const send = (msg) => sw.evaluate(async ([id, msg]) => chrome.tabs.sendMessage(id, msg), [tabId, msg]);
await sw.evaluate(async (id) => chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] }), tabId);
const stored = () => sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings?.ruler ?? {});
const band = () => page.evaluate(() => { const b = document.getElementById('lucid-ruler-host')?.shadowRoot.querySelector('.band'); return b && { h: b.style.height, w: b.style.width, bg: b.style.background, dim: b.classList.contains('dim') }; });

// The popup's Floating toolbar button.
const pop = await ctx.newPage();
const popup = async () => { await pop.goto(`${ext}/popup.html?tab=${tabId}`); await pop.waitForTimeout(600); return pop.evaluate(() => { const b = document.getElementById('toolbar'); return { off: b.getAttribute('aria-disabled'), pressed: b.getAttribute('aria-pressed'), label: b.getAttribute('aria-label'), dim: getComputedStyle(b.querySelector('svg')).opacity }; }); };
let b = await popup();
check(b.off === 'false' && b.dim === '1' && b.label === 'Floating toolbar', `popup on the page: the Floating toolbar button works (${JSON.stringify(b)})`);
await send({ type: 'lucid:open' }); await page.waitForTimeout(900);
b = await popup();
check(b.off === 'true' && b.dim === '0.4' && /not used in Reader View/.test(b.label), `popup in Reader View: it's greyed out and says why (${JSON.stringify(b)})`);
await pop.setViewportSize({ width: 360, height: 420 });
await pop.hover('#toolbar'); await pop.waitForTimeout(800);
const tip = await pop.evaluate(() => { const s = getComputedStyle(document.getElementById('toolbar'), '::after'), r = document.getElementById('toolbar').getBoundingClientRect(); return r.right - parseFloat(s.width); });
check(tip >= 0, `the reason fits inside the popup (starts at ${Math.round(tip)}px)`);
await pop.screenshot({ path: path.join(out, 'popup-reader.png') });
await pop.evaluate(() => document.getElementById('toolbar').click()); await pop.waitForTimeout(300);
check(await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings?.pageToolbar !== true), 'clicking it there does nothing');
await pop.click('#reader'); await pop.waitForTimeout(700);
check(await pop.getAttribute('#toolbar', 'aria-disabled') === 'false', 'leaving Reader View from the popup brings it back at once');
await send({ type: 'lucid:open' }); await page.waitForTimeout(700);
await pop.close();

// Settings, with a guide on in Reader View.
await send({ type: 'lucid:ruler', on: true });
await page.bringToFront(); await page.mouse.move(500, 400); await page.waitForTimeout(400);
const opt = await ctx.newPage(); await opt.goto(`${ext}/options.html?pane=a11y`); await opt.waitForTimeout(900);
const rows = () => opt.evaluate(() => [...document.querySelectorAll('#guide-card .setting')].filter((e) => !e.hidden).map((e) => (e.dataset.row === 'pick' ? 'picker' : e.querySelector('label, b').textContent)).join('|'));
check(await rows() === 'Guide type|Width|Height|Color|Tint strength|Follow cursor', `Tinted line's rows (${await rows()})`);
const val = (id) => opt.evaluate((i) => document.getElementById(i).value + ' ' + document.getElementById(`${i}-v`).textContent, id);
check(await val('gd-width') === '1000 Full' && await val('gd-height') === '32 32px' && await val('gd-strength') === '55 55%', 'they show the values in use');
await opt.locator('#pane-a11y').evaluate((e) => { e.scrollTop = 9999; });
await opt.screenshot({ path: path.join(out, 'tinted.png') });
const slide = (id, v) => opt.evaluate(([i, n]) => { const e = document.getElementById(i); e.value = n; e.dispatchEvent(new Event('input', { bubbles: true })); }, [id, String(v)]);
await slide('gd-height', 60); await slide('gd-width', 600); await opt.click('#gd-colors [data-tint="green"]'); await opt.waitForTimeout(500);
let r = await stored(), g = await band();
check(r.lineHeight === 60 && r.lineWidth === 600 && r.color === 'green', `quick changes in a row are all stored (${JSON.stringify(r)})`);
check(g?.h === '60px' && g.w === '600px' && /134, 220, 140/.test(g.bg), `the guide on the open page follows (${JSON.stringify(g)})`);
// Any color.
await opt.click('#gd-colors .cp-any'); await opt.waitForTimeout(500);
check(/Color\|picker/.test(await rows()), 'Any color opens the picker under the colors');
await opt.fill('#gd-pick .cp-code', '#ff8800'); await opt.waitForTimeout(400);
r = await stored(); g = await band();
check(r.color === '#ff8800' && /255, 136, 0/.test(g.bg), 'a typed color reaches the guide');
await opt.locator('#pane-a11y').evaluate((e) => { e.scrollTop = 9999; });
await opt.screenshot({ path: path.join(out, 'picker.png') });
// The other mode: its rows open and fold smoothly, with its own sizes.
const heights = await opt.evaluate(async () => { document.querySelector('#gd-kind [value="focus"]').click(); const hs = new Set(), el = document.querySelector('[data-row="dimming"]'), t = performance.now(); while (performance.now() - t < 450) { hs.add(Math.round(el.offsetHeight)); await new Promise(requestAnimationFrame); } return [...hs]; });
check(heights.length > 4, `switching modes glides (${heights.length} heights)`);
await opt.waitForTimeout(200);
check(await rows() === 'Guide type|Width|Height|Dimming|Follow cursor' && await val('gd-height') === '32 32px', `Focus window's rows and own size (${await rows()})`);
check((await band()).dim, 'the page dims');
await opt.click('#gd-follow'); await slide('gd-position', 25); await opt.waitForTimeout(500);
r = await stored();
check(/Follow cursor\|Position$/.test(await rows()) && r.mode === 'fixed' && r.position === 25, 'turning Follow cursor off shows Position, and it saves');
await opt.screenshot({ path: path.join(out, 'focus.png') });
// The guide's own panel has the same values, and changes there come back.
await page.bringToFront();
await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="ruler"]').click()); await page.waitForTimeout(500);
const inPanel = (fn, arg) => page.evaluate(([f, a]) => new Function('root', 'a', `return (${f})(root, a)`)(document.getElementById('lucid-dock-host').shadowRoot, a), [fn.toString(), arg]);
const text = await inPanel((root) => root.querySelector('.guide')?.innerText.replace(/\s+/g, ' '));
check(/25%/.test(text ?? ''), `the guide's own panel shows them (${text})`);
await opt.evaluate(() => { document.querySelector('#gd-kind [value="ruler"]').click(); }); await page.waitForTimeout(600);
const live = await inPanel((root) => root.querySelector('.guide')?.innerText.replace(/\s+/g, ' '));
check(/600px/.test(live ?? '') && /Tint strength/.test(live ?? ''), `an open panel follows a change in Settings (${live})`);
await inPanel((root) => [...root.querySelectorAll('.guide .sw')].at(3).click()); await page.waitForTimeout(500);
check((await stored()).color === 'pink' && await opt.getAttribute('#gd-colors [data-tint="pink"]', 'aria-pressed') === 'true' && !/picker/.test(await rows()), 'a color chosen in the panel shows in Settings');
// Dragging a slider never jumps back.
await opt.bringToFront();
const box = await opt.locator('#gd-height').boundingBox();
await opt.mouse.move(box.x + 20, box.y + 10); await opt.mouse.down();
let back = 0, last = 0;
for (let i = 0; i <= 40; i++) { await opt.mouse.move(box.x + 24 + i * 4, box.y + 10); await opt.waitForTimeout(12); const v = Number((await val('gd-height')).split(' ')[0]); if (v < last) back++; last = v; }
await opt.mouse.up(); await opt.waitForTimeout(400);
check(back === 0 && (await stored()).lineHeight === last, `dragging is steady and ends where it was let go (${last}, ${back} steps back, stored ${JSON.stringify(await stored())})`);
// Narrow window and dark.
await opt.setViewportSize({ width: 480, height: 800 }); await opt.emulateMedia({ colorScheme: 'dark' }); await opt.waitForTimeout(300);
check(await opt.evaluate(() => { const p = document.getElementById('pane-a11y'); return p.scrollWidth <= p.clientWidth; }), 'nothing runs past the edge in a narrow window');
await opt.locator('#pane-a11y').evaluate((e) => { e.scrollTop = 9999; });
await opt.screenshot({ path: path.join(out, 'narrow-dark.png') });
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
