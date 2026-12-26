// Selection toolbar + AI card while the reading guide is on, with real mouse drags.
// Reader View and the original page × Tinted line/Focus window × follows cursor on/off. Usage: node tests/guide-select.mjs [outDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || '/tmp/guide-select'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { const d = readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1))); r.writeHead(200, { 'content-type': q.url.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
const page = await ctx.newPage(); await page.goto(url);
const send = (msg) => sw.evaluate(async ([u, msg]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); return chrome.tabs.sendMessage(t.id, msg); }, [url, msg]);
await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); }, url);
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const guides = [
  ['line, follows cursor', { style: 'ruler', lineWidth: 1000, mode: 'follow' }],
  ['line, fixed', { style: 'ruler', lineWidth: 1000, mode: 'fixed', position: 50 }],
  ['focus + dim, follows cursor', { style: 'focus', focusWidth: 1000, mode: 'follow' }],
  ['focus + dim, fixed', { style: 'focus', focusWidth: 1000, mode: 'fixed', position: 50 }],
  ['focus window, narrow, follows cursor', { style: 'focus', focusWidth: 420, mode: 'follow' }],
];
for (const surface of ['reader', 'page']) {
  if (surface === 'reader') { await send({ type: 'lucid:open' }); await page.waitForTimeout(900); }
  const host = surface === 'reader' ? 'lucid-reader-host' : 'lucid-page-tools-host';
  for (const [name, g] of guides) {
    await sw.evaluate(async (g) => { const settings = (await chrome.storage.local.get("settings")).settings ?? {}; settings.ruler = { ...(settings.ruler ?? {}), lineHeight: 56, focusHeight: 56, ...g }; await chrome.storage.local.set({ settings }); }, g);
    await send({ type: 'lucid:ruler', on: false }); await page.waitForTimeout(100);
    await send({ type: 'lucid:ruler', on: true }); await page.waitForTimeout(300);
    const r = await page.evaluate((surface) => {
      const ps = surface === 'reader' ? [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-body p')] : [...document.querySelectorAll('p')];
      const p = ps[2]; p.scrollIntoView({ block: 'center' }); const b = p.getBoundingClientRect();
      return { x: b.left, y: b.top, w: b.width };
    }, surface);
    await page.waitForTimeout(200);
    await page.mouse.click(4, 790); await page.waitForTimeout(100);
    await page.mouse.move(r.x + 2, r.y + 6); await page.mouse.down();
    await page.mouse.move(r.x + r.w * 0.6, r.y + 6, { steps: 10 }); await page.mouse.up();
    await page.waitForTimeout(300);
    const st = await page.evaluate((host) => {
      const root = document.getElementById(host)?.shadowRoot; const bar = root?.querySelector('.lucid-selbar');
      const guideOn = !!document.getElementById('lucid-ruler-host');
      const sel = (root?.getSelection?.() ?? getSelection()).toString() || getSelection().toString();
      return { guideOn, bar: !!bar && !bar.hidden, sel: sel.length };
    }, host);
    check(st.guideOn && st.sel > 10 && st.bar, `${surface}, ${name}: drag selects text and the toolbar shows (${JSON.stringify(st)})`);
    let card = false;
    if (st.bar) {
      const btn = await page.evaluate((host) => { const b = document.getElementById(host).shadowRoot.querySelector('.lucid-selbar [data-action="explain"], .lucid-selbar [data-action="define"]'); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, host);
      await page.mouse.click(btn.x, btn.y); await page.waitForTimeout(500);
      card = await page.evaluate((host) => { const c = document.getElementById(host).shadowRoot.querySelector('.lucid-explain-card'); return !!c && !c.hidden && c.getBoundingClientRect().height > 40; }, host);
      const op = () => page.evaluate(() => getComputedStyle(document.getElementById('lucid-ruler-host')).opacity);
      const during = await op();
      check(during === '0', `${surface}, ${name}: the guide steps aside while the card is open (opacity ${during})`);
      if (name.startsWith('focus + dim, follows')) await page.screenshot({ path: path.join(out, `${surface}-${name.replace(/\W+/g, '-')}.png`) });
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      // Esc closes the card and its toolbar together (user, 2026-12-22); a second Esc would close Reader View.
      const barUp = await page.evaluate((host) => { const b = document.getElementById(host)?.shadowRoot?.querySelector('.lucid-selbar'); return !!b && !b.hidden; }, host);
      check(!barUp, `${surface}, ${name}: Esc closes the card and its toolbar`);
      await page.mouse.click(4, 790); await page.waitForTimeout(400);
      const after = await op();
      check(after === '1', `${surface}, ${name}: the guide comes back when the card and toolbar close (opacity ${after})`);
    }
    check(card, `${surface}, ${name}: a real click on Explain opens the AI card`);
  }
  await send({ type: 'lucid:ruler', on: false });
  if (surface === 'reader') { await send({ type: 'lucid:close' }); await page.waitForTimeout(500); }
}
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
