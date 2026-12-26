// The on-page panel (Summary, Outline, Highlights), docked and floating, with after shots.
// Usage: node tests/panel-shots.mjs <outDir> [distDir]   Env: SCHEME=dark
// Usage: node tests/popup-shots.mjs <outDir> [distDir]   Env: SCHEME=dark
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const out = process.argv[2] ?? 'test-results/panel';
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
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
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

const pg = await ctx.newPage(); watch(pg);
await pg.goto(url + 'article.html');
const tab = await tabIdOf(url + 'article.html');
const send = (req) => sw.evaluate(async ([id, r]) => chrome.tabs.sendMessage(id, r), [tab, req]);
await (await openPopup(tab)).close();
// Two highlights, one with a note.
const mark = async (n, from, to) => {
  await pg.evaluate(([n, from, to]) => {
    const p = [...document.querySelectorAll('p')][n];
    p.scrollIntoView({ block: 'center' });
    const range = document.createRange(); range.setStart(p.firstChild, from); range.setEnd(p.firstChild, to);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
    const r = range.getBoundingClientRect();
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: r.left + 5, clientY: r.top + 5 }));
  }, [n, from, to]);
  await wait(pg, 250);
  await pg.keyboard.press('h'); await wait(pg, 300);
  await pg.keyboard.press('Escape'); await wait(pg, 200);
};
await mark(1, 0, 90);
await mark(3, 13, 120);
await pg.evaluate(() => window.scrollTo(0, 0));
const P = (fn) => pg.evaluate((f) => new Function('r', `return (${f})(r)`)(document.getElementById('lucid-page-panel-host').shadowRoot), String(fn));
const shotAll = async (prefix) => {
  for (const t of ['contents', 'highlights']) {
    await send({ type: 'lucid:panel', tab: t }); await wait(pg, 500);
    await pg.mouse.move(900, 400);
    await pg.screenshot({ path: path.join(out, `${prefix}-${t}.png`) });
  }
};
await shotAll('1-docked');
await send({ type: 'lucid:panel', tab: 'contents' }); await wait(pg, 600);
await P((r) => r.querySelector('[data-tab="highlights"]').click());
await wait(pg, 90);
const mid = await P((r) => ({ t: getComputedStyle(r.querySelector('.content')).transform, ind: getComputedStyle(r.querySelector('.ind')).transform }));
await wait(pg, 400);
const end = await P((r) => { const b = r.querySelector('[data-tab="highlights"]'); const i = r.querySelector('.ind'); return { t: getComputedStyle(r.querySelector('.content')).transform, indX: new DOMMatrix(getComputedStyle(i).transform).m41, bx: b.offsetLeft, iw: i.offsetWidth, bw: b.offsetWidth }; });
check(mid.t !== 'none' && end.t === 'none' && end.indX === end.bx && end.iw === end.bw, `switching tabs pushes the content in and slides the underline (${JSON.stringify({ mid, end })})`);
// A note on the first highlight via its icon.
await send({ type: 'lucid:panel', tab: 'highlights' }); await wait(pg, 400);
await P((r) => r.querySelector('[data-act="note"]').click()); await wait(pg, 200);
await pg.keyboard.type('Key claim for the essay');
await P((r) => r.querySelector('[data-act="save-note"]').click()); await wait(pg, 400);
await pg.screenshot({ path: path.join(out, '1-docked-highlights-note.png') });
const g = await P((r) => {
  const p = r.querySelector('.panel').getBoundingClientRect(); const cs = getComputedStyle(r.querySelector('.panel'));
  const li = r.querySelector('.lucid-hl-list > li'); const lcs = getComputedStyle(li);
  return { top: p.top, bottom: Math.round(innerHeight - p.bottom), left: p.left, shadow: cs.boxShadow, radius: cs.borderRadius,
    liBg: lcs.backgroundImage, liRadius: lcs.borderRadius, bar: lcs.backgroundSize || lcs.backgroundImage,
    icons: [...li.querySelectorAll('.lucid-hl-actions button')].map((b) => `${b.title || b.textContent}:${!!b.querySelector('svg')}`),
    tabs: [...r.querySelectorAll('.tabs button')].map((b) => [b.textContent, b.getBoundingClientRect().height]),
    note: li.querySelector('.lucid-hl-note-text')?.textContent };
});
check(g.top === 0 && g.bottom === 0 && g.left === 0 && g.shadow !== 'none' && g.radius === '0px', `panel is flush with the window, soft shadow, no corners (${JSON.stringify(g)})`);
// The color bar is a 4px stripe painted in the highlight's own tint (same as the article).
check(/linear-gradient/.test(g.liBg) && g.liRadius === '0px' && g.icons.join() === 'Edit note:true,Delete highlight:true' && g.note === 'Key claim for the essay', 'highlights: plain square bar, no box, icon actions with tooltips');
check(g.tabs.every(([, hgt]) => hgt <= 48) && g.tabs.map(([t]) => t).join('|') === 'Outline|Highlights2', `tabs are one line each (${JSON.stringify(g.tabs)})`);
const bullets = await P((r) => [...r.querySelectorAll('.lucid-keypoints li')].length);
const margin = await pg.evaluate(() => document.documentElement.style.marginLeft);
check(margin === '300px', `docked: the page moves over by exactly the panel's width (${margin}, ${bullets} points)`);
// Float.
await P((r) => r.querySelector('[data-act=mode]').click()); await wait(pg, 500);
await shotAll('2-float');
check(await pg.evaluate(() => !document.documentElement.style.marginLeft), 'float: the page stays put');
await P((r) => r.querySelector('[data-act=mode]').click()); await wait(pg, 300);
// Delete via the trash icon.
await send({ type: 'lucid:panel', tab: 'highlights' }); await wait(pg, 300);
await P((r) => r.querySelectorAll('[data-act="remove"]')[1].click()); await wait(pg, 400);
check((await P((r) => r.querySelectorAll('.lucid-hl-list > li').length)) === 1, 'the trash icon deletes a highlight');
// Reading view's side panel: same look as the page panel, floating over the article.
await send({ type: 'lucid:open' }); await wait(pg, 900);
const R = (fn) => pg.evaluate(`(${fn})(document.getElementById('lucid-reader-host').shadowRoot)`);
const colLeft = () => R((r) => Math.round(r.querySelector('.lucid-article').getBoundingClientRect().left));
const before = await colLeft();
await send({ type: 'lucid:panel', tab: 'contents' }); await wait(pg, 600);
const box = await R((r) => { const s = r.querySelector('.lucid-side'), b = s.getBoundingClientRect(), cs = getComputedStyle(s);
  return { open: !s.hidden, left: b.left, top: b.top, bottom: innerHeight - b.bottom, w: b.width, radius: cs.borderTopRightRadius, shadow: cs.boxShadow, bg: cs.backgroundColor, page: getComputedStyle(r.querySelector('.lucid-scroller')).backgroundColor,
    tab: s.querySelector('[role=tab].on')?.dataset.tab, ind: s.querySelector('.lucid-side-ind').style.width }; });
check(box.open && box.tab === 'contents', 'popup Outline opens the reader panel on Outline');
check(box.left === 0 && box.top === 52 && box.bottom === 0 && box.w === 300, `from under the header to the bottom, 300 wide (${JSON.stringify(box)})`);
check(box.radius === '0px' && box.shadow !== 'none' && box.bg === 'rgb(255, 255, 255)', `no radius, soft shadow, white on a light theme (user, 2026-12-22) (${box.bg} on ${box.page})`);
check(box.ind && box.ind !== '0px', 'underline sits under the open tab');
const bar = await pg.evaluate(() => { const d = document.getElementById('lucid-dock-host')?.shadowRoot?.querySelector('.dock.rail'); return d ? Math.round(d.getBoundingClientRect().left) : -1; });
check(bar === 0, `the header bar spans the window above the panel (${bar})`);
check((await colLeft()) === before, `floats: the article doesn't move (${before})`);
await pg.mouse.move(900, 400); await wait(pg, 200);
await pg.screenshot({ path: path.join(out, '3-reader-side-outline.png') });
for (const t of ['light', 'dark', 'contrast', 'lowdark', 'custom']) {
  await sw.evaluate(async (t) => chrome.storage.local.set({ appearance: t === 'custom'
    ? { theme: 'draft', custom: [], draft: { bg: '#f4f5f7', fg: '#1e1e1e', accent: '#4f46e5' } } : { theme: t, custom: [] } }), t);
  await wait(pg, 500);
  await pg.screenshot({ path: path.join(out, `5-theme-${t}.png`) });
}
await sw.evaluate(async () => chrome.storage.local.set({ appearance: { theme: 'default', custom: [] } })); await wait(pg, 400);
await R((r) => r.querySelector('.lucid-side [data-tab="highlights"]').click()); await wait(pg, 120);
await pg.screenshot({ path: path.join(out, '4-reader-side-push-mid.png') });
await wait(pg, 400);
await pg.screenshot({ path: path.join(out, '4-reader-side-highlights.png') });
const hl = await R((r) => ({ tab: r.querySelector('.lucid-side [data-tab="highlights"]').textContent, acts: [...r.querySelectorAll('.lucid-side .lucid-hl-actions button')].map((b) => b.title || b.textContent).slice(0, 2).join(',') }));
check(hl.acts === 'Add note,Delete highlight' || hl.acts === 'Edit note,Delete highlight', `highlights have the icon actions (${hl.tab}; ${hl.acts})`);
await pg.keyboard.press('Escape'); await wait(pg, 300);
check(await R((r) => r.querySelector('.lucid-side').hidden), 'Esc closes the panel (reader stays open)');
check(await pg.evaluate(() => !!document.getElementById('lucid-reader-host')), 'reader still open after Esc');
await pg.keyboard.press('m'); await wait(pg, 400);
check(!(await R((r) => r.querySelector('.lucid-side').hidden)), 'M opens it again');
await R((r) => r.querySelector('.lucid-side-close').click()); await wait(pg, 300);
check(await R((r) => r.querySelector('.lucid-side').hidden), '× closes it');
const bar2 = await pg.evaluate(() => Math.round(document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dock.rail').getBoundingClientRect().left));
check(bar2 === 0, `closed: the header bar hasn't moved (${bar2})`);
await send({ type: 'lucid:close' }); await wait(pg, 500);
check(errors.length === 0, `no errors (${errors.join(' | ')})`);
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
