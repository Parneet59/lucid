// Reader View's shortcuts (Alt+Shift and a letter; src/shared/readerkeys.ts) run the same tools as the toolbar.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/reader-keys'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, t) => { console.log(`${c ? 'PASS' : 'FAIL'} ${t}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const page = await ctx.newPage(); await page.goto(`http://localhost:${server.address().port}/`);
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.evaluate(() => { window.seen = []; addEventListener('keydown', (e) => { if (e.altKey && e.shiftKey && /^Key|Slash/.test(e.code)) seen.push(e.code); }); });
  const send = (msg) => sw.evaluate(async (m) => { const t = (await chrome.tabs.query({})).find((x) => x.url.startsWith('http://localhost')); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, msg);
  const reader = page.locator('#lucid-reader-host'), dock = page.locator('#lucid-dock-host');
  const key = async (k) => { await page.keyboard.press(`Alt+Shift+${k}`); await page.waitForTimeout(450); };
  const pop = (label) => reader.evaluate((h, l) => [...h.shadowRoot.querySelectorAll('[role="dialog"], .lucid-panel, .lucid-side')].filter((e) => e.offsetHeight && (e.getAttribute('aria-label') ?? '').includes(l)).length, label);
  await key('KeyO'); check(!(await reader.count()) && (await page.evaluate(() => seen.length)) === 1, 'on the original page the keys are left to the page');
  await send({ type: 'lucid:open' }); await page.waitForTimeout(700);
  // No voices in the test browser: a stand-in that starts and keeps going.
  await sw.evaluate(async () => { const t = (await chrome.tabs.query({})).find((x) => x.url.startsWith('http://localhost')); await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => { speechSynthesis.speak = (u) => { setTimeout(() => u.onstart?.(), 30); setTimeout(() => u.onend?.(), 60000); }; speechSynthesis.cancel = () => {}; } }); });
  // Chrome refuses a suggested shortcut that it uses itself: both of Lucid's must be assigned (Alt+Shift+R opens Chrome's own reading mode).
  const cmds = await sw.evaluate(async () => (await chrome.commands.getAll()).filter((c) => c.name.startsWith('toggle')).map((c) => c.shortcut));
  check(cmds.length === 2 && cmds.every(Boolean), `Chrome assigned both shortcuts for any page (${cmds})`);
  const side = () => reader.evaluate((h) => { const s = h.shadowRoot.querySelector('.lucid-side'); return s.hidden || !s.offsetWidth ? '' : h.shadowRoot.querySelector('.lucid-side [role="tab"][aria-selected="true"]')?.textContent.toLowerCase(); });
  if (await side()) { await page.keyboard.press('m'); await page.waitForTimeout(400); }
  await key('KeyO'); const a = await side(); await key('KeyH'); const b = await side(); await key('KeyH'); const c = await side();
  check(/outline/.test(a) && /highlights/.test(b) && c === '', `O and H open and close their tabs (${a}, ${b}, ${c || 'closed'})`);
  const on = (k) => dock.locator(`[data-dock="${k}"]`).getAttribute('aria-pressed');
  const s0 = await on('aa'); await key('KeyS'); const s1 = await on('aa'); await key('KeyG'); const s2 = [await on('aa'), await on('settings')]; await page.waitForTimeout(800); await page.keyboard.press('Escape'); await page.waitForTimeout(400); const s3 = await on('settings');
  check(s0 === 'false' && s1 === 'true' && s2.join() === 'false,true' && s3 === 'false', `S and G open Appearance and Settings, one at a time (${s0}, ${s1}, ${s2}, ${s3})`);
  const focus = await dock.evaluate((h) => h.shadowRoot.activeElement?.dataset.dock);
  check(focus === 'settings', `closing puts the keyboard on its button (${focus})`);
  const st = () => dock.locator('.player').getAttribute('data-state');
  await key('KeyE'); const p1 = await st(); await key('KeyJ'); await key('KeyK'); await key('KeyE'); const p2 = await st();
  check(p1 === 'playing' && p2 === 'paused', `E reads aloud and pauses (${p1}, ${p2})`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await key('KeyF'); const f1 = await page.evaluate(() => !!document.fullscreenElement); await key('KeyF'); const f2 = await page.evaluate(() => !!document.fullscreenElement);
  check(f1 && !f2, `F goes in and out of full screen (${f1}, ${f2})`);
  // Option on a Mac, and other alphabets, give another character: the key's place counts then.
  const fire = (o) => page.evaluate((o) => document.body.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, shiftKey: true, bubbles: true, composed: true, cancelable: true, ...o })), o);
  await fire({ key: 'Ø', code: 'KeyO' }); await page.waitForTimeout(400); const mac = await side();
  await fire({ key: 'O', code: 'KeyS' }); await page.waitForTimeout(400); const dvorak = await side();
  await fire({ key: 'O', code: 'KeyO', ctrlKey: true }); await page.waitForTimeout(300);
  check(/outline/.test(mac) && dvorak === '' && (await side()) === '', `other keyboards work, and AltGr is left alone (${mac})`);
  const seen = await page.evaluate(() => window.seen.length);
  check(seen <= 2, `in Reader View the page underneath doesn't get them (${seen})`);
  await dock.locator('[data-dock="aa"]').hover(); await page.waitForTimeout(300);
  const tip = await dock.locator('.tip').textContent(); check(tip.includes('Alt+Shift+S'), `tooltips name the keys (${tip})`);
  await key('Slash'); await page.waitForTimeout(1200);
  const fr = page.frames().find((f) => f.url().includes('options.html?embed=1'));
  check(!!fr && await fr.isVisible('#pane-shortcuts'), '/ opens Settings on Keyboard shortcuts');
  await page.screenshot({ path: `${out}/shortcuts.png` });
  await fr.locator('#pane-shortcuts').evaluate((e) => { e.scrollTop = 420; }); await page.waitForTimeout(200); await page.screenshot({ path: `${out}/shortcuts-2.png` });
  await fr.fill('#keys-find', 'x'); await page.keyboard.press('Escape'); await page.waitForTimeout(300); const still = await dock.locator('.settings').isVisible();
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  check(still && !(await dock.locator('.settings').isVisible()) && await reader.count() === 1, 'Esc clears the search, then closes Settings');
  check(errors.length === 0, `no errors (${errors.join(' | ')})`);
} catch (e) { check(false, String(e)); }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
