// Settings regrouped (user, 2026-12-24): Underline links folds with Show links; the languages sit with the AI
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
  const page = await ctx.newPage(); await page.goto(`http://localhost:${server.address().port}/`);
  await sw.evaluate(async () => { const t = (await chrome.tabs.query({})).find((x) => x.url.startsWith('http://localhost')); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); await chrome.tabs.sendMessage(t.id, { type: 'lucid:open' }); });
  await page.waitForTimeout(700);
  await page.locator('#lucid-dock-host').locator('.items > [data-dock="settings"]').click(); await page.waitForTimeout(500);
  const panel = page.locator('#lucid-reader-host').locator('.lucid-reading-settings');
  const rows = () => panel.locator('label:visible .lucid-ap-label').allTextContents();
  const height = async () => Math.round((await panel.boundingBox()).height);
  const h0 = await height();
  check((await rows()).join('|') === 'Show outline|Show images|Show videos|Show links|Underline links|Big cursor|Reduce motion', `Underline links is under Show links (${(await rows()).join('|')})`);
  await panel.screenshot({ path: path.join(out, 'reading-links-on.png') });
  await panel.locator('[data-k="links"]').click();
  const mid = []; for (let i = 0; i < 6; i++) { mid.push(await height()); await page.waitForTimeout(35); }
  await page.waitForTimeout(500);
  const h1 = await height();
  check(!(await rows()).includes('Underline links') && h1 < h0 && mid.some((h) => h < h0 && h > h1), `links off: it folds away smoothly (${h0}, ${mid}, ${h1})`);
  await panel.screenshot({ path: path.join(out, 'reading-links-off.png') });
  await panel.locator('[data-k="links"]').click(); await page.waitForTimeout(600);
  check((await rows()).includes('Underline links') && await height() === h0 && await panel.locator('[data-k="underline"]').isChecked(), 'links on: it comes back, still on');

  // Someone who had the old shared switch on: both are on, and each can then be changed alone.
  await sw.evaluate(() => chrome.storage.local.set({ forgetKeysOnClose: true }));
  const o = await ctx.newPage(); const errors = []; o.on('pageerror', (e) => errors.push(String(e)));
  await o.goto(`${sw.url().split('/').slice(0, 3).join('/')}/options.html`); await o.waitForTimeout(1000);
  check(!(await o.isVisible('#v-forget')), 'no voice switch with free voices and no voice key');
  await o.selectOption('#voice-provider', 'openai'); await o.waitForTimeout(500);
  check(await o.isChecked('#p-forget') && await o.isChecked('#v-forget') && await o.isVisible('#v-forget'), 'the old shared switch carries over to both');
  await o.click('#p-forget'); await o.waitForTimeout(400); await o.reload(); await o.waitForTimeout(1000);
  const kept = await sw.evaluate(() => chrome.storage.local.get(['forgetKeysOnClose', 'forgetVoiceKeysOnClose']));
  check(!(await o.isChecked('#p-forget')) && await o.isChecked('#v-forget') && !kept.forgetKeysOnClose && kept.forgetVoiceKeysOnClose, `turning the AI one off leaves the voice one on (${JSON.stringify(kept)})`);
  await o.selectOption('#voice-provider', 'openai'); await o.waitForTimeout(600);
  const nav = await o.locator('nav.side button').allTextContents();
  check(nav.join('|') === 'AI tools|Language & instructions|Voice & audio|Accessibility|Site access|Privacy & data|Shortcuts & about', `the side nav (${nav.join('|')})`);
  await o.selectOption('#lang', 'German'); await o.selectOption('#ai-lang', 'French'); await o.waitForTimeout(300);
  check((await sw.evaluate(async () => (await chrome.storage.local.get('translateTo')).translateTo)) === 'German' && await o.inputValue('#ai-lang') === 'French', 'both languages save from their new place');
  for (const p of ['ai', 'instructions', 'voice', 'sites']) await o.locator(`#pane-${p}`).screenshot({ path: path.join(out, `${p}.png`) });
  await o.click('#ai-on'); await o.waitForTimeout(600);
  check(!(await o.isVisible('#pane-instructions')) && await o.isVisible('#pane-voice'), 'AI tools off hides Language & instructions');
  check(errors.length === 0, `no errors (${errors.join(' | ')})`);
} catch (e) { check(false, String(e)); }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
