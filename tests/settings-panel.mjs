// All settings opens as a panel over the dimmed article: tabs with icons on the left, one tab at a time on the right
// (user's reference, 2026-12-24). Same page in a browser tab. Screenshots in test-results/settings-panel.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/settings-panel'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, t) => { console.log(`${c ? 'PASS' : 'FAIL'} ${t}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const ext = `chrome-extension://${new URL(sw.url()).host}`;
  const page = await ctx.newPage(); await page.goto(url);
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const send = async (msg) => { await sw.evaluate(async (m) => { const t = (await chrome.tabs.query({})).find((x) => x.url.startsWith('http://localhost')); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, msg); await page.waitForTimeout(600); };
  const dock = page.locator('#lucid-dock-host'), reader = page.locator('#lucid-reader-host');
  const frame = () => page.frames().find((f) => f.url().includes('options.html?embed=1'));
  const open = async () => { await dock.locator('.items > [data-dock="settings"]').click(); await page.waitForTimeout(1300); };
  const shown = () => dock.locator('.settings').evaluate((e) => !e.hidden);
  const TABS = ['ai', 'voice', 'a11y', 'sites', 'privacy', 'shortcuts', 'about'];
  await send({ type: 'lucid:open' }); await open();
  let f = frame();
  const g = await dock.evaluate((h) => { const r = h.shadowRoot, b = r.querySelector('.settings').getBoundingClientRect(); return { l: b.left, r: innerWidth - b.right, t: b.top, b: innerHeight - b.bottom, w: b.width, dim: getComputedStyle(r.querySelector('.scrim')).backgroundColor, top: document.elementFromPoint(20, 400)?.id }; });
  check(Math.abs(g.l - g.r) <= 1 && Math.abs(g.t - g.b) <= 1 && g.w === 960 && /0\.5\)/.test(g.dim) && g.top === 'lucid-dock-host', `a panel in the middle over the dimmed article (${JSON.stringify(g)})`);
  check(await dock.locator('.settings header button').evaluateAll((l) => l.map((b) => b.title).join()) === 'Close', 'only Close in the corner (user, 2026-12-24)');
  const look = () => f.evaluate(() => ({ tabs: [...document.querySelectorAll('.tabs button')].map((b) => [b.textContent, !!b.querySelector('svg path'), b.getAttribute('aria-selected')]), panes: [...document.querySelectorAll('.pane')].filter((p) => p.offsetHeight).map((p) => p.querySelector('h2').textContent) }));
  for (const k of TABS) {
    await f.click(`[data-pane="${k}"]`); await page.waitForTimeout(450);
    const s = await look(), on = s.tabs.filter((t) => t[2] === 'true');
    const fit = await f.evaluate(() => { const p = [...document.querySelectorAll('.pane')].find((x) => !x.hidden); const t = document.querySelector('.tabs .thumb').getBoundingClientRect(), b = document.querySelector('.tabs .on').getBoundingClientRect(); return p.scrollWidth <= p.clientWidth && Math.abs(t.top - b.top) < 1; });
    check(s.tabs.every((t) => t[1]) && on.length === 1 && s.panes.length === 1 && s.panes[0] === on[0][0] && fit, `${k}: one tab, its own title (${s.panes})`);
    await page.screenshot({ path: `${out}/${k}.png` });
  }
  // The keyboard: arrows move between the tabs, Esc closes, the gear has the focus again.
  await f.focus('.tabs .on'); await page.keyboard.press('ArrowDown'); await page.waitForTimeout(100);
  const first = (await look()).panes[0]; await page.keyboard.press('End'); const last = (await look()).panes[0];
  check(first === 'AI tools' && last === 'About', `arrow keys move between tabs (${first}, ${last})`);
  // Nothing behind can be used meanwhile.
  const top = await reader.evaluate((h) => h.shadowRoot.querySelector('.lucid-scroller').scrollTop);
  await page.mouse.move(60, 500); await page.mouse.wheel(0, 500); await page.waitForTimeout(300);
  check(await reader.evaluate((h) => h.inert) && await dock.locator('.dock').evaluate((e) => e.inert) && await reader.evaluate((h) => h.shadowRoot.querySelector('.lucid-scroller').scrollTop) === top, 'the article and toolbar behind stay put');
  await f.focus('.tabs .on'); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  const back = await dock.evaluate((h) => h.shadowRoot.activeElement?.dataset.dock);
  check(!(await shown()) && await reader.count() === 1 && back === 'settings' && !(await reader.evaluate((h) => h.inert)) && !(await dock.locator('.dock').evaluate((e) => e.inert)), `Esc closes only the panel (${back} has the focus)`);
  await page.keyboard.press('m'); await page.waitForTimeout(500);
  await open(); await dock.locator('[aria-label="Close settings"]').click(); await page.waitForTimeout(400); const byX = !(await shown());
  await open(); await page.mouse.click(40, 600); await page.waitForTimeout(400); const byOut = !(await shown());
  check(byX && byOut, `× and a click outside close it (${byX}, ${byOut})`);
  // The guide goes under the panel, and comes back.
  await send({ type: 'lucid:ruler', on: true }); await open();
  const order = () => page.evaluate(() => [...document.documentElement.children].map((e) => e.id).filter((x) => /^lucid-(ruler|guide-off|dock)/.test(x)).join());
  const under = await order(); await page.screenshot({ path: `${out}/guide.png` });
  await send({ type: 'lucid:ruler', on: true });
  const kept = await frame().evaluate(() => !!document.getElementById('key'));
  await dock.locator('[aria-label="Close settings"]').click(); await page.waitForTimeout(400); const after = await order();
  check(under.endsWith('lucid-dock-host') && after.endsWith('lucid-guide-off-host') && kept, `the reading guide stays under the panel (${under} | ${after})`);
  await send({ type: 'lucid:ruler', on: false });
  // Closing Reader View with the panel open leaves the page usable.
  await open(); await send({ type: 'lucid:close' });
  check(!(await page.evaluate(() => document.body.inert)), 'closing Reader View with it open leaves the page usable');
  await send({ type: 'lucid:settings' }); await page.waitForTimeout(800); const pageOff = await page.evaluate(() => document.body.inert);
  await page.screenshot({ path: `${out}/on-page.png` });
  await send({ type: 'lucid:open' }); await page.waitForTimeout(400); const gone = !(await dock.count()) || !(await shown()); await send({ type: 'lucid:close' });
  check(pageOff && gone && !(await page.evaluate(() => document.body.inert)), 'the same on the original page, and opening Reader View puts it away');
  // Small windows, dark.
  await send({ type: 'lucid:open' }); await page.emulateMedia({ colorScheme: 'dark' }); await open(); f = frame();
  await f.click('[data-pane="privacy"]'); await page.waitForTimeout(500); await page.screenshot({ path: `${out}/dark.png` });
  for (const [w, h] of [[900, 600], [640, 700], [390, 700]]) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400);
    let bad = [];
    for (const k of TABS) { await f.click(`[data-pane="${k}"]`); await page.waitForTimeout(60); if (await f.evaluate(() => { const p = [...document.querySelectorAll('.pane')].find((x) => !x.hidden); return p.scrollWidth > p.clientWidth || document.documentElement.scrollWidth > innerWidth; })) bad.push(k); }
    await f.click('[data-pane="voice"]'); await page.waitForTimeout(400); await page.screenshot({ path: `${out}/w${w}.png` });
    check(!bad.length, `${w}px wide: every tab fits (${bad.join() || 'all'})`);
  }
  // In a browser tab.
  const o = await ctx.newPage(); o.on('pageerror', (e) => errors.push(String(e))); await o.goto(`${ext}/options.html?pane=voice`); await o.waitForTimeout(1200);
  check(await o.locator('#pane-voice').isVisible() && !(await o.locator('#pane-ai').isVisible()), 'in a browser tab: the same panel, on the tab asked for');
  await o.screenshot({ path: `${out}/tab.png` });
  await o.click('[data-pane="ai"]'); await o.click('#ai-on'); await o.waitForTimeout(700); await o.click('[data-pane="voice"]'); await o.waitForTimeout(500);
  const t = await o.evaluate(() => [document.querySelector('.tabs .thumb').getBoundingClientRect().top - document.querySelector('.tabs .on').getBoundingClientRect().top, document.querySelector('#lang').offsetHeight === 0]);
  check(Math.abs(t[0]) < 1 && t[1], `with AI off the languages go too and the tint stays on the chosen one (${t})`);
  // Keyboard shortcuts shows what works now: Chrome's own keys, no AI rows with AI off, single letters on or off, and a search.
  await o.click('[data-pane="shortcuts"]'); await o.waitForTimeout(300);
  const keys = () => o.evaluate(() => { const rows = [...document.querySelectorAll('#keys-list .keys > div')].map((d) => [d.querySelector('dt').firstChild.textContent, [...d.querySelectorAll('kbd')].map((k) => k.textContent).join('+') || d.querySelector('dd').textContent]); return { rows: Object.fromEntries(rows), n: rows.length, off: document.querySelectorAll('#keys-list .off').length, groups: [...document.querySelectorAll('#keys-list h3')].map((h) => h.textContent).join('|') }; });
  const real = await o.evaluate(async () => (await chrome.commands.getAll()).find((c) => c.name === 'toggle-reader').shortcut);
  const k1 = await keys(); await o.click('#keys-list .note .link'); const at = await o.evaluate(() => document.activeElement.id); await o.click('#a-letters');
  await o.click('[data-pane="ai"]'); await o.click('#ai-on'); await o.waitForTimeout(500); await o.click('[data-pane="shortcuts"]'); await o.waitForTimeout(300); const k2 = await keys();
  check(k1.rows['Open or close Reader View'] === (real || 'Not set') && !k1.rows.Translate && k1.off === 0 && at === 'a-letters' && k2.n - k1.n === 5 && k2.off === 9 && k2.rows.Outline === 'Alt+Shift+O+M', `shortcuts follow Chrome, AI tools and the letters switch (${JSON.stringify(k2)})`);
  await o.fill('#keys-find', 'paragraph'); const f1 = await keys(); await o.fill('#keys-find', 'zzz'); const f2 = await o.textContent('#keys-none');
  await o.press('#keys-find', 'Escape'); const f3 = await keys();
  check(f1.n === 2 && f1.groups === 'Listen' && /zzz/.test(f2) && f3.n === k2.n, `search finds shortcuts and Esc clears it (${f1.n}, ${f2}, ${f3.n})`);
  await o.click('[data-pane="privacy"]'); await o.waitForTimeout(400);
  await o.locator('#pane-privacy').evaluate((e) => { e.scrollTop = e.scrollHeight; }); await o.waitForTimeout(200); await o.screenshot({ path: `${out}/privacy-end.png` });
  check(errors.length === 0, `no errors (${errors.join(' | ')})`);
} catch (e) { check(false, String(e)); }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
