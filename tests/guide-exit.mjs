// Exiting Reader View turns the Reading guide off if it was turned on in there, by every way in and
// out, and leaves it on if it was already on for the web page.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync('dist', dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>']; manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 720 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  await sw.evaluate(() => chrome.storage.local.set({ settings: { pageToolbar: true } }));
  const page = await ctx.newPage(); await page.goto(url);
  const send = async (msg) => { await sw.evaluate(async ([u, m]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, [url, msg]); await page.waitForTimeout(500); };
  const there = async (id) => (await page.locator(id).count()) === 1;
  const guide = async () => { const [g, b] = [await there('#lucid-ruler-host'), await there('#lucid-guide-off-host')]; return g === b ? g : `guide ${g}, button ${b}`; };
  const reader = () => there('#lucid-reader-host');
  const tool = (key) => page.locator(`#lucid-dock-host [data-dock="${key}"]`).first();
  const start = {
    'the header button': async () => { await tool('ruler').click(); await page.waitForTimeout(400); await page.keyboard.press('Escape'); await page.waitForTimeout(300); },
    'the popup or shortcut': () => send({ type: 'lucid:ruler' }),
  };
  const exit = {
    'the × button': async () => { await page.locator('#lucid-dock-host .items button.close').click(); },
    Esc: () => page.keyboard.press('Escape'),
    'the popup or shortcut': () => send({ type: 'lucid:toggle' }),
  };
  for (const [a, on] of Object.entries(start)) for (const [b, off] of Object.entries(exit)) {
    await send({ type: 'lucid:open' }); await on();
    const was = await guide(); await off(); await page.waitForTimeout(400);
    check(was === true && !(await reader()) && (await guide()) === false, `on in Reader View with ${a}, exit with ${b}: the guide goes off (${was}, ${await guide()})`);
  }
  for (const [b, off] of Object.entries(exit)) {
    await send({ type: 'lucid:ruler', on: true }); await send({ type: 'lucid:open' });
    const was = await guide(); await off(); await page.waitForTimeout(400);
    check(was === true && !(await reader()) && (await guide()) === true, `on for the web page first, exit with ${b}: the guide stays (${was}, ${await guide()})`);
    await send({ type: 'lucid:ruler', on: false });
  }
  await send({ type: 'lucid:ruler', on: true }); await send({ type: 'lucid:open' });
  await page.locator('#lucid-guide-off-host button').click(); await page.waitForTimeout(300);
  await send({ type: 'lucid:toggle' });
  check((await guide()) === false, 'turned off in Reader View: it stays off on the web page');
  await send({ type: 'lucid:open' }); await send({ type: 'lucid:toggle' }); await send({ type: 'lucid:ruler', on: true });
  await page.waitForTimeout(400);
  check((await guide()) === true, 'turned on for the web page after Reader View: it stays on');
} catch (e) { console.error(e); failed++; }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
