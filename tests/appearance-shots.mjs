// Screenshots of the Appearance panel and its flyouts (Font, Customize colours),
// mouse and keyboard, wide and narrow. Usage: node tests/appearance-shots.mjs <outDir> [distDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const out = process.argv[2] ?? 'test-results/guide';
const src = process.argv[3] ?? 'dist';
mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync(src, dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>'];
manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const server = http.createServer((req, res) => {
  const file = req.url === '/' ? 'article.html' : req.url.slice(1);
  let data;
  try { data = readFileSync(path.join('tests/fixtures', file)); } catch { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': file.endsWith('.svg') ? 'image/svg+xml' : 'text/html' });
  res.end(data);
}).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), {
  channel: 'chromium', headless: true, viewport: { width: 1280, height: +(process.env.H ?? 800) },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings ?? {}), pageToolbar: true } }); }); // the toolbar is off by default
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url);
// UI_DARK=1: sample Lucid's panels in their dark colours (not wired to anything in the product yet).
if (process.env.UI_DARK) await page.evaluate(() => { document.documentElement.dataset.lucidUiDark = ''; });
const send = (msg) => sw.evaluate(async ([pageUrl, msg]) => {
  const tab = (await chrome.tabs.query({})).find((t) => t.url === pageUrl);
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  return chrome.tabs.sendMessage(tab.id, msg);
}, [url, msg]);
const wait = (ms = 200) => page.waitForTimeout(ms);
// What has focus inside Lucid's shadow roots (tag, role, label).
const focused = () => page.evaluate(() => {
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  if (!a) return null;
  const lbl = a.getAttribute('aria-label') || (a.getAttribute('aria-labelledby') && a.getRootNode().getElementById(a.getAttribute('aria-labelledby'))?.textContent) || a.closest('label')?.textContent || a.textContent;
  return `${a.tagName.toLowerCase()}${a.getAttribute('role') ? '[' + a.getAttribute('role') + ']' : ''}${a.type ? '(' + a.type + ')' : ''} "${(lbl || '').trim().slice(0, 30)}"`;
});
const state = () => page.evaluate(() => {
  const r = document.getElementById('lucid-dock-host').shadowRoot;
  const m = r.querySelector('.menu');
  const box = m.getBoundingClientRect();
  return { open: !m.hidden, x: Math.round(box.left), y: Math.round(box.top), w: Math.round(box.width), h: Math.round(box.height), vh: innerHeight, vw: innerWidth };
});
const ruler = () => sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings?.ruler ?? {});
const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const log = [];
const note = (s) => { log.push(s); console.log(s); };


const ap = (sel) => page.evaluate((sel) => document.getElementById('lucid-reader-host').shadowRoot.querySelector(`.lucid-appearance ${sel}, .lucid-ap-fly ${sel}`).click(), sel);
const openAp = async () => { await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="aa"]').click()); await wait(300); };
const apFocus = () => page.evaluate(() => { const r = document.getElementById('lucid-reader-host').shadowRoot; const a = r.activeElement; return a ? `${a.tagName.toLowerCase()} ${a.dataset.k ?? ''} "${(a.getAttribute('aria-label') ?? a.textContent ?? '').trim().slice(0, 24)}"` : 'none'; });
if (process.env.THEME) await sw.evaluate(async (theme) => { const { appearance } = await chrome.storage.local.get('appearance'); await chrome.storage.local.set({ appearance: { ...(appearance ?? {}), theme } }); }, process.env.THEME);
await send({ type: 'lucid:open' });
await wait(400);
await openAp();
await shot('appearance');
await ap('[data-k="font"]'); await wait(250); await shot('appearance-font');
await ap('[data-k="font"]'); await wait(200);
await ap('[data-k="colors"]'); await wait(300); await shot('appearance-customize');
const fieldW = () => page.evaluate(() => { const r = document.getElementById('lucid-reader-host').shadowRoot; const f = r.querySelector('.lucid-ap-fly.wide'); const c = r.querySelector('[data-cfield="fg"]'); return { field: c?.getBoundingClientRect().width, scrolls: f ? f.scrollHeight > f.clientHeight : null, gutter: f ? f.offsetWidth - f.clientWidth - 2 : null }; });
const wBefore = await fieldW();
await ap('[data-k="cpop-bg"]'); await wait(250); await shot('appearance-customize-pop');
const wAfter = await fieldW();
note(`field width before/after opening the picker: ${wBefore.field}/${wAfter.field} (scrolls ${wBefore.scrolls}/${wAfter.scrolls}, gutter ${wAfter.gutter}px)`);
await ap('[data-k="sw-bg-#fef3c7"]'); await wait(250); await shot('appearance-customize-picked');
note(`after picking a suggestion: popover open=${await page.evaluate(() => !!document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-cpop'))}, focus=${await apFocus()}`);
const rootQ = (sel) => page.evaluate((sel) => { const r = document.getElementById('lucid-reader-host').shadowRoot.querySelector(sel).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
{ const c = await rootQ('[data-k="cpop-bg"]'); await page.mouse.click(c.x, c.y); }
await wait(70); await shot('appearance-customize-pop-opening');
await wait(300);
{ const c = await rootQ('.lucid-ap-cust .lucid-ap-verdict'); await page.mouse.click(c.x, c.y); }
await wait(70); await shot('appearance-customize-pop-closing');
await wait(300);
note(`click outside the picker: popover open=${await page.evaluate(() => !!document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-cpop'))}, customize still open=${await page.evaluate(() => !!document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-ap-cust'))}`);
{ const c = await rootQ('[data-k="cpop-fg"]'); await page.mouse.click(c.x, c.y); }
await wait(300);
{ const c = await rootQ('[data-k="cpop-bg"]'); await page.mouse.click(c.x, c.y); }
await wait(400);
note(`switch from Text to Background picker: open=${await page.evaluate(() => [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-cpop')].map((p) => p.id).join(','))}`);
{ const c = await rootQ('[data-k="cpop-bg"]'); await page.mouse.click(c.x, c.y); }
await wait(400);
note(`swatch again closes: open=${await page.evaluate(() => !!document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-cpop'))}`);
const flyTop = () => page.evaluate(() => Math.round(document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-ap-fly').getBoundingClientRect().top));
{ const t0 = await flyTop(); const c = await rootQ('[data-k="cpop-bg"]'); await page.mouse.click(c.x, c.y);
  for (const ms of [40, 80, 160]) { await wait(ms === 40 ? 40 : ms / 2); await shot(`appearance-pop-open-${ms}ms`); }
  await wait(300); const t1 = await flyTop();
  const x = await rootQ('[data-k="cpop-x-bg"]'); await page.mouse.click(x.x, x.y);
  await wait(80); await shot('appearance-pop-close-80ms');
  await wait(300); const t2 = await flyTop();
  note(`close button: popover open=${await page.evaluate(() => !!document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-cpop'))}; flyout top before/open/after = ${t0}/${t1}/${t2}`); }
// Keyboard: open Accent's suggestions with Enter, move with arrows, Esc closes just the popover
await page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('[data-k="cpop-accent"]').focus());
await page.keyboard.press('Enter'); await wait(200); note(`Enter on accent button: focus=${await apFocus()}`);
await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowUp'); await wait(80); note(`Arrows on the picker area: focus=${await apFocus()} accent=${await page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('[data-k="hex-accent"]').value)}`);
await shot('appearance-customize-keyboard');
await page.keyboard.press('Escape'); await wait(200);
note(`Esc: popover open=${await page.evaluate(() => !!document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-cpop'))}, customize still open=${await page.evaluate(() => !document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-ap-fly').hidden || !!document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-ap-cust'))}, focus=${await apFocus()}`);
await page.evaluate(() => { const i = document.getElementById('lucid-reader-host').shadowRoot.querySelector('[data-k="hex-fg"]'); i.focus(); i.select(); });
await page.keyboard.type('#12'); await wait(100); await shot('appearance-customize-bad-hex');
await page.keyboard.type('3456'); await wait(200);
note(`typed #123456: fg=${await page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('[data-k="hex-fg"]').value)}`);
await shot('appearance-customize-draft');
// Keyboard: focus walk
await page.keyboard.press('Escape'); await wait(200);
for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); await wait(50); note(`Tab ${i + 1}: ${await apFocus()}`); }
await shot('appearance-keyboard');
await page.keyboard.press('Escape'); await wait(200);
note(`after Esc: appearance open=${await page.evaluate(() => !document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-appearance').hidden)}`);
// Dark reading theme: panel keeps its own colours
await openAp();
await ap('[data-theme-choice="dark"]'); await wait(300); await shot('appearance-dark-reading-theme');
await ap('[data-theme-choice="default"]'); await wait(200);
await page.keyboard.press('Escape'); await wait(200);
await page.setViewportSize({ width: 380, height: 760 }); await wait(300);
await page.evaluate(() => { const r = document.getElementById('lucid-dock-host').shadowRoot; (r.querySelector('[data-dock="aa"]') ?? r.querySelector('[data-dock="more"]')).click(); });
await wait(300);
if (await page.evaluate(() => !document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="aa"]'))) {
  await page.evaluate(() => [...document.getElementById('lucid-dock-host').shadowRoot.querySelectorAll('.menu button')].find((b) => /Appearance/.test(b.textContent))?.click());
  await wait(300);
}
await shot('appearance-narrow');
await ap('[data-k="colors"]'); await wait(300); await shot('appearance-narrow-customize');
await ap('[data-k="cpop-fg"]'); await wait(300); await page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-cpop').scrollIntoView({ block: 'center' })); await wait(150); await shot('appearance-narrow-customize-pop');
note(`console errors: ${errors.length ? errors.join(' | ') : 'none'}`);
writeFileSync(path.join(out, 'walk.txt'), log.join('\n') + '\n');
await ctx.close();
server.close();
