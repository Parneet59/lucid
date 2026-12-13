// The popup (Reader View switch, tools, Toolbar on page) and what each control does
// on the page, walked state by state, with screenshots.
// Usage: node tests/popup-shots.mjs <outDir> [distDir]   Env: SCHEME=dark
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const out = process.argv[2] ?? 'test-results/popup';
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
  channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, colorScheme: process.env.SCHEME === 'dark' ? 'dark' : 'light',
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
await ctx.route('https://api.anthropic.com/**', async (route) => {
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const text = 'In brief: Pages compete for attention, so a calm view helps.\n- Most readers skim and lose their place [1]\n- Calm reading removes what competes for your eyes [2]\n- Steady lines and one focus point make long text easier [3]';
  const body = [
    ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 0 } } }),
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
    ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }),
    ev('content_block_stop', { index: 0 }), ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 6 } }), ev('message_stop', {}),
  ].join('');
  await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body });
});
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
const ext = `chrome-extension://${new URL(sw.url()).host}`;
await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-opus-5-5' }, aiConfirmed: 'anthropic|claude-opus-5-5|' }));
const errors = [];
const watch = (p) => { p.on('console', (m) => { if (m.type() === 'error' && !/speech|voices|404/i.test(m.text())) errors.push(m.text()); }); p.on('pageerror', (e) => errors.push(String(e))); };
const wait = (p, ms = 300) => p.waitForTimeout(ms);
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) fails++; };
const tabIdOf = (u) => sw.evaluate(async (u) => (await chrome.tabs.query({})).filter((t) => t.url === u).pop().id, u);

const openPopup = async (tabId) => {
  const p = await ctx.newPage(); watch(p);
  await p.setViewportSize({ width: 360, height: 640 });
  await p.goto(`${ext}/popup.html?tab=${tabId}`);
  await wait(p, 600);
  return p;
};
const shot = async (p, name) => {
  const hgt = await p.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height));
  await p.screenshot({ path: path.join(out, name), clip: { x: 0, y: 0, width: 360, height: hgt } });
};
const view = (p) => p.evaluate(() => ({
  reader: document.getElementById('reader').checked, readerOff: document.getElementById('reader').disabled,
  desc: document.getElementById('reader-desc').textContent,
  always: !document.getElementById('always-row').hidden, alwaysOn: document.getElementById('always').checked,
  listenOff: document.getElementById('t-listen').disabled, guide: document.getElementById('guide').checked,
  summaryOff: document.getElementById('t-summary').disabled, outlineOff: document.getElementById('t-contents').disabled,
  highlightsOff: document.getElementById('t-highlights').disabled, toolbar: document.getElementById('toolbar').checked,
}));
const onPage = (pg) => pg.evaluate(() => ({
  dock: !!document.getElementById('lucid-dock-host') && !document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dock.rail'),
  header: !!document.getElementById('lucid-dock-host')?.shadowRoot.querySelector('.dock.rail'),
  reader: !!document.getElementById('lucid-reader-host'), guide: !!document.getElementById('lucid-ruler-host'),
  panel: !!document.getElementById('lucid-page-panel-host'),
  panelTab: document.getElementById('lucid-page-panel-host')?.shadowRoot.querySelector('.tabs .on')?.textContent,
}));

// 1. Article page, first time: everything off, nothing on the page.
const pg = await ctx.newPage(); watch(pg);
await pg.goto(url + 'article.html');
const tab = await tabIdOf(url + 'article.html');
let pp = await openPopup(tab);
let v = await view(pp);
check(!v.reader && !v.readerOff && /Just the article/.test(v.desc) && !v.always && !v.toolbar && !v.listenOff && !v.summaryOff, `article page: Reader View off with its description, toolbar off (${JSON.stringify(v)})`);
let s = await onPage(pg);
check(!s.dock && !s.reader, `opening the popup puts nothing on the page (${JSON.stringify(s)})`);
await shot(pp, '01-popup-article.png');

// 2. Reader View on: it opens at once and "Always on this site" appears.
await pp.click('#reader');
await wait(pp, 900);
v = await view(pp); s = await onPage(pg);
check(v.reader && v.always && !v.alwaysOn && s.reader && s.header && !s.dock, `switch on opens Reader View now; Always on this site appears (${JSON.stringify({ v, s })})`);
await shot(pp, '02-popup-reader-on.png');
await pp.click('#always'); await wait(pp, 400);
const rule = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.siteRules.localhost);
check(rule?.autoOpen === true, 'Always on this site saves the site rule');
await shot(pp, '03-popup-reader-always.png');

// 3. In Reader View the tools act there: Summary opens under the headline, Outline the side panel.
await pp.click('#t-summary'); await wait(pg, 900);
const kp = await pg.evaluate(() => { const r = document.getElementById('lucid-reader-host').shadowRoot; const el = r.querySelector('.lucid-keypoints'); return el && !el.hidden && el.textContent.includes('calm'); });
check(kp, 'Summary from the popup opens the reader Summary');
await pg.screenshot({ path: path.join(out, '10-reader-summary.png') });
await pp.close();
pp = await openPopup(tab);
await pp.click('#t-contents'); await wait(pg, 600);
const side = await pg.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller').classList.contains('lucid-side-open'));
check(side, 'Outline from the popup opens the reader side panel');
await pp.close();

// 4. Reader View off: the site rule stays visible until you turn it off.
pp = await openPopup(tab);
await pp.click('#reader'); await wait(pp, 900);
v = await view(pp); s = await onPage(pg);
check(!v.reader && v.always && v.alwaysOn && !s.reader && !s.dock, `switch off closes Reader View; the site rule stays on show (${JSON.stringify({ v, s })})`);
await pp.click('#always'); await wait(pp, 400);
v = await view(pp);
check(!v.always, 'turning Always off hides it again');

// 5. On the page: Reading guide, Summary panel, Read aloud.
await pp.click('label[for="guide"]'); await wait(pg, 500);
v = await view(pp); s = await onPage(pg);
check(v.guide && s.guide, `Reading guide switch turns the guide on (${JSON.stringify({ g: v.guide, s })})`);
await pp.click('label[for="guide"]'); await wait(pg, 400);
await pp.click('#t-summary'); await wait(pg, 1200);
s = await onPage(pg);
const sumText = await pg.evaluate(() => document.getElementById('lucid-page-panel-host')?.shadowRoot.querySelector('.content')?.textContent ?? '');
check(s.panel && s.panelTab === 'Summary' && /calm/.test(sumText), `Summary on the page opens the panel on its Summary tab (${JSON.stringify({ s, sumText: sumText.slice(0, 60) })})`);
await pg.screenshot({ path: path.join(out, '11-page-summary-panel.png') });
await pp.close();
pp = await openPopup(tab);
await pp.click('#t-highlights'); await wait(pg, 500);
s = await onPage(pg);
check(s.panelTab?.startsWith('Highlights'), `Highlights opens the same panel on its tab (${s.panelTab})`);
await pg.evaluate(() => document.getElementById('lucid-page-panel-host').shadowRoot.querySelector('.head .icon').click());
await pp.close();
pp = await openPopup(tab);
await pp.click('#t-listen'); await wait(pg, 900);
const player = await pg.evaluate(() => !!document.getElementById('lucid-page-tools-host')?.shadowRoot.querySelector('.lucid-player'));
check(player, 'Read aloud starts the page player');
await pg.screenshot({ path: path.join(out, '12-page-read-aloud.png') });
await pg.keyboard.press('Escape');
await pp.close();

// 6. Toolbar on page: the dock appears here and on other pages; collapse; × turns it off everywhere.
pp = await openPopup(tab);
await pp.click('label[for="toolbar"]'); await wait(pg, 700);
s = await onPage(pg);
const setting = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.pageToolbar);
check(s.dock && setting === true, `Toolbar on page shows the dock and is saved (${JSON.stringify({ s, setting })})`);
await shot(pp, '04-popup-toolbar-on.png');
await pp.close();
const items = await pg.evaluate(() => [...document.getElementById('lucid-dock-host').shadowRoot.querySelectorAll('.items [data-dock]')].map((b) => b.dataset.dock).join(','));
check(items === 'read,listen,ruler,panel,settings,hide', `dock has every tool (${items})`);
await pg.evaluate(() => { const r = document.getElementById('lucid-dock-host').shadowRoot; if (!r.querySelector('.dock').classList.contains('expanded')) r.querySelector('.dot').click(); });
await wait(pg, 500);
await pg.screenshot({ path: path.join(out, '13-page-toolbar-open.png') });
await pg.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dot').click());
await wait(pg, 500);
await pg.screenshot({ path: path.join(out, '14-page-toolbar-collapsed.png') });
const pg2 = await ctx.newPage(); watch(pg2);
await pg2.goto(url + 'images.html');
const tab2 = await tabIdOf(url + 'images.html');
const pp2 = await openPopup(tab2); await pp2.close();
await wait(pg2, 500);
check((await onPage(pg2)).dock, 'with the toolbar on, it shows on another page Lucid runs on');
// Reader View and back: the header replaces the dock, and the dock returns.
await sw.evaluate(async (id) => chrome.tabs.sendMessage(id, { type: 'lucid:open' }), tab); await wait(pg, 700);
const inReader = await onPage(pg);
await sw.evaluate(async (id) => chrome.tabs.sendMessage(id, { type: 'lucid:close' }), tab); await wait(pg, 700);
const back = await onPage(pg);
check(inReader.header && !inReader.dock && back.dock && !back.header, `Reader View shows its header; closing it brings the toolbar back (${JSON.stringify({ inReader, back })})`);
await pg.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="hide"]').click());
await wait(pg, 600);
const after = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.pageToolbar);
check(!(await onPage(pg)).dock && !(await onPage(pg2)).dock && after === false, 'the toolbar × hides it on every page and turns the switch off');
pp = await openPopup(tab);
v = await view(pp);
check(!v.toolbar, 'the popup shows Toolbar on page off after ×');
await pp.close();

// 7. No article: Reader View, Read aloud, Summary and Outline greyed; guide and highlights work.
const pn = await ctx.newPage(); watch(pn);
await pn.goto(url + 'nonarticle.html');
pp = await openPopup(await tabIdOf(url + 'nonarticle.html'));
v = await view(pp);
check(v.readerOff && v.desc === 'No article on this page' && v.listenOff && v.summaryOff && v.outlineOff && !v.highlightsOff, `no article: the article tools are greyed out (${JSON.stringify(v)})`);
await shot(pp, '05-popup-no-article.png');
await pp.close();

// 8. A page Lucid can't run on.
const pc = await ctx.newPage();
await pc.goto('chrome://version');
pp = await openPopup(await sw.evaluate(async () => (await chrome.tabs.query({})).find((t) => t.url.startsWith('chrome://version')).id));
v = await view(pp);
check(v.readerOff && /can't run/.test(v.desc) && v.listenOff && v.highlightsOff, `browser pages: everything but the toolbar switch is off (${v.desc})`);
await shot(pp, '06-popup-cant-run.png');

check(errors.length === 0, `no errors (${errors.join(' | ')})`);
await ctx.close();
server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
