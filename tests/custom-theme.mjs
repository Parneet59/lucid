// Appearance's Custom theme: the last of the ten swatches; its colors (Background, Text, Links) unfold under
// the themes, are kept while another theme is in use, and can be saved. Screenshots in test-results/custom.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/custom'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync('dist', dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>']; manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const page = await ctx.newPage(); await page.goto(url);
  const errors = []; page.on('pageerror', (e) => { if (!/Transition was skipped/.test(String(e))) errors.push(String(e)); }); // Chrome's note when themes change faster than they can spread
  const send = async (msg) => { await sw.evaluate(async (m) => { const t = (await chrome.tabs.query({})).find((x) => x.url.startsWith('http://localhost')); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, msg); await page.waitForTimeout(500); };
  const dock = page.locator('#lucid-dock-host'), tool = (k) => dock.locator(`.items > [data-dock="${k}"]`);
  const set = async (o) => { await sw.evaluate((o) => chrome.storage.local.set(o), o); await page.waitForTimeout(450); };
  await send({ type: 'lucid:open' });
  const panel = page.locator('#lucid-reader-host .lucid-appearance');
  const look = () => sw.evaluate(async () => (await chrome.storage.local.get('appearance')).appearance);
  const pick = (id) => panel.locator(`[data-theme-choice="${id}"]`).click();
  const bg = () => page.evaluate(() => getComputedStyle(document.querySelector('#lucid-reader-host').shadowRoot.querySelector('.lucid-scroller')).backgroundColor);
  // Where the text size row is on each frame while something happens.
  const during = async (act) => {
    await page.evaluate(() => { const r = document.querySelector('#lucid-reader-host').shadowRoot; window.__y = []; const t0 = performance.now(); const f = () => { const e = r.querySelector('.lucid-ap-size'); if (e) window.__y.push(Math.round(e.getBoundingClientRect().top)); if (performance.now() - t0 < 900) requestAnimationFrame(f); }; f(); });
    await act(); await page.waitForTimeout(950);
    return page.evaluate(() => window.__y);
  };
  const shot = (n) => page.screenshot({ path: path.join(out, `${n}.png`) });
  await tool('aa').click(); await page.waitForTimeout(400);
  const names = await panel.locator('.lucid-sw-name').allTextContents();
  check(names.length === 10 && names[9] === 'Custom' && !/Customize/.test(await panel.innerText()), `Custom is the tenth theme and Customize colors is gone (${names.join()})`);
  check(await panel.locator('.lucid-ap-cust').count() === 0, 'its colors stay out of the way until it is picked');
  await shot('1-before');
  await pick('sepia'); await page.waitForTimeout(900);
  const open = await during(() => pick('draft'));
  await page.mouse.move(300, 700); await page.waitForTimeout(200); await shot('2-custom');
  check(new Set(open).size > 5 && open.at(-1) > open[0] + 120, `picking Custom unfolds its colors smoothly (${new Set(open).size} steps, ${open[0]} to ${open.at(-1)})`);
  const rows = await panel.locator('.lucid-crow label').allTextContents();
  check(rows.join() === 'Background,Text,Links' && await bg() === 'rgb(244, 236, 216)', `Background, Text and Links, starting from the theme on screen (${rows.join()}, ${await bg()})`);
  const verdict = await panel.locator('.lucid-ap-verdict p').allTextContents();
  check(/^Text contrast .*WCAG AAA/.test(verdict[0]) && /^Link contrast .*WCAG AA/.test(verdict[1]), `contrast for both (${verdict.join(' | ')})`);
  await panel.locator('[data-k="cpop-bg"]').click(); await page.waitForTimeout(500); await shot('3-picker');
  const pop = await panel.locator('.lucid-cpop').evaluate((e) => { const a = e.getBoundingClientRect(), b = e.closest('.lucid-appearance').getBoundingClientRect(); return a.bottom <= b.bottom && a.left >= b.left && a.right <= b.right; });
  check(pop, 'the picker opens in the panel, all of it in view');
  await panel.locator('[data-k="sw-bg-#dcfce7"]').click(); await page.waitForTimeout(500);
  check(await bg() === 'rgb(220, 252, 231)', `a color applies at once (${await bg()})`);
  const shut = await during(() => pick('dark'));
  check(new Set(shut).size > 5 && shut.at(-1) === open[0] && await panel.locator('.lucid-ap-cust').count() === 0, `another theme folds them away (${new Set(shut).size} steps, ${shut[0]} to ${shut.at(-1)})`);
  await shot('4-dark');
  await pick('draft'); await page.waitForTimeout(900);
  check(await bg() === 'rgb(220, 252, 231)' && (await look()).draft.bg === '#dcfce7', 'Custom kept its own colors');
  // Quick changes of mind end in the right state.
  for (const id of ['light', 'draft', 'sepia', 'draft', 'blue', 'yellow', 'draft', 'light']) await page.evaluate((id) => document.querySelector('#lucid-reader-host').shadowRoot.querySelector(`.lucid-appearance [data-theme-choice="${id}"]`).click(), id);
  await page.waitForTimeout(900);
  check(await panel.locator('.lucid-ap-cust').count() === 0 && await bg() === 'rgb(255, 255, 255)', 'fast switching away leaves nothing behind');
  for (const id of ['draft', 'light', 'draft']) await page.evaluate((id) => document.querySelector('#lucid-reader-host').shadowRoot.querySelector(`.lucid-appearance [data-theme-choice="${id}"]`).click(), id);
  await page.waitForTimeout(900);
  check(await panel.locator('.lucid-ap-cust').count() === 1 && await panel.locator('.lucid-ap-cust').evaluate((e) => !e.hidden && !e.inert && e.offsetHeight > 150), 'fast switching back leaves its colors open');
  // Bad contrast is called out.
  await panel.locator('[data-k="hex-fg"]').fill('C0D8C8'); await page.waitForTimeout(200);
  const low = await panel.locator('.lucid-ap-verdict p').first(); check(await low.getAttribute('data-tone') === 'err', `hard-to-read text is called out (${await low.textContent()})`);
  await shot('5-low'); await panel.locator('[data-k="hex-fg"]').fill('14532d');
  // Save, then Custom is free again; reset and undo.
  await panel.locator('[data-k="theme-name"]').fill('Mint'); await panel.locator('[data-k="save-theme"]').click(); await page.waitForTimeout(500);
  check((await look()).custom[0]?.name === 'Mint' && await panel.locator('[data-k="delete-theme"]').count() === 1, 'it can be saved under a name');
  await shot('6-saved');
  await pick('draft'); await page.waitForTimeout(700);
  await panel.locator('[data-k="reset-all"]').click(); await page.waitForTimeout(700);
  check((await look()).theme === 'default' && await panel.locator('.lucid-ap-cust').count() === 0, 'Reset to default goes back to Auto');
  await page.locator('#lucid-undo-host button').click(); await page.waitForTimeout(700);
  check((await look()).theme === 'draft' && await panel.locator('.lucid-ap-cust').count() === 1, 'Undo brings Custom back');
  // Closed and opened again with Custom on: already open, no motion.
  await page.keyboard.press('Escape'); await page.waitForTimeout(400); await tool('aa').click(); await page.waitForTimeout(100);
  check(await panel.locator('.lucid-ap-cust').evaluate((e) => e.offsetHeight > 150), 'reopening the panel shows them right away');
  // Narrow and short, dark system, Reduce motion.
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(400); await shot('7-system-dark');
  await page.setViewportSize({ width: 400, height: 560 }); await page.waitForTimeout(500); await shot('8-narrow');
  check(await panel.evaluate((p) => { const r = p.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && p.scrollWidth <= p.clientWidth; }), 'a small window: the panel fits and scrolls');
  await panel.locator('[data-k="cpop-accent"]').click(); await page.waitForTimeout(700); await shot('9-narrow-picker');
  check(await panel.locator('.lucid-cpop').evaluate((e) => { const p = e.closest('.lucid-appearance').getBoundingClientRect(), r = e.getBoundingClientRect(); return r.top >= p.top && r.bottom <= p.bottom + 1; }), 'a small window: the picker scrolls into view');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.setViewportSize({ width: 1280, height: 860 }); await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await pick('light'); await page.waitForTimeout(500);
  const still = await during(() => pick('draft'));
  check(new Set(still).size <= 2, `Reduce motion: no gliding (${[...new Set(still)].join()})`);
  check(errors.length === 0, `no errors on the page (${errors.join(' | ')})`);
} catch (e) { check(false, String(e)); }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
