// Settings → Accessibility: same values as Reader View; Reduce motion reaches Lucid's
// UI on the original page and the Settings page itself. Usage: node tests/a11y-settings.mjs [outDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || '/tmp/a11y-settings'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, deviceScaleFactor: 2, viewport: { width: 1100, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
const ext = `chrome-extension://${new URL(sw.url()).host}`;
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const page = await ctx.newPage(); await page.goto(url);
const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).filter((t) => t.url === u).pop().id, url);
const send = (msg) => sw.evaluate(async ([id, msg]) => chrome.tabs.sendMessage(id, msg), [tabId, msg]);
await sw.evaluate(async (id) => chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] }), tabId);
await send({ type: 'lucid:dock', on: true }); await page.waitForTimeout(700);
const opt = await ctx.newPage(); await opt.goto(`${ext}/options.html?pane=a11y`); await opt.waitForTimeout(900);
const navs = await opt.evaluate(() => [...document.querySelectorAll('nav.side button')].map((b) => b.textContent));
check(navs.includes('Accessibility'), `Settings has an Accessibility section (${navs.join(', ')})`);
const rows = await opt.evaluate(() => [...document.querySelectorAll('#pane-a11y .setting .text :is(label, b)')].map((l) => l.textContent));
check(rows.join('|') === 'Big cursor|Reduce motion|Links|Single-letter shortcuts|Reading guide|Guide type|Width|Height|Color|Tint strength|Dimming|Follow cursor|Position', `the rows, with the Reading guide's after them (${rows.join('|')})`);
const type = (sel) => opt.evaluate((q) => { const c = getComputedStyle(document.querySelector(q)); return `${c.fontSize}/${c.fontWeight}/${c.color}`; }, sel);
const [t1, t2, t3] = [await type('#pane-a11y label[for="a-cursor"]'), await type('#h-guide'), await type('label[for="gd-width"]')];
check(t1 === t2 && parseFloat(t3) < parseFloat(t2), `Reading guide's name matches the other options, and its settings are smaller (${t1}, ${t2}, ${t3})`);
const settings = () => sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings ?? {});
const dockReduced = () => page.evaluate(() => document.getElementById('lucid-dock-host')?.hasAttribute('data-reduce-motion'));
check(!(await dockReduced()), 'motion on by default on the page');
await opt.click('#a-motion'); await opt.waitForTimeout(400);
check((await settings()).motion === 'reduce' && await dockReduced(), 'Reduce motion in Settings reaches the floating toolbar on the original page');
check(await opt.evaluate(() => document.documentElement.classList.contains('reduce-motion')), 'and the Settings page itself');
await opt.click('#a-cursor'); await opt.check('#a-links [value="color"]'); await opt.waitForTimeout(400);
let s = await settings();
check(s.bigCursor === true && s.underlineLinks === false, `Big cursor and Links: Color only are stored (${s.bigCursor}, ${s.underlineLinks})`);
await opt.locator('#pane-a11y').screenshot({ path: path.join(out, 'settings-accessibility.png') });
// Reader View follows them: Links in Appearance, the bigger pointer and no motion.
await send({ type: 'lucid:dock', on: false });
await send({ type: 'lucid:open' }); await page.waitForTimeout(900);
await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="aa"]').click()); await page.waitForTimeout(500);
const rs = await page.evaluate(() => { const host = document.getElementById('lucid-reader-host'), r = host.shadowRoot;
  return [document.documentElement.classList.contains('lucid-big-cursor'), host.hasAttribute('data-reduce-motion'), r.querySelector('input[data-k="links-color"]').checked]; });
check(rs.join() === 'true,true,true', `Reader View has them: Big cursor, Reduce motion, Links: Color only in Appearance (${rs.join()})`);
// And back the other way.
await page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('input[data-k="links-underline"]').click()); await page.waitForTimeout(500);
check(await opt.isChecked('#a-links input[value="underline"]'), 'choosing it in Reader View updates Settings');
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
