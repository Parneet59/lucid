// The page dock (style A, Clean white): collapsed, expanded, with a tool open, and lying flat.
// Usage: node tests/dock-shots.mjs <outDir>
// Usage: node tests/popup-shots.mjs <outDir> [distDir]   Env: SCHEME=dark
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const out = process.argv[2] ?? 'test-results/dock';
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
  channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: process.env.SCHEME === 'dark' ? 'dark' : 'light',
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
const D = (fn) => pg.evaluate((f) => new Function('r', `return (${f})(r)`)(document.getElementById('lucid-dock-host').shadowRoot), String(fn));
await sw.evaluate(() => chrome.storage.local.set({ dock: { x: 1180, y: 260 }, dockExpanded: false }));
await (await openPopup(tab)).close();
await send({ type: 'lucid:dock', on: true }); await wait(pg, 1600);
const clip = async (name, pad = 24) => {
  await pg.mouse.move(600, 700); await wait(pg, 250);
  await D((r) => r.querySelectorAll('.hello, .tip').forEach((x) => x.remove()));
  const r = await D((r) => { const b = r.querySelector('.dock').getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; });
  await pg.screenshot({ path: path.join(out, name), clip: { x: r[0] - pad, y: r[1] - pad, width: r[2] + 2 * pad, height: r[3] + 2 * pad } });
};
const c = await D((r) => { const d = r.querySelector('.dock'); const b = d.getBoundingClientRect(); return { w: b.width, h: b.height, expanded: d.classList.contains('expanded') }; });
check(!c.expanded && c.w === c.h && c.w <= 52, `collapsed dock is a true circle (${JSON.stringify(c)})`);
await clip('1-collapsed.png');
await D((r) => r.querySelector('.dot').click()); await wait(pg, 600);
const e = await D((r) => {
  const d = r.querySelector('.dock').getBoundingClientRect(); const items = r.querySelector('.items').getBoundingClientRect();
  const chev = [...r.querySelectorAll('.tool > button.more')].map((b) => b.getBoundingClientRect());
  const icons = [...r.querySelectorAll('.items > button, .items > .tool > button:not(.more)')].map((b) => getComputedStyle(b).color);
  const read = getComputedStyle(r.querySelector('[data-dock="read"]')).backgroundColor;
  return { inside: chev.every((x) => x.right <= items.right + 0.5 && x.bottom <= items.bottom + 0.5 && x.right <= d.right - 1), n: chev.length, colors: [...new Set(icons)], read };
});
check(e.n === 1 && e.inside, `expanded: the guide's arrow sits inside the dock (Read aloud has none) (${JSON.stringify(e)})`);
check(e.colors.length === 1 && e.read === 'rgba(0, 0, 0, 0)', `one icon color; Reader View not filled (${JSON.stringify(e.colors)}, ${e.read})`);
await clip('2-expanded.png');
await send({ type: 'lucid:panel', tab: 'contents' }); await wait(pg, 700);
await clip('3-expanded-panel-open.png');
await pg.evaluate(() => document.getElementById('lucid-page-panel-host').shadowRoot.querySelector('.head .icon').click()); await wait(pg, 400);
// Near the bottom edge it lies flat.
await sw.evaluate(() => chrome.storage.local.set({ dock: { x: 640, y: 770 } }));
await send({ type: 'lucid:dock', on: false }); await wait(pg, 400);
await send({ type: 'lucid:dock', on: true }); await wait(pg, 1600);
const hz = await D((r) => { const d = r.querySelector('.dock'); const items = r.querySelector('.items').getBoundingClientRect(); return { h: d.classList.contains('h'), expanded: d.classList.contains('expanded'), inside: [...r.querySelectorAll('.tool > button.more')].every((b) => b.getBoundingClientRect().bottom <= items.bottom + 0.5 && b.getBoundingClientRect().right <= items.right + 0.5) }; });
check(hz.h && hz.expanded && hz.inside, `flat dock near the bottom; arrows inside (${JSON.stringify(hz)})`);
await clip('4-flat.png');
await D((r) => r.querySelector('.dot').click()); await wait(pg, 600);
const hc = await D((r) => { const b = r.querySelector('.dock').getBoundingClientRect(); return { w: b.width, h: b.height }; });
check(hc.w === hc.h && hc.w <= 52, `flat dock collapses to the same circle (${JSON.stringify(hc)})`);
check(errors.length === 0, `no errors (${errors.join(' | ')})`);
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
