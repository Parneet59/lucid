// Settings regrouped (user, 2026-12-24): Links is one choice, Hidden, Color only or Underlined; the languages sit with the AI
// instructions; the AI key and the voice keys each have a forget switch, and voice follows the old shared
// switch until it's set; no Saved text settings. Usage: node tests/regroup.mjs. Screenshots in test-results/regroup.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/regroup'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8')); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), { channel: 'chromium', headless: true, deviceScaleFactor: 2, viewport: { width: 1100, height: 860 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, t) => { console.log(`${c ? 'PASS' : 'FAIL'} ${t}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const page = await ctx.newPage(); await page.goto(`http://localhost:${server.address().port}/`);
  await sw.evaluate(async () => { const t = (await chrome.tabs.query({})).find((x) => x.url.startsWith('http://localhost')); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); await chrome.tabs.sendMessage(t.id, { type: 'lucid:open' }); });
  await page.waitForTimeout(700);
  await page.locator('#lucid-dock-host').locator('.items > [data-dock="aa"]').click(); await page.waitForTimeout(500);
  const panel = page.locator('#lucid-reader-host').locator('.lucid-ap-content');
  const rows = () => panel.locator('label .lucid-ap-label').allTextContents();
  check((await rows()).join('|') === 'Show outline|Show images|Show videos' && (await panel.locator('.lucid-rs-seg label').allTextContents()).join('|') === 'Hidden|Color only|Underlined', `Links is one row, the other switches as before (${(await rows()).join('|')})`);
  const pick = (id) => panel.locator(`[data-k="links-${id}"]`);
  const look = () => page.evaluate(() => { const a = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-body p a'), c = getComputedStyle(a); return `${c.pointerEvents} ${c.textDecorationLine}`; });
  const saved = () => sw.evaluate(async () => { const x = await chrome.storage.local.get(['settings', 'readingContent']); return [x.readingContent?.links ?? true, x.settings?.underlineLinks ?? true].join(); });
  const thumb = () => panel.locator('.lucid-rs-thumb').evaluate((e) => Math.round(new DOMMatrix(getComputedStyle(e).transform).e));
  const all = [];
  await panel.screenshot({ path: path.join(out, 'links-underline.png') });
  for (const id of ['color', 'hidden', 'underline', 'hidden']) {
    const from = await thumb();
    await pick(id).click(); await page.waitForTimeout(90); const mid = await thumb(); await page.waitForTimeout(500); const to = await thumb();
    all.push([id, await look(), await saved(), (mid - from) * (to - mid) > 0]);
    if (id !== 'underline') await panel.screenshot({ path: path.join(out, `links-${id}.png`) });
  }
  check(JSON.stringify(all) === JSON.stringify([['color', 'auto none', 'true,false', true], ['hidden', 'none none', 'false,false', true], ['underline', 'auto underline', 'true,true', true], ['hidden', 'none none', 'false,true', true]]), `each choice shows at once, is kept, and the thumb glides (${JSON.stringify(all)})`);
  // What the two old switches could hold, each combination shown as the choice it was.
  for (const [links, underline, want] of [[true, true, 'underline'], [true, false, 'color'], [false, true, 'hidden'], [false, false, 'hidden']]) {
    await sw.evaluate(async ([l, u]) => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, underlineLinks: u }, readingContent: { images: true, videos: true, links: l } }); }, [links, underline]);
    await page.waitForTimeout(400);
    check(await pick(want).isChecked(), `links ${links}, underline ${underline}: ${want}`);
  }
  await pick('hidden').focus(); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(400);
  check(await pick('color').isChecked() && await pick('color').evaluate((e) => e.getRootNode().activeElement === e), 'the arrow keys choose, and the keyboard stays there');

  // Appearance's Reset to default covers its Content too, and Undo brings it back (user, 2026-12-24).
  const box = page.locator('#lucid-reader-host .lucid-appearance'), reset = box.locator('[data-k="reset-all"]');
  await pick('hidden').click(); await panel.locator('[data-k="images"]').click(); await page.waitForTimeout(500);
  const state = async () => [await pick('underline').isChecked(), await panel.locator('[data-k="images"]').isChecked(), await reset.isDisabled()].join();
  const r0 = await state(); await reset.click(); await page.waitForTimeout(700); const r1 = [await state(), await saved()].join();
  await page.locator('#lucid-undo-host button').first().click(); await page.waitForTimeout(700); const r2 = await state();
  check(r0 === 'false,false,false' && r1 === 'true,true,true,true,true' && r2 === 'false,false,false', `Reset to default covers Content, and Undo returns it (${r0} | ${r1} | ${r2})`);
  await reset.click(); await page.waitForTimeout(500);
  for (const h of [720, 1000]) { await page.setViewportSize({ width: 1280, height: h }); await page.waitForTimeout(400); await box.evaluate((e) => { e.scrollTop = 0; }); await page.screenshot({ path: path.join(out, `appearance-${h}.png`) }); await box.evaluate((e) => { e.scrollTop = 9999; }); await page.waitForTimeout(100); await page.screenshot({ path: path.join(out, `appearance-${h}-end.png`) }); }

  // Someone who had the old shared switch on: both are on, and each can then be changed alone.
  await sw.evaluate(() => chrome.storage.local.set({ forgetKeysOnClose: true }));
  const o = await ctx.newPage(); const errors = []; o.on('pageerror', (e) => errors.push(String(e)));
  await o.goto(`${sw.url().split('/').slice(0, 3).join('/')}/options.html`); await o.waitForTimeout(1000);
  check(!(await o.isVisible('#v-forget')), 'no voice switch with free voices and no voice key');
  const tab = async (k) => { await o.click(`nav.side [data-pane="${k}"]`); await o.waitForTimeout(400); };
  await tab('voice'); await o.selectOption('#voice-provider', 'openai'); await o.waitForTimeout(500);
  check(await o.isChecked('#p-forget') && await o.isChecked('#v-forget') && await o.isVisible('#v-forget'), 'the old shared switch carries over to both');
  await tab('ai'); await o.click('#p-forget'); await o.waitForTimeout(400); await o.reload(); await o.waitForTimeout(1000);
  const kept = await sw.evaluate(() => chrome.storage.local.get(['forgetKeysOnClose', 'forgetVoiceKeysOnClose']));
  check(!(await o.isChecked('#p-forget')) && await o.isChecked('#v-forget') && !kept.forgetKeysOnClose && kept.forgetVoiceKeysOnClose, `turning the AI one off leaves the voice one on (${JSON.stringify(kept)})`);
  await tab('voice'); await o.selectOption('#voice-provider', 'openai'); await o.waitForTimeout(600);
  const nav = await o.locator('nav.side button').allTextContents();
  check(nav.join('|') === 'AI tools|Voice & audio|Accessibility|Site access|Privacy & data|Keyboard shortcuts|About', `the side nav (${nav.join('|')})`);
  await tab('ai'); await o.selectOption('#lang', 'German'); await o.selectOption('#ai-lang', 'French'); await o.waitForTimeout(300);
  check((await sw.evaluate(async () => (await chrome.storage.local.get('translateTo')).translateTo)) === 'German' && await o.inputValue('#ai-lang') === 'French', 'both languages save from their new place');
  await tab('a11y'); await o.check('#a-links [value="underline"]'); await o.waitForTimeout(500);
  check(await o.isChecked('#a-links [value="underline"]') && await pick('underline').isChecked() && await look() === 'auto underline', 'Links in Settings and in Reader View follow each other');
  for (const p of ['a11y', 'ai', 'voice', 'sites']) { await tab(p); await o.locator(`#pane-${p}`).screenshot({ path: path.join(out, `${p}.png`) }); }
  await tab('ai'); await o.click('#ai-on'); await o.waitForTimeout(600);
  check(!(await o.isVisible('#lang')) && !(await o.isVisible('#instr-list')) && await o.isVisible('nav.side [data-pane="voice"]'), 'AI tools off hides the languages and instructions too');
  check(errors.length === 0, `no errors (${errors.join(' | ')})`);
} catch (e) { check(false, String(e)); }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
