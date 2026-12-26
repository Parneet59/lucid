// The green "Lucid is active" dot on the toolbar icon: when it appears and clears, and what it looks like.
// Usage: node tests/active-dot.mjs <outDir>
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

// Record every setIcon call (headless Chrome has no toolbar to look at).
await sw.evaluate(() => {
  self.__icons = [];
  const orig = chrome.action.setIcon.bind(chrome.action);
  chrome.action.setIcon = async (d) => {
    let png = null;
    if (d.imageData) {
      const img = d.imageData[32]; const c = new OffscreenCanvas(32, 32); c.getContext('2d').putImageData(img, 0, 0);
      const b = await c.convertToBlob(); const buf = new Uint8Array(await b.arrayBuffer()); let s = ''; for (const x of buf) s += String.fromCharCode(x); png = btoa(s);
    }
    self.__icons.push({ tabId: d.tabId, dot: !!d.imageData, png });
    return orig(d);
  };
});
const last = (id) => sw.evaluate((id) => [...self.__icons].reverse().find((x) => x.tabId === id) ?? null, id);
const pg = await ctx.newPage(); watch(pg);
await pg.goto(url + 'article.html'); await wait(pg, 600);
const tab = await tabIdOf(url + 'article.html');
let s = await last(tab);
check(!s || !s.dot, `before the click: no dot (${JSON.stringify(s && { dot: s.dot })})`);
await (await openPopup(tab)).close(); await wait(pg, 500);
s = await last(tab);
check(s?.dot === true, 'after the click (popup opens, Lucid starts): the green dot');
// Another tab stays plain.
const pg2 = await ctx.newPage(); watch(pg2);
await pg2.goto(url + 'images.html'); await wait(pg2, 800);
const tab2 = await tabIdOf(url + 'images.html');
check(!(await last(tab2))?.dot, 'another tab keeps the plain icon');
// Reload: Lucid isn't running any more, so the dot goes.
await pg.reload(); await wait(pg, 1200);
s = await last(tab);
check(s?.dot === false, 'after a reload (Lucid not running): the dot clears');
// Lucid on every site: the dot shows on load, no click.
await sw.evaluate(() => chrome.scripting.registerContentScripts([{ id: 'lucid-test-everywhere', matches: ['*://*/*'], js: ['content.js'], runAt: 'document_idle' }]));
const every = await sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((x) => x.id));
await pg2.reload(); await wait(pg2, 1500);
check((await last(tab2))?.dot === true, `with Lucid on every site, the dot shows without a click (${every.join(',')})`);
// Save the real icon for the after shots.
const png = (await last(tab2))?.png;
if (png) writeFileSync(path.join(out, 'icon-32-dot.png'), Buffer.from(png, 'base64'));
check(errors.length === 0, `no errors (${errors.join(' | ')})`);
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
