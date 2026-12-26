// First-time tips in Reader View (user, 2026-12-26): an arrow to the tools, then one to the text for the AI tools.
// Once for each person; Settings → About shows them again.
// Usage: node tests/tour.mjs [outDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || 'test-results/tour'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => r.end(readFileSync('tests/fixtures/article.html'))).listen(0);
const url = `http://localhost:${server.address().port}/`;
let fails = 0; const check = (ok, t) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${t}`); if (!ok) fails++; };
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(6000);
try {
  const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e))); await page.goto(url);
  const send = (msg) => sw.evaluate(async ([u, msg]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, msg); }, [url, msg]);
  const wait = (ms) => page.waitForTimeout(ms);
  const seen = () => sw.evaluate(async () => (await chrome.storage.local.get('tourSeen')).tourSeen ?? null);
  const fresh = () => sw.evaluate(() => chrome.storage.local.remove('tourSeen'));
  const open = async () => { await send({ type: 'lucid:open' }); await wait(1500); };
  const close = async () => { await send({ type: 'lucid:close' }); await wait(500); };
  // Where everything is: the tip shown, its box, the arrow's tip and what it should point at.
  const look = () => page.evaluate(() => {
    const r = document.getElementById('lucid-reader-host')?.shadowRoot, t = r?.querySelector('.lucid-tour.on');
    if (!t) return null;
    const box = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const p = t.querySelector(`.lucid-tour-arrow.${t.dataset.point} .head:not(.halo)`).getBoundingClientRect(), left = t.dataset.point === 'left';
    return { title: t.querySelector('strong').textContent, count: t.querySelector('.lucid-tour-count').textContent, next: t.querySelector('.lucid-tour-next').textContent, card: box(t.querySelector('.lucid-tour-card')),
      point: t.dataset.point, tip: left ? { x: p.left, y: p.top + p.height / 2 } : { x: p.left + p.width / 2, y: p.top },
      tools: box(document.getElementById('lucid-dock-host').shadowRoot.querySelector('.items')), body: box(r.querySelector('.lucid-body')), focus: r.activeElement?.className ?? '' };
  });
  const T = page.locator('#lucid-reader-host .lucid-tour.on'), D = page.locator('#lucid-dock-host');
  const onScreen = (c, w = 1280, h = 800) => c.l >= 0 && c.t >= 0 && c.r <= w && c.b <= h;
  const shot = (n) => page.screenshot({ path: path.join(out, `${n}.png`) });

  await open();
  let s = await look();
  check(s?.title === 'Your reading tools are here' && s.count === '1 of 2' && s.next === 'Next', `the first Reader View starts with the tools (${JSON.stringify(s && [s.title, s.count, s.next])})`);
  check(s.point === 'up' && s.tip.x > s.tools.l && s.tip.x < s.tools.r && s.tip.y >= s.tools.b && s.tip.y < s.tools.b + 40 && onScreen(s.card), `the arrow ends just under the tools (${JSON.stringify([s.tip, s.tools])})`);
  check(/lucid-scroller/.test(s.focus), 'the keyboard stays with the article');
  await wait(1000); await shot('1-tools');
  await T.locator('.lucid-tour-next').click(); await wait(700);
  s = await look();
  check(s?.title === 'Select any text for AI help' && s.count === '2 of 2' && s.next === 'Got it', `Next: the AI tools (${s?.title})`);
  check(s.point === 'left' && s.tip.x >= s.body.r && s.tip.x < s.body.r + 30 && s.card.l > s.body.r && onScreen(s.card), 'it sits beside the text, pointing at it, and covers none of it');
  await wait(1000); await shot('2-text');
  // Little room under the text: the card goes above it.
  await page.setViewportSize({ width: 1280, height: 540 }); await wait(500); s = await look();
  check(s?.point === 'left' && onScreen(s.card, 1280, 540) && s.tip.x < s.card.l && s.card.b < s.tip.y, `a low window: the card is above, the arrow still at the text (${JSON.stringify(s && [s.card, s.tip])})`);
  await wait(1000); await shot('2-text-low'); await page.setViewportSize({ width: 1280, height: 800 });
  await page.mouse.move(500, 600); await page.mouse.wheel(0, 900); await wait(600); s = await look();
  check(!!s && onScreen(s.card), 'it stays with the text on screen while scrolling');
  await T.locator('.lucid-tour-next').click(); await wait(400);
  check(!(await look()) && await seen() === true, 'Got it ends them, and that is remembered');
  await close(); await open();
  check(!(await look()), 'they do not come back');
  await close();

  await fresh(); await open(); await page.keyboard.press('Escape'); await wait(400);
  check(!(await look()) && await seen() === true && await page.locator('#lucid-reader-host').count() === 1, 'Esc closes the tips and Reader View stays');
  await close();

  await fresh(); await open(); await D.locator('[data-dock="aa"]').click(); await wait(700);
  check(!(await look()), 'using a tool puts the tip away while its panel is open');
  await page.keyboard.press('Escape'); await wait(900); s = await look();
  check(s?.count === '2 of 2', 'and the second comes once the panel is closed');
  await page.evaluate(() => { const r = document.getElementById('lucid-reader-host').shadowRoot; const p = r.querySelectorAll('.lucid-body p')[1]; const g = document.createRange(); g.setStart(p.firstChild, 13); g.setEnd(p.firstChild, 40); const q = r.getSelection(); q.removeAllRanges(); q.addRange(g); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });
  await wait(700);
  check(!(await look()) && await seen() === true, 'selecting text ends them');
  await page.keyboard.press('Escape'); await close();

  // AI tools off: only the first.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, aiTools: false } }); });
  await fresh(); await open(); s = await look();
  check(s?.next === 'Got it' && s.count === '', 'AI tools off: only the tools, with no second tip');
  await T.locator('.lucid-tour-next').click(); await wait(900); check(!(await look()) && await seen() === true, 'and it ends there'); await close();
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, aiTools: true } }); });

  // Again, from Settings over the article.
  await open(); await D.locator('[data-dock="settings"]').click(); await wait(1200);
  const f = page.frames().find((x) => x.url().includes('options.html'));
  const tap = (s) => f.evaluate((s) => document.querySelector(s).click(), s);
  await tap('#t-about'); await wait(400); await shot('3-settings'); await tap('#tips-again'); await wait(500);
  check(/once Settings is closed/.test(await f.locator('#tips-state').innerText()) && !(await look()), 'Settings → About: Show the tips again');
  await shot('3-settings');
  await page.keyboard.press('Escape'); await wait(1200);
  check((await look())?.count === '1 of 2', 'they start again once Settings is closed');
  // Left alone: seen after a few seconds.
  await wait(3500); check(await seen() === true, 'left on screen, they count as seen'); await close();

  // Themes, a narrow window and Reduce motion.
  const theme = (t) => sw.evaluate(async (t) => { const { appearance } = await chrome.storage.local.get('appearance'); await chrome.storage.local.set({ appearance: { ...appearance, theme: t } }); }, t);
  for (const t of ['sepia', 'dark', 'contrast', 'lowglare']) {
    await theme(t); await fresh(); await open();
    const c = await page.evaluate(() => { const e = document.getElementById('lucid-reader-host').shadowRoot; const lum = (v) => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = v; x.fillRect(0, 0, 1, 1); const [r, g, b] = [...x.getImageData(0, 0, 1, 1).data].map((n) => { n /= 255; return n <= .03928 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; }; const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return +((x + .05) / (y + .05)).toFixed(1); };
      const k = getComputedStyle(e.querySelector('.lucid-tour-card')), page_ = getComputedStyle(e.querySelector('.lucid-scroller')).backgroundColor; return { text: cr(k.color, k.backgroundColor), arrow: cr(getComputedStyle(e.querySelector('.lucid-tour-arrow')).color, page_) }; });
    check(c.text >= 4.5 && c.arrow >= 3, `${t}: readable (text ${c.text}:1, arrow ${c.arrow}:1)`);
    await shot(`theme-${t}`); await T.locator('.lucid-tour-next').click(); await wait(600); await shot(`theme-${t}-2`); await close();
  }
  await theme('default'); await fresh(); await page.setViewportSize({ width: 560, height: 700 }); await open(); s = await look();
  check(!!s && onScreen(s.card, 560, 700) && s.tip.x > s.tools.l && s.tip.x < s.tools.r, 'narrow window: the first tip fits');
  await shot('narrow-1'); await T.locator('.lucid-tour-next').click(); await wait(1600); s = await look();
  check(s?.point === 'up' && onScreen(s.card, 560, 700), 'narrow window: the second goes below the first lines of the text'); await shot('narrow-2'); await close();
  await page.emulateMedia({ reducedMotion: 'reduce' }); await fresh(); await open();
  check(await page.evaluate(() => [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-tour *')].every((e) => getComputedStyle(e).animationName === 'none')) && !!(await look()), 'Reduce motion: the arrow is there and still');
  await shot('still'); await close();
  await page.emulateMedia({ reducedMotion: null }); await page.setViewportSize({ width: 1280, height: 800 });

  // From Lucid's popup, which draws over the first tip: it closes itself, and the tips wait while it's open.
  await fresh(); await page.bringToFront();
  const extId = sw.url().split('/')[2];
  // The real popup on the icon; Playwright doesn't list it as a page, so it's driven over DevTools.
  const cdp = await ctx.browser()?.newBrowserCDPSession().catch(() => null) ?? await ctx.newCDPSession(page);
  const popups = () => sw.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ['POPUP'] })).length);
  const openPopup = async () => { await page.bringToFront(); await sw.evaluate(() => chrome.action.openPopup()); await wait(1500); };
  const inPopup = async (js) => {
    const { targetInfos } = await cdp.send('Target.getTargets');
    const t = targetInfos.find((x) => x.url === `chrome-extension://${extId}/popup.html`);
    if (!t) throw new Error(`no popup among ${targetInfos.map((x) => x.url).join()}`);
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: false });
    const got = new Promise((res) => { const on = (e) => { if (e.sessionId === sessionId) { cdp.off('Target.receivedMessageFromTarget', on); res(JSON.parse(e.message).result?.result?.value); } }; cdp.on('Target.receivedMessageFromTarget', on); setTimeout(res, 2000); });
    await cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: js, returnByValue: true, userGesture: true } }) }).catch(() => {});
    return got;
  };
  await openPopup();
  check(await popups() === 1, 'the popup opens on the icon');
  await inPopup("document.getElementById('reader').click()"); await wait(1500);
  check(await popups() === 0 && (await look())?.count === '1 of 2', 'Start reading, the first time: the popup closes and the first tip shows');
  await openPopup(); await wait(3500);
  check(await popups() === 1 && !(await look()) && await seen() === null, 'opened again by hand: the tip waits behind it, and does not count as seen');
  await inPopup('window.close()'); await wait(800);
  check((await look())?.count === '1 of 2', 'and comes back once the popup is closed');
  await openPopup(); await inPopup("document.getElementById('reader').click()"); await wait(800);
  check(await seen() === null && await popups() === 1 && await page.locator('#lucid-reader-host').count() === 0, 'back to the original page from the popup: the tips wait for next time');
  await inPopup("document.getElementById('reader').click()"); await wait(1500); check((await look())?.count === '1 of 2', 'and they are there next time');
  await T.locator('.lucid-tour-next').click(); await wait(700); await T.locator('.lucid-tour-next').click(); await wait(400); await close();
  await openPopup(); await inPopup("document.getElementById('reader').click()"); await wait(1200);
  check(await popups() === 1 && await page.locator('#lucid-reader-host').count() === 1 && !(await look()), 'after the tips, the popup stays open as before');
  check(!errs.length, `no page errors ${errs.join()}`);
} catch (e) { console.error(e); fails++; }
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
