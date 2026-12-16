// Screenshots of every Lucid surface (popup, Settings, dock and its panels, page tools,
// reading view header, panels, side panel, selection toolbar and cards), for side-by-side review.
// Usage: node tests/ui-shots.mjs <outDir> [distDir]
// Env: SCHEME=dark (system dark mode), UI_DARK=1 (dark panel samples), W/H (window size).
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const out = process.argv[2] ?? 'test-results/ui';
const src = process.argv[3] ?? 'dist';
const W = +(process.env.W ?? 1280), H = +(process.env.H ?? 800);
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
  channel: 'chromium', headless: true, viewport: { width: W, height: H }, colorScheme: process.env.SCHEME === 'dark' ? 'dark' : 'light',
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
await ctx.route('https://api.anthropic.com/**', async (route) => {
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const body = [
    ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 0 } } }),
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
    ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'It means the web is noisy, so a calm view helps you stay with one idea at a time.' } }),
    ev('content_block_stop', { index: 0 }), ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 6 } }), ev('message_stop', {}),
  ].join('');
  await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body });
});
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings ?? {}), pageToolbar: true } }); }); // the toolbar is off by default
const ext = `chrome-extension://${new URL(sw.url()).host}`;
await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-opus-5-5' }, aiConfirmed: 'anthropic|claude-opus-5-5|' }));
const errors = [];
const watch = (p) => { p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); p.on('pageerror', (e) => errors.push(String(e))); };
const wait = (p, ms = 250) => p.waitForTimeout(ms);

// --- Popup and Settings pages ---
const opt = await ctx.newPage(); watch(opt);
await opt.goto(`${ext}/options.html`); await wait(opt, 600);
await opt.screenshot({ path: path.join(out, '03-settings-page.png') });
await opt.setViewportSize({ width: 420, height: 720 });
await opt.goto(`${ext}/options.html?embed=1`); await wait(opt, 600);
await opt.screenshot({ path: path.join(out, '04-settings-window.png') });
await opt.close();

// --- Original page: dock, its panels, page tools ---
const page = await ctx.newPage(); watch(page);
await page.goto(url);
if (process.env.UI_DARK) await page.evaluate(() => { document.documentElement.dataset.lucidUiDark = ''; });
const send = (msg) => sw.evaluate(async ([pageUrl, msg]) => {
  const tab = (await chrome.tabs.query({})).find((t) => t.url === pageUrl);
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  return chrome.tabs.sendMessage(tab.id, msg);
}, [url, msg]);
const pop = await ctx.newPage(); watch(pop);
await pop.setViewportSize({ width: 360, height: 600 });
const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u).id, url);
await pop.goto(`${ext}/popup.html?tab=${tabId}`); await wait(pop, 600);
await pop.screenshot({ path: path.join(out, '01-popup.png'), fullPage: true });
await pop.keyboard.press('Tab'); await pop.keyboard.press('Tab'); await wait(pop, 100);
await pop.screenshot({ path: path.join(out, '02-popup-keyboard.png'), fullPage: true });
await pop.close();
const census = () => page.evaluate(() => {
  // Typographic census of Lucid's visible UI text (article text left out), for consistency checks.
  const out = {};
  const walk = (root) => { for (const el of root.querySelectorAll('*')) { if (el.shadowRoot) walk(el.shadowRoot);
    if (el.closest('.lucid-body, .lucid-title, .lucid-info, .lucid-selbar, .lucid-explain-card')) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()); if (!own) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue; const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    const row = el.closest('[class*="row"], .menu label, .menu .r, li, button'); const rh = row ? Math.round(row.getBoundingClientRect().height) : '-';
    const k = `${cs.fontSize} ${cs.fontWeight} ${cs.textTransform !== 'none' ? cs.textTransform : ''} ${el.tagName.toLowerCase()}.${(el.className && typeof el.className === 'string' ? el.className.split(' ')[0] : '')} row${rh}`;
    (out[k] ??= []).push(el.textContent.trim().slice(0, 18)); } };
  for (const h of document.querySelectorAll('[id^="lucid-"]')) if (h.shadowRoot) walk(h.shadowRoot);
  return Object.entries(out).map(([k, v]) => `  ${k}: ${[...new Set(v)].slice(0, 4).join(' | ')}`).join('\n');
});
const shot = async (name) => { await page.screenshot({ path: path.join(out, `${name}.png`) }); if (process.env.CENSUS) console.log(`## ${name}\n${await census()}`); };
const dock = (sel) => page.evaluate((sel) => document.getElementById('lucid-dock-host').shadowRoot.querySelector(sel).click(), sel);
await send({ type: 'lucid:dock', on: true }); await wait(page, 900);
await dock('.dot'); await wait(page, 300);
await shot('10-dock');
await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="ruler"]').closest('.tool').querySelector('[data-more]').click()); await wait(page, 300);
await shot('12-dock-guide-panel');
await page.keyboard.press('Escape'); await wait(page);
await send({ type: 'lucid:ruler', on: true }); await page.mouse.move(600, 420); await wait(page, 400);
await shot('13-guide-on-turn-off');
await send({ type: 'lucid:ruler', on: false }); await wait(page);
await dock('[data-dock="panel"]'); await wait(page, 500);
await shot('14-page-panel');
await page.evaluate(() => document.getElementById('lucid-page-panel-host').shadowRoot.querySelector('[data-tab="highlights"]').click()); await wait(page);
await shot('15-page-panel-highlights');
await dock('[data-dock="panel"]'); await wait(page, 300);
const selectOnPage = () => page.evaluate(() => {
  const p = [...document.querySelectorAll('p')].find((x) => x.textContent.startsWith('Paragraph 2.'));
  p.scrollIntoView({ block: 'center' });
  const range = document.createRange();
  range.setStart(p.firstChild, 13); range.setEnd(p.firstChild, 39);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
  const r = range.getBoundingClientRect();
  p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: r.left + 5, clientY: r.top + 5 }));
});
await selectOnPage(); await wait(page, 300);
await shot('16-page-selection-toolbar');
await page.keyboard.press('e'); await wait(page, 900);
await shot('17-page-explain-card');
await page.keyboard.press('Escape'); await wait(page);
await dock('[data-dock="settings"]'); await wait(page, 900);
await shot('18-dock-settings-window');
await page.keyboard.press('Escape'); await wait(page);

// --- Reading view ---
await send({ type: 'lucid:open' }); await wait(page, 700);
await shot('20-reader-header');
const rail = (k) => dock(`[data-dock="${k}"]`);
await rail('ruler'); await wait(page, 400); await shot('21-reader-guide-panel');
await page.keyboard.press('Escape'); await wait(page);
await send({ type: 'lucid:ruler', on: false }); await wait(page);
await rail('aa'); await wait(page, 400); await shot('22-reader-appearance');
await page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-appearance [data-k="font"]').click()); await wait(page, 300);
await shot('23-reader-appearance-font');
await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await wait(page);
await rail('settings'); await wait(page, 400); await shot('24-reader-settings');
const rsClick = (k) => page.evaluate((k) => document.getElementById('lucid-reader-host').shadowRoot.querySelector(`[data-k="${k}"]`).click(), k);
// Big cursor: the switch puts a larger pointer on the article and Lucid's header; off restores it.
await rsClick('cursor'); await wait(page, 400);
const cur = await page.evaluate(() => {
  const r = document.getElementById('lucid-reader-host').shadowRoot;
  const d = document.getElementById('lucid-dock-host').shadowRoot;
  const c = (el) => el ? getComputedStyle(el).cursor.slice(0, 30) : 'none';
  return { html: document.documentElement.classList.contains('lucid-big-cursor'), p: c(r.querySelector('.lucid-body p')), link: c(r.querySelector('.lucid-body a[href]')), btn: c(d.querySelector('button')) };
});
console.log((cur.html && /url/.test(cur.p) && /url/.test(cur.btn) ? 'PASS' : 'FAIL') + ` Big cursor on: ${JSON.stringify(cur)}`);
await shot('24f-reader-settings-big-cursor');
await rsClick('cursor'); await wait(page, 300);
console.log((await page.evaluate(() => !document.documentElement.classList.contains('lucid-big-cursor')) ? 'PASS' : 'FAIL') + ' Big cursor off restores the pointer');
await rsClick('highlight'); await wait(page, 300); await shot('24b-reader-settings-highlighting');
await rsClick('voice'); await wait(page, 900); await shot('24c-reader-settings-voice');
await page.keyboard.press('Escape'); await wait(page);
await rsClick('all-settings'); await wait(page, 1500); await shot('24d-all-settings');
await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.settings header .s-back').click()); await wait(page, 500); await shot('24e-back-to-reading-settings');
await page.keyboard.press('Escape'); await wait(page);
const selectP = (i, from, to) => page.evaluate(([i, from, to]) => {
  const root = document.getElementById('lucid-reader-host').shadowRoot;
  root.querySelector('.lucid-toast')?.remove();
  const p = root.querySelectorAll('.lucid-body p')[i];
  p.scrollIntoView({ block: 'center' });
  const range = document.createRange();
  range.setStart(p.firstChild, from); range.setEnd(p.firstChild, to);
  const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range);
  p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
}, [i, from, to]);
await selectP(2, 0, 60); await wait(page, 300); await shot('25-reader-selection-toolbar');
await page.keyboard.press('e'); await wait(page, 900); await shot('26-reader-explain-card');
await page.keyboard.press('Escape'); await wait(page);
await selectP(3, 0, 40); await wait(page, 200);
await page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar [data-action="highlight"]').click()); await wait(page, 300);
await shot('27-reader-highlight-toolbar');
await page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar [data-action="note"]')?.click()); await wait(page, 300);
await shot('28-reader-note-card');
await page.keyboard.press('Escape'); await wait(page);
await page.evaluate(() => getSelection().removeAllRanges()); await page.keyboard.press('m'); await wait(page, 400); await shot('29-reader-outline');
await page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-side [data-tab="highlights"]')?.click()); await wait(page, 300);
await shot('30-reader-highlights');
await page.keyboard.press('m'); await wait(page);
// Keyboard: Tab into the header
await page.evaluate(() => document.activeElement?.blur());
for (let i = 0; i < 3; i++) { await page.keyboard.press('Tab'); await wait(page, 60); }
await shot('31-reader-keyboard-focus');
// Listen: player + toast
await page.keyboard.press('Escape');
await send({ type: 'lucid:close' }); await wait(page, 400);

console.log(errors.length ? `errors:\n${errors.join('\n')}` : 'no console errors');
await ctx.close();
server.close();
