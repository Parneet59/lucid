// The read-aloud player's ⋯ menu (user, 2026-12-22): voice, highlighting and your own voice key,
// in Reader View's header player and the web page's player. Appearance doesn't have them.
import { chromium } from 'playwright'; import path from 'node:path'; import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs'; import { tmpdir } from 'node:os';
const out = process.argv[2] || 'test-results/voice-menu'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
let fails = 0; const check = (ok, t) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${t}`); if (!ok) fails++; };
for (const scheme of ['light', 'dark']) {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, colorScheme: scheme, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
  const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e))); await page.goto(url);
  await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] });
    await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => { speechSynthesis.speak = (u) => { setTimeout(() => u.onstart?.(), 30); setTimeout(() => u.onend?.(), 60000); }; speechSynthesis.cancel = () => {}; } }); }, url);
  const send = (msg) => sw.evaluate(async ([u, msg]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); return chrome.tabs.sendMessage(t.id, msg); }, [url, msg]);
  const wait = (ms) => page.waitForTimeout(ms);
  const voiceSt = () => sw.evaluate(async () => (await chrome.storage.local.get('voice')).voice ?? {});
  const D = page.locator('#lucid-dock-host'), R = page.locator('#lucid-reader-host'), T = page.locator('#lucid-page-tools-host');
  const menuIn = (loc) => loc.locator('.lucid-vmenu');
  const inside = (b) => b && b.x >= 0 && b.y >= 0 && b.x + b.width <= 1280 && b.y + b.height <= 800;

  // Reader View: the header player.
  await send({ type: 'lucid:open' }); await wait(900);
  const more = D.locator('[data-dock="listen-more"]');
  check(await more.count() === 1, `${scheme} header player has the ⋯ button`);
  await more.click(); await wait(700);
  const menu = menuIn(R);
  check(await menu.isVisible(), `${scheme} ⋯ opens the menu`);
  check(inside(await menu.boundingBox()), `${scheme} menu inside the window ${JSON.stringify(await menu.boundingBox())}`);
  const names = await menu.locator('.vm-voice .name').allTextContents();
  check(names[0] === 'Automatic', `${scheme} voices listed (${names.length}: ${names.slice(0, 3)})`);
  check(await menu.locator('.vm-key').isVisible() && /voice key/.test(await menu.locator('.vm-key').textContent()), `${scheme} has the add-your-own-key button`);
  await page.screenshot({ path: `${out}/${scheme}-reader-menu.png` });
  // Matches the other panels: same header and section titles (user, 2026-12-22).
  const look = await menu.evaluate((m) => { const head = m.querySelector('.vm-head'), h3 = m.querySelector('h3'), sec = m.querySelector('section');
    const cs = (e) => getComputedStyle(e);
    return { title: head.querySelector('strong').textContent, titleSize: cs(head.querySelector('strong')).fontSize, headPad: cs(head).padding, headLine: cs(head).borderBottomWidth,
      h3: [cs(h3).fontSize, cs(h3).fontWeight, cs(h3).textTransform], secPad: cs(sec).padding, gap: Math.round(m.querySelector('.vm-list').getBoundingClientRect().top - h3.getBoundingClientRect().bottom) }; });
  check(look.title === 'Read aloud' && look.titleSize === '15px' && look.headPad === '12px 12px 12px 16px' && look.headLine === '1px'
    && look.h3.join() === '14px,650,none' && look.secPad === '14px 16px 12px' && look.gap >= 8, `${scheme} header and sections match the other panels ${JSON.stringify(look)}`);
  const thumbX = () => menu.locator('.vm-thumb').evaluate((t) => Math.round(t.getBoundingClientRect().left));
  const x0 = await thumbX();
  await menu.locator('[data-highlight="sentence"]').click(); await wait(60);
  const xMid = await thumbX(); await wait(400); const x1 = await thumbX();
  check(x1 > x0 + 40 && xMid > x0 && xMid < x1 && await menu.locator('[data-highlight="sentence"]').count() === 1, `${scheme} the highlight thumb slides to the choice (${x0} → ${xMid} → ${x1})`);
  await wait(100);
  check((await voiceSt()).highlight === 'sentence' && await menu.locator('[data-highlight="sentence"]').getAttribute('aria-checked') === 'true', `${scheme} highlighting saves`);
  await menu.locator('[data-highlight="word"]').click(); await wait(200);
  if (names.length > 1) { await menu.locator('.vm-voice').nth(1).click(); await wait(300); const v = (await voiceSt()).voice; check(!!v && v.startsWith('browser:'), `${scheme} picking a voice saves it (${v})`); await menu.locator('.vm-voice').first().click(); await wait(200); }
  // The header player redraws when reading starts: the menu stays and keeps working.
  await sw.evaluate(async () => { const v = (await chrome.storage.local.get('voice')).voice ?? {}; await chrome.storage.local.set({ voice: { ...v, rate: 1.5 } }); }); await wait(600);
  check(await D.locator('.player .rate').textContent() === '1.5x' && await menu.isVisible() && await D.locator('[data-dock="listen-more"]').getAttribute('aria-expanded') === 'true', `${scheme} menu stays open when the header player redraws`);
  await page.keyboard.press('Escape'); await wait(300);
  check(await menu.count() === 0 && await R.count() === 1, `${scheme} Esc closes the menu only (Reader View stays)`);
  await more.click(); await wait(300); await page.mouse.click(640, 500); await wait(300);
  check(await menu.count() === 0, `${scheme} a click outside closes it`);
  // The key button opens Settings → Voice over the page, not in a new tab (user, 2026-12-26).
  await D.locator('[data-dock="listen-more"]').click(); await wait(500);
  const tabs = ctx.pages().length;
  await menuIn(R).locator('.vm-key').click(); await wait(1200);
  const over = page.frames().find((f) => /options\.html\?embed=1&pane=voice/.test(f.url()));
  check(!!over && ctx.pages().length === tabs, `${scheme} the key button opens voice settings over the page, with no new tab`);
  check(await menuIn(R).count() === 0, `${scheme} and closes the menu`);
  await page.keyboard.press('Escape'); await wait(500);
  check(!page.frames().some((f) => f.url().includes('options.html')) && await R.count() === 1, `${scheme} Esc closes Settings and keeps Reader View`);
  // Appearance: no Read aloud section.
  await D.locator('[data-dock="aa"]').click().catch(() => {}); await wait(500);
  const rsText = await R.locator('.lucid-appearance').textContent().catch(() => '');
  check(rsText.length > 0 && !/Voice highlighting|Read aloud/.test(rsText), `${scheme} Appearance doesn't list Voice or Voice highlighting`);
  await page.keyboard.press('Escape'); await wait(200);
  await send({ type: 'lucid:close' }); await wait(500);

  // The web page player.
  await send({ type: 'lucid:dock', on: true }); await wait(500); await D.locator('[data-dock="listen"]').dispatchEvent('click'); await wait(700);
  const pm = T.locator('.lucid-player [data-act="more"]');
  check(await pm.count() === 1 && await T.locator('.lucid-player select.lucid-pvoice').count() === 0, `${scheme} page player: ⋯ replaces the voice dropdown`);
  await pm.click(); await wait(700);
  const pmenu = menuIn(T);
  check(await pmenu.isVisible() && inside(await pmenu.boundingBox()), `${scheme} page player menu opens inside the window ${JSON.stringify(await pmenu.boundingBox())}`);
  const pb = await T.locator('.lucid-player').boundingBox(), mb = await pmenu.boundingBox();
  check(mb.y + mb.height <= pb.y + 1, `${scheme} it opens above the player`);
  await page.screenshot({ path: `${out}/${scheme}-page-menu.png` });
  await T.locator('.lucid-player [data-act=stop]').click(); await wait(300);
  check(await pmenu.count() === 0, `${scheme} closing the player closes the menu`);
  check(!errs.length, `${scheme} no page errors ${errs}`);
  await ctx.close();
}
server.close();
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
