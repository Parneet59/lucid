// The popup (Reader View card, tools, the tools-on-page button by the gear) and what each control does
// on the page, walked state by state, with screenshots.
// AI tools on/off and the one-time hint too.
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
  await p.setViewportSize({ width: 360, height: 1000 });
  await p.goto(`${ext}/popup.html?tab=${tabId}`);
  await wait(p, 600);
  return p;
};
const tipShot = async (p, sel, name) => {
  await p.hover(sel); await p.waitForTimeout(700);
  const tip = await p.evaluate((q) => getComputedStyle(document.querySelector(q), '::after').opacity, sel);
  await p.screenshot({ path: path.join(out, name), clip: { x: 0, y: 0, width: 360, height: 260 } });
  return tip;
};
const shot = async (p, name) => {
  await p.mouse.move(359, 1); await p.waitForTimeout(150);
  const hgt = await p.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height));
  await p.screenshot({ path: path.join(out, name), clip: { x: 0, y: 0, width: 360, height: hgt } });
};
const view = (p) => p.evaluate(() => {
  const open = (id) => document.getElementById(id).querySelector('.more')?.classList.contains('open') ?? false;
  const off = (id) => document.getElementById(id).classList.contains('off');
  return {
    tools: document.getElementById('tools').getBoundingClientRect().height > 1 && !document.getElementById('tools').inert,
    descLines: Math.round(document.getElementById('reader-desc').getBoundingClientRect().height / parseFloat(getComputedStyle(document.getElementById('reader-desc')).lineHeight)),
    reader: document.getElementById('reader').getAttribute('aria-pressed') === 'true', readerOff: document.getElementById('reader').disabled,
    button: document.getElementById('reader').getAttribute('aria-label'), desc: document.getElementById('reader-desc').textContent,
    always: document.getElementById('always-row').classList.contains('open') && !document.getElementById('always-row').inert, live: document.getElementById('reader-card').classList.contains('live'), alwaysOn: document.getElementById('always').checked,
    listen: document.getElementById('listen').checked, listenOff: off('c-listen'), listenTray: open('c-listen'),
    guide: document.getElementById('guide').checked, guideOff: off('c-guide'), guideTray: open('c-guide'),
    panel: document.getElementById('panel').checked, panelOff: off('c-panel'), panelTray: open('c-panel'),
    outlineLabel: document.querySelector('#c-panel .lb').textContent,
    toolbar: document.getElementById('toolbar').getAttribute('aria-pressed') === 'true', toolbarTip: document.getElementById('toolbar').dataset.tip, ai: document.getElementById('ai').checked,
  };
});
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
check(!v.live, 'no green dot before Reader View');
check(!v.reader && !v.readerOff && v.button === 'Start reading' && /A clean, distraction-free reading space/.test(v.desc) && !v.always && !v.toolbar && !v.listenOff && !v.listenTray && !v.guideTray && !v.panelTray, `article page: Reader View card with Start reading, every tool off and folded (${JSON.stringify(v)})`);
check(v.tools && v.descLines === 2, `article page: the tools show and the description takes two lines (${v.descLines})`);
let s = await onPage(pg);
check(!s.dock && !s.reader, `opening the popup puts nothing on the page (${JSON.stringify(s)})`);
const subs = await pp.evaluate(() => [...document.querySelectorAll('.fc')].map((t) => [t.querySelector('.lb').textContent, t.querySelector('.sd')?.textContent ?? '']));
check(subs.length === 4 && subs.every(([, d]) => d.length > 0 && d.split(' ').length <= 9) && !subs.some(([l]) => /Pin/.test(l)), `four tool cards, each with a subtext, no Pin card (${JSON.stringify(subs)})`);
check(v.toolbarTip === 'Floating toolbar' && await pp.evaluate(() => { const h = document.querySelector('header'); return [...h.querySelectorAll('button')].map((b) => b.id).join(',') === 'toolbar,options'; }), `header: tools-on-page button sits before the gear (${v.toolbarTip})`);
check(await tipShot(pp, '#toolbar', '01b-popup-tools-tip.png') === '1', 'hovering the button shows its tooltip');
check(v.ai, 'AI tools is on by default');
const look = await pp.evaluate(() => { const c = document.getElementById('c-guide'); const r = getComputedStyle(c); return { border: r.borderTopColor, radius: r.borderTopLeftRadius }; });
await shot(pp, '01-popup-article.png');
// The "Pin Lucid" tip: Lucid isn't pinned in a test browser, so it shows; × hides it for good.
const pin = () => pp.evaluate(() => { const t = document.getElementById('pin-tip'); return { shown: !t.hidden, text: t.textContent.replace(/\s+/g, ' ').trim() }; });
let pt = await pin();
check(pt.shown && /Pin Lucid for quick access/.test(pt.text) && /Click the puzzle piece in your browser's toolbar, then the pin next to Lucid/.test(pt.text), `unpinned: the pin tip shows where to click (${pt.text})`);
check(await pp.evaluate(() => document.getElementById('pin-tip').querySelectorAll('svg').length === 4), 'the tip draws the puzzle piece and the pin');
await pp.click('#pin-close'); await wait(pp, 300);
pt = await pin();
const pinSaved = await sw.evaluate(async () => (await chrome.storage.local.get('pinTipDismissed')).pinTipDismissed);
check(!pt.shown && pinSaved === true && await pp.evaluate(() => document.activeElement?.id === 'reader'), `× hides the tip, remembers it, and puts focus back on the button (${pinSaved})`);
{ const again = await openPopup(tab); check(await again.evaluate(() => document.getElementById('pin-tip').hidden), 'after ×, the tip stays away'); await again.close(); }

// 2. Reader View: the button opens it; "Always on this site" appears; the button turns into "Back to the original page".
await pp.click('#reader');
await wait(pp, 900);
v = await view(pp); s = await onPage(pg);
check(v.reader && v.button === 'Back to the original page' && v.always && !v.alwaysOn && s.reader && s.header && !s.dock, `Start reading opens Reader View now; Always on this site appears (${JSON.stringify({ v, s })})`);
check(v.live, 'Reader View on: the green dot shows on the Reader View icon');
check(!v.tools && v.descLines === 2, `Reader View on: the tools fold away, the description stays on two lines (${v.descLines})`);
await shot(pp, '02-popup-reader-on.png');
await pp.focus('#always'); await pp.keyboard.press('Tab');
check(await pp.evaluate(() => !document.getElementById('tools').contains(document.activeElement)), 'Tab skips the folded tools');
{ const again = await openPopup(tab); const a = await view(again); check(a.reader && !a.tools, 'reopening the popup in Reader View: no tools'); await again.close(); }
const hint0 = await pg.evaluate(() => { const el = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-aihint'); return el && !el.hidden ? el.textContent : null; });
check(hint0 === 'Select any text to explain, simplify or translate', `first Reader View shows the one-time AI hint (${hint0})`);
await pp.click('#always'); await wait(pp, 400);
const rule = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.siteRules.localhost);
check(rule?.autoOpen === true, 'Always on this site saves the site rule');
await shot(pp, '03-popup-reader-always.png');

// 3. In Reader View "lucid:panel" opens the side panel on Outline (Summary sits under the headline).
const toTab = (m) => sw.evaluate(([id, m]) => chrome.tabs.sendMessage(id, m), [tab, m]);
await toTab({ type: 'lucid:panel', tab: 'contents' }); await wait(pg, 700);
const side = await pg.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller').classList.contains('lucid-side-open'));
const sideTab = await pg.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-side [aria-selected="true"]')?.textContent ?? '');
check(side && /Outline/.test(sideTab), `Outline opens the reader side panel on Outline, no tab picker (${JSON.stringify({ side, sideTab })})`);
await toTab({ type: 'lucid:panelClose' }); await wait(pg, 500);
const sideShut = await pg.evaluate(() => !document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller').classList.contains('lucid-side-open'));
check(sideShut, 'switching Outline off closes it');

// 4. Back to the original page: the site rule stays visible until you turn it off.
await pp.click('#reader'); await wait(pp, 900);
v = await view(pp); s = await onPage(pg);
check(v.tools && !v.live, 'back on the original page the tools return and the green dot goes');
check(!v.reader && v.button === 'Start reading' && v.always && v.alwaysOn && !s.reader && !s.dock, `Back to the original page closes Reader View; the site rule stays on show (${JSON.stringify({ v, s })})`);
await pp.click('#always'); await wait(pp, 400);
v = await view(pp);
check(!v.always, 'turning Always off hides it again');

// 5. Reading guide: its settings unfold in its card and the guide on the page follows them.
await pp.click('label[for="guide"]'); await wait(pg, 600);
v = await view(pp); s = await onPage(pg);
check(v.guide && v.guideTray && s.guide, `Reading guide switch turns the guide on and shows its settings (${JSON.stringify({ g: v.guide, tray: v.guideTray, s })})`);
await shot(pp, '09-popup-guide-line.png');
await pp.click('#g-colors [data-tint="blue"]'); await wait(pg, 300);
await pp.$eval('#g-height', (el) => { el.value = '100'; el.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(pg, 400);
const saved = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.ruler);
const band = await pg.evaluate(() => { const b = document.getElementById('lucid-ruler-host').shadowRoot.querySelector('.band'); return { h: parseInt(b.style.height), bg: getComputedStyle(b).backgroundImage }; });
check(saved.color === 'blue' && saved.height === 100 && band.h === 100 && /120, 185, 255/.test(band.bg), `color and height are saved and the guide follows at once (${JSON.stringify({ c: saved.color, h: saved.height, band })})`);
// Same rows, labels and order as Reader View's Reading guide panel.
const rows = () => pp.evaluate(() => [...document.querySelectorAll('#c-guide [data-row]')].filter((r) => !r.hidden).map((r) => r.dataset.row === 'kind' ? [...r.querySelectorAll('button')].map((b) => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join('|') : r.querySelector('label, .lbl').textContent + (r.querySelector('output') ? ' ' + r.querySelector('output').textContent : '')).join(' / '));
let r0 = await rows();
check(r0 === 'Line*|Focus / Height 100px / Dim everything else / Color / Opacity 55% / Follows cursor', `guide rows match Reader View's panel (${r0})`);
await pp.click('#g-span [data-span="words"]'); await wait(pp, 300);
await pp.click('label[for="g-dim"]'); await wait(pp, 400);
r0 = await rows();
const fs = (await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.ruler));
check(r0 === 'Line|Focus* / Width 260px / Height 100px / Dim everything else / Opacity 70% / Follows cursor' && fs.span === 'words' && fs.style === 'focus', `Focus adds Width; Dim everything else hides Color and Opacity sets the dimming; saved (${r0})`);
await shot(pp, '10-popup-guide-focus.png');
await pp.click('label[for="g-follow"]'); await wait(pp, 300);
r0 = await rows();
check(/Follows cursor \/ Position 40%$/.test(r0), `Follows cursor off shows Position (${r0})`);
await pp.click('label[for="g-follow"]'); await pp.click('label[for="g-dim"]'); await pp.click('#g-span [data-span="line"]'); await wait(pp, 300);
await pp.click('label[for="guide"]'); await wait(pg, 500);
v = await view(pp); s = await onPage(pg);
check(!v.guide && !v.guideTray && !s.guide, 'switching the guide off folds its settings and removes it');

// 6. Outline on the original page: the page panel has Outline and Highlights, like Reader View (no Summary).
await pp.click('label[for="panel"]'); await wait(pg, 700);
v = await view(pp); s = await onPage(pg);
const pageTabs = await pg.evaluate(() => [...document.getElementById('lucid-page-panel-host').shadowRoot.querySelectorAll('.tabs [role=tab]')].map((b) => b.textContent).join('|'));
check(v.panel && s.panel && s.panelTab === 'Outline' && pageTabs === 'Outline|Highlights', `on the page the Outline switch opens the panel on Outline; tabs Outline|Highlights (${JSON.stringify({ pageTabs, s })})`);
await shot(pp, '11-popup-panel.png');
await pg.screenshot({ path: path.join(out, '11-page-outline-panel.png') });
await pp.close();
pp = await openPopup(tab);
v = await view(pp);
check(v.panel, 'reopening the popup shows Outline on');
await pp.click('label[for="panel"]'); await wait(pg, 500);
check(!(await onPage(pg)).panel, 'Outline off closes the page panel');

// 7. Read aloud: the switch starts it (no settings in the card: the player bar on the page has them); off stops it.
await pp.click('label[for="listen"]'); await wait(pg, 900);
v = await view(pp);
const player = await pg.evaluate(() => !!document.getElementById('lucid-page-tools-host')?.shadowRoot.querySelector('.lucid-player'));
const noTray = await pp.evaluate(() => !document.querySelector('#c-listen .more'));
check(v.listen && noTray && player, `Read aloud starts the page player; its card has no extra controls (${JSON.stringify({ l: v.listen, noTray, player })})`);
await shot(pp, '12-popup-read-aloud.png');
await pg.screenshot({ path: path.join(out, '12-page-read-aloud.png') });
await pp.click('label[for="listen"]'); await wait(pg, 600);
v = await view(pp);
const gone = await pg.evaluate(() => { const p = document.getElementById('lucid-page-tools-host')?.shadowRoot.querySelector('.lucid-player'); return !p || p.hidden || !p.isConnected; });
check(!v.listen && gone, `Read aloud off stops it (${JSON.stringify({ l: v.listen, gone })})`);
await pp.close();

// Card look: one border color whether a tool is on or off (user: no blue border).
pp = await openPopup(tab);
await pp.click('label[for="guide"]'); await wait(pp, 400);
const lookOn = await pp.evaluate(() => getComputedStyle(document.getElementById('c-guide')).borderTopColor);
check(lookOn === look.border && look.radius === '12px', `cards keep the same border when on (${look.border} / ${lookOn})`);
await pp.click('label[for="guide"]'); await wait(pg, 300);
await pp.close();

// 8. Tools on page (header button): the dock appears here and on other pages; × turns it off everywhere.
pp = await openPopup(tab);
await pp.click('#toolbar'); await wait(pg, 700);
s = await onPage(pg);
const setting = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.pageToolbar);
const tb = await view(pp);
check(s.dock && setting === true && tb.toolbar && tb.toolbarTip === 'Floating toolbar', `the Floating toolbar button shows the dock, is saved, and keeps its label (${JSON.stringify({ s, setting, tip: tb.toolbarTip })})`);
await shot(pp, '04-popup-toolbar-on.png');
await tipShot(pp, '#toolbar', '04b-popup-tools-on-tip.png');
await pp.close();
const items = await pg.evaluate(() => [...document.getElementById('lucid-dock-host').shadowRoot.querySelectorAll('.items [data-dock]')].map((b) => b.dataset.dock).join(','));
check(items === 'read,listen,ruler,panel,settings,hide', `dock has every tool (${items})`);
const pg2 = await ctx.newPage(); watch(pg2);
await pg2.goto(url + 'images.html');
const tab2 = await tabIdOf(url + 'images.html');
const pp2 = await openPopup(tab2); await pp2.close();
await wait(pg2, 500);
check((await onPage(pg2)).dock, 'with the toolbar on, it shows on another page Lucid runs on');
await pg.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="hide"]').click());
await wait(pg, 600);
const after = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.pageToolbar);
check(!(await onPage(pg)).dock && !(await onPage(pg2)).dock && after === false, 'the toolbar × hides it on every page and turns the switch off');
pp = await openPopup(tab);
v = await view(pp);
check(!v.toolbar, 'the popup shows the tools-on-page button off after ×');
await pp.close();

// No article: Reader View and Read aloud grayed; the guide works; the panel has only highlights.
const pn = await ctx.newPage(); watch(pn);
await pn.goto(url + 'nonarticle.html');
pp = await openPopup(await tabIdOf(url + 'nonarticle.html'));
v = await view(pp);
check(v.readerOff && /couldn't find an article here/.test(v.desc) && v.listenOff && !v.guideOff && v.panelOff, `no article: Reader View, Read aloud and Outline grayed out (${JSON.stringify(v)})`);
await shot(pp, '05-popup-no-article.png');
await pp.close();

// 9. AI tools: the hint goes after the first selection; off hides every AI action; Settings agrees.
const R = (fn, arg) => pg.evaluate(([f, a]) => new Function('r', 'a', `return (${f})(r, a)`)(document.getElementById('lucid-reader-host').shadowRoot, a), [String(fn), arg]);
const selectP = () => R((r) => {
  const p = r.querySelectorAll('.lucid-body p')[2];
  p.scrollIntoView({ block: 'center' });
  const range = document.createRange(); range.setStart(p.firstChild, 0); range.setEnd(p.firstChild, 40);
  const sel = r.getSelection(); sel.removeAllRanges(); sel.addRange(range);
  p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
});
const barActions = () => R((r) => { const b = r.querySelector('.lucid-selbar'); return b.hidden ? null : [...b.querySelectorAll('button')].map((x) => x.dataset.action).join(','); });
await sw.evaluate(() => chrome.storage.local.remove('aiHintSeen'));
await sw.evaluate(async (id) => chrome.tabs.sendMessage(id, { type: 'lucid:open' }), tab); await wait(pg, 900);
await pg.screenshot({ path: path.join(out, '15-reader-ai-hint.png') });
await selectP(); await wait(pg, 300);
const onActs = await barActions();
const hintGone = await R((r) => r.querySelector('.lucid-aihint').hidden);
const seen = await sw.evaluate(async () => (await chrome.storage.local.get('aiHintSeen')).aiHintSeen);
check(onActs === 'explain,simplify,ask,listen,highlight,translate' && hintGone && seen === true, `first selection: all six actions, the hint goes for good (${JSON.stringify({ onActs, hintGone, seen })})`);
await pg.screenshot({ path: path.join(out, '16-reader-ai-on-selection.png') });
await pg.keyboard.press('Escape'); await wait(pg, 200);
// Turn AI tools off in the popup, opened on another tab (in Reader View the popup has no tools).
pp = await openPopup(tab2);
await pp.click('label[for="ai"]'); await wait(pp, 500);
const aiOff = await pp.evaluate(() => ({ ai: document.getElementById('ai').checked, summaryRow: /Summary/.test(document.body.textContent.replace(/AI tools[\s\S]*$/, '')) }));
const savedOff = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.aiTools);
check(!aiOff.ai && !aiOff.summaryRow && savedOff === false, `AI tools off: saved (the popup has no Summary anywhere) (${JSON.stringify({ aiOff, savedOff })})`);
await shot(pp, '07-popup-ai-off.png');
await pp.close();
await wait(pg, 300);
const chip = await R((r) => ({ acts: !r.querySelector('.lucid-acts').hidden, kp: !r.querySelector('.lucid-keypoints').hidden, hint: !r.querySelector('.lucid-aihint').hidden }));
await selectP(); await wait(pg, 300);
const offActs = await barActions();
await pg.keyboard.press('e'); await wait(pg, 400);
const noCard = await R((r) => !r.querySelector('.lucid-explain-card'));
check(!chip.acts && !chip.kp && !chip.hint && offActs === 'listen,highlight' && noCard, `reader with AI off: no Summary, no hint, toolbar is Listen + Highlight, E does nothing (${JSON.stringify({ chip, offActs, noCard })})`);
await selectP(); await wait(pg, 300);
await pg.screenshot({ path: path.join(out, '17-reader-ai-off-selection.png') });
await pg.keyboard.press('Escape'); await wait(pg, 200);
await sw.evaluate(async (id) => chrome.tabs.sendMessage(id, { type: 'lucid:close' }), tab); await wait(pg, 700);
await sw.evaluate(async (id) => chrome.tabs.sendMessage(id, { type: 'lucid:panel', tab: 'contents' }), tab); await wait(pg, 600);
const tabsOff = await pg.evaluate(() => [...document.getElementById('lucid-page-panel-host').shadowRoot.querySelectorAll('.tabs [role=tab]')].map((b) => b.textContent).join('|'));
const onTab = (await onPage(pg)).panelTab;
check(!/Summary/.test(tabsOff) && onTab === 'Outline', `page panel: no Summary tab, opens on Outline (${tabsOff} / ${onTab})`);
await pg.evaluate(() => document.getElementById('lucid-page-panel-host').shadowRoot.querySelector('.head .icon').click());
// Settings shows the same switch and hides the AI sections.
const op = await ctx.newPage(); watch(op);
await op.setViewportSize({ width: 1280, height: 720 });
await op.goto(`${ext}/options.html`); await wait(op, 900);
const so = () => op.evaluate(() => ({ on: document.getElementById('ai-on').checked, body: !document.getElementById('ai-body').hidden,
  nav: [...document.querySelectorAll('nav.side [data-pane]')].filter((b) => !b.hidden).map((b) => b.textContent).join('|') }));
let st = await so();
check(!st.on && !st.body && !/AI instructions|Language/.test(st.nav), `Settings with AI off: switch off, AI sections hidden (${JSON.stringify(st)})`);
await op.screenshot({ path: path.join(out, '21-settings-ai-off.png') });
await op.click('#ai-on'); await wait(op, 500);
st = await so();
check(st.on && st.body && /AI instructions/.test(st.nav) && /Language/.test(st.nav), `turning it on in Settings shows them again (${JSON.stringify(st)})`);
await op.screenshot({ path: path.join(out, '20-settings-ai-on.png') });
pp = await openPopup(tab);
const back2 = await pp.evaluate(() => ({ ai: document.getElementById('ai').checked }));
check(back2.ai, `the popup follows Settings (${JSON.stringify(back2)})`);
await pp.close(); await op.close();
await sw.evaluate(async (id) => chrome.tabs.sendMessage(id, { type: 'lucid:open' }), tab); await wait(pg, 900);
const again = await R((r) => ({ acts: !r.querySelector('.lucid-acts').hidden, hint: !r.querySelector('.lucid-aihint').hidden }));
check(again.acts && !again.hint, `AI back on: Summary returns, the hint stays gone (${JSON.stringify(again)})`);
await sw.evaluate(async (id) => chrome.tabs.sendMessage(id, { type: 'lucid:close' }), tab); await wait(pg, 600);

// 8. A page Lucid can't run on.
const pc = await ctx.newPage();
await pc.goto('chrome://version');
pp = await openPopup(await sw.evaluate(async () => (await chrome.tabs.query({})).find((t) => t.url.startsWith('chrome://version')).id));
v = await view(pp);
check(v.readerOff && /can't run/.test(v.desc) && v.listenOff && v.guideOff && v.panelOff, `browser pages: everything but the tools-on-page button is off (${v.desc})`);
await shot(pp, '06-popup-cant-run.png');

check(errors.length === 0, `no errors (${errors.join(' | ')})`);
await ctx.close();
server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
