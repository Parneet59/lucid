// The interface review's fixes (2026-12-21): the page behind Reader View is off, focus moves into
// panels and back, "Turn off guide" never covers the side panel, Clear asks first, deletes can be
// undone, and Settings fits narrow windows.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/review-fixes'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync('dist', dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>']; manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const id = new URL(sw.url()).host;
  const page = await ctx.newPage(); await page.goto(url);
  const wait = (ms) => page.waitForTimeout(ms);
  const send = async (msg) => { const r = await sw.evaluate(async ([u, m]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, [url, msg]); await wait(450); return r; };
  const focus = () => page.evaluate(() => { const p = []; let a = document.activeElement; while (a) { p.push(a.id || a.getAttribute('aria-label') || a.dataset?.k || a.className || a.tagName); a = a.shadowRoot?.activeElement; } return p.join(' > '); });
  const reader = page.locator('#lucid-reader-host'), dock = page.locator('#lucid-dock-host'), undo = page.locator('#lucid-undo-host button');
  const stored = (k) => sw.evaluate(async (x) => (await chrome.storage.local.get(x))[x], k);

  // 1. The page behind, and focus
  await page.evaluate(() => { const b = document.createElement('button'); b.id = 'page-btn'; b.textContent = 'x'; document.body.prepend(b); b.focus(); });
  await send({ type: 'lucid:open' });
  check(await page.evaluate(() => document.body.inert), 'the page behind Reader View is inert');
  let leaked = '';
  for (let i = 0; i < 45; i++) { await page.keyboard.press('Tab'); if (await page.evaluate(() => document.body.contains(document.activeElement) && document.activeElement !== document.body)) leaked = await focus(); }
  check(!leaked, `Tab never lands on the hidden page (${leaked})`);
  for (const [key, name] of [['aa', 'Appearance']]) {
    const b = dock.locator(`[data-dock="${key}"]`), panel = reader.locator(`[role=dialog][aria-label="${name}"]`);
    await b.focus(); await page.keyboard.press('Enter'); await wait(350);
    check((await focus()).endsWith(name), `${name}: focus moves into the panel (${await focus()})`);
    await page.keyboard.press('Tab');
    check((await focus()).endsWith('Close'), `${name}: Tab reaches its first control (${await focus()})`);
    await page.keyboard.press('Escape'); await wait(350);
    check(await panel.isHidden() && await b.evaluate((e) => e.getRootNode().activeElement === e), `${name}: Esc closes it and returns to its button (${await focus()})`);
    await b.click(); await wait(350); await panel.locator('.lucid-panel-close').click(); await wait(350);
    check(await panel.isHidden() && await b.evaluate((e) => e.getRootNode().activeElement === e), `${name}: × closes it and returns to its button`);
  }
  await send({ type: 'lucid:close' });
  check(await focus() === 'page-btn' && !(await page.evaluate(() => document.body.inert)), `closing gives the page and its focus back (${await focus()})`);

  // 4a. Highlights, in Reader View and on the page
  await send({ type: 'lucid:open' });
  await page.evaluate(() => { const r = document.getElementById('lucid-reader-host').shadowRoot; const p = [...r.querySelectorAll('.lucid-body p')].find((x) => x.textContent.length > 80); const t = document.createTreeWalker(p, 4).nextNode(); const g = document.createRange(); g.setStart(t, 0); g.setEnd(t, 40); const s = getSelection(); s.removeAllRanges(); s.addRange(g); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true })); });
  await wait(400); await page.keyboard.press('h'); await wait(400);
  await sw.evaluate(async () => { const { highlights } = await chrome.storage.local.get('highlights'); for (const l of Object.values(highlights)) l[0].note = 'my note'; await chrome.storage.local.set({ highlights }); });
  await send({ type: 'lucid:close' }); await send({ type: 'lucid:open' }); await send({ type: 'lucid:panel', tab: 'highlights' });
  const before = JSON.stringify(await stored('highlights'));
  const marks = () => reader.locator('mark.lucid-hl-note').count();
  check(await marks() > 0, 'a highlight with a note is on screen');
  await reader.locator('[data-act="remove"]').click(); await wait(300);
  check(await marks() === 0 && await undo.isVisible(), `deleting offers Undo (${await page.locator('#lucid-undo-host .text').innerText()})`);
  await page.screenshot({ path: path.join(out, 'undo.png') });
  await undo.click(); await wait(400);
  check(await marks() > 0 && JSON.stringify(await stored('highlights')) === before, 'Undo brings back the highlight and its note exactly');
  await reader.locator('[data-act="remove"]').focus(); await page.keyboard.press('Enter'); await wait(300);
  await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
  check((await focus()).includes('lucid-undo-host'), `keyboard: focus is on Undo (${await focus()})`);
  await page.keyboard.press('Enter'); await wait(400);
  check(await marks() > 0 && (await focus()).endsWith('Delete highlight'), `keyboard: Undo returns to the highlight (${await focus()})`);

  // 2. Turn off guide beside the panel
  await send({ type: 'lucid:ruler', on: true });
  const hit = (host) => page.evaluate((h) => { const r = document.getElementById(h).shadowRoot; return [...r.querySelectorAll('[role=tab]')].map((t) => { const b = t.getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.id; }); }, host);
  const off = () => page.evaluate(() => { const b = document.getElementById('lucid-guide-off-host').shadowRoot.querySelector('button'); return { left: Math.round(b.getBoundingClientRect().left), shown: getComputedStyle(b).visibility === 'visible' }; });
  check((await hit('lucid-reader-host')).every((x) => x === 'lucid-reader-host') && (await off()).left === 312 && (await off()).shown, `guide on: both tabs can be clicked (${JSON.stringify([await hit('lucid-reader-host'), await off()])})`);
  await page.screenshot({ path: path.join(out, 'guide-panel.png') });
  await page.setViewportSize({ width: 700, height: 700 }); await wait(300);
  const tabs700 = await hit('lucid-reader-host'), off700 = await off();
  check(tabs700.every((x) => x === 'lucid-reader-host') && !off700.shown, `700px: no room, so it steps aside (${JSON.stringify([tabs700, off700])})`);
  await page.setViewportSize({ width: 1280, height: 800 });
  await send({ type: 'lucid:panelClose' });
  check((await off()).left === 12 && (await off()).shown, 'panel closed: back in the corner');
  await send({ type: 'lucid:close' }); await send({ type: 'lucid:panel', tab: 'highlights' });
  check((await hit('lucid-page-panel-host')).every((x) => x === 'lucid-page-panel-host') && (await off()).left === 312, `same on the original page (${JSON.stringify(await off())})`);
  const pp = page.locator('#lucid-page-panel-host');
  await pp.locator('[data-act="remove"]').click(); await wait(300);
  const gone = await stored('highlights'); await undo.click(); await wait(400);
  check(!Object.keys(gone ?? {}).length && JSON.stringify(await stored('highlights')) === before && await pp.locator('[data-hl-item]').count() === 1, 'original page: delete, then Undo');
  // A floating toolbar parked at the bottom middle: Undo sits above it.
  await sw.evaluate(() => chrome.storage.local.set({ dock: { x: 640, y: 760 } })); await send({ type: 'lucid:dock', on: true });
  await pp.locator('[data-act="remove"]').click(); await wait(400);
  const meet = await page.evaluate(() => { const g = (h, s) => document.getElementById(h).shadowRoot.querySelector(s).getBoundingClientRect(); return { undo: g('lucid-undo-host', '.bar').bottom, dock: g('lucid-dock-host', '.dock').top }; });
  check(meet.undo <= meet.dock, `Undo doesn't cover the floating toolbar (${JSON.stringify(meet)})`);
  await undo.click(); await wait(400); await send({ type: 'lucid:dock', on: false });
  await send({ type: 'lucid:panelClose' }); await send({ type: 'lucid:ruler', on: false });

  // 4b. Themes
  const custom = [{ id: 'c1', name: 'Dusk', bg: '#223344', fg: '#eeeeee', accent: '#88aaff' }, { id: 'c2', name: 'Two', bg: '#ffffff', fg: '#111111', accent: '#4f46e5' }];
  const key = await sw.evaluate(async (c) => { await chrome.storage.local.set({ appearance: { theme: 'c1', custom: c } }); return Object.keys(await chrome.storage.local.get(null)).join(); }, custom);
  await send({ type: 'lucid:open' }); await dock.locator('[data-dock="aa"]').click(); await wait(400);
  await reader.locator('[data-k="delete-theme"]').click(); await wait(600);
  const del = await stored('appearance');
  await undo.click(); await wait(600);
  const back = await stored('appearance');
  check(del.custom.length === 1 && del.theme === 'default' && back.custom.map((c) => `${c.id}${c.name}${c.bg}${c.fg}${c.accent}`).join() === custom.map((c) => `${c.id}${c.name}${c.bg}${c.fg}${c.accent}`).join() && back.theme === 'c1', `theme: delete, then Undo puts it back in place and in use (${JSON.stringify(del)} -> ${back.theme}; ${key})`);
  await send({ type: 'lucid:close' });

  // 3, 4c, 5. Settings
  const o = await ctx.newPage(); await o.goto(`chrome-extension://${id}/options.html`); await o.waitForTimeout(900);
  await o.click('nav.side [data-pane="privacy"]');
  await o.evaluate(() => { document.querySelector('#pane-privacy details').open = true; });
  await o.locator('[data-clear="all"]').dblclick(); await o.waitForTimeout(300);
  const open = await o.evaluate(() => ({ title: document.querySelector('dialog[open] h2')?.textContent, onDelete: document.activeElement.matches('dialog .danger') }));
  check(open.title === 'Clear everything?' && !open.onDelete && !!(await stored('highlights')), `double-click only asks (${JSON.stringify(open)})`);
  await o.screenshot({ path: path.join(out, 'confirm.png') });
  await o.keyboard.press('Escape'); await o.waitForTimeout(200);
  check(!(await o.locator('dialog').count()) && !!(await stored('highlights')) && await o.evaluate(() => document.activeElement.dataset.clear) === 'all', 'Esc cancels and returns to the button');
  for (const k of ['highlights', 'positions', 'prefs', 'keys', 'all']) { await o.locator(`[data-clear="${k}"]`).click(); await o.waitForTimeout(150); const t = await o.locator('dialog').innerText(); check(/\?/.test(t) && await o.locator('dialog button').count() === 2, `${k}: ${t.replace(/\s+/g, ' ')}`); await o.locator('dialog button', { hasText: 'Cancel' }).click(); }
  await o.locator('[data-clear="highlights"]').click(); await o.waitForTimeout(600); await o.locator('dialog .danger').click(); await o.waitForTimeout(300);
  check(!(await stored('highlights')), 'confirming clears highlights');
  await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'anthropic', model: 'claude-x' } }));
  const secret = (n) => o.evaluate((name) => new Promise((res) => { const q = indexedDB.open('lucid-secrets', 1); q.onsuccess = () => { const r = q.result.transaction('keys').objectStore('keys').get(name); r.onsuccess = () => { q.result.close(); res(r.result ?? null); }; }; }), n);
  await o.reload(); await o.waitForTimeout(900);
  await o.selectOption('#provider', 'anthropic', { force: true }); await o.fill('#key', 'test-key-1234'); await o.click('#save'); await o.waitForTimeout(400);
  const cfg = JSON.stringify(await stored('explain'));
  await o.click('#clear'); await o.waitForTimeout(500);
  const none = await secret('ai'); await o.click('#status .undo'); await o.waitForTimeout(500);
  check(none === null && await secret('ai') === 'test-key-1234' && JSON.stringify(await stored('explain')) === cfg, `AI key: Remove, then Undo (${await o.locator('#status').innerText()})`);
  await sw.evaluate(() => chrome.storage.local.set({ voice: { voice: 'openai:nova', rate: 1, highlight: 'word' } }));
  await o.evaluate(() => new Promise((res) => { const q = indexedDB.open('lucid-secrets', 1); q.onsuccess = () => { const t = q.result.transaction('keys', 'readwrite'); t.objectStore('keys').put('voice-5678', 'tts:openai'); t.oncomplete = () => { q.result.close(); res(); }; }; }));
  await o.reload(); await o.waitForTimeout(900);
  await o.click('nav.side [data-pane="voice"]');
  const rm = o.locator('.tts-key[data-provider="openai"] .tts-remove');
  await rm.focus(); await o.keyboard.press('Enter'); await o.waitForTimeout(600);
  const vGone = [await secret('tts:openai'), (await stored('voice')).voice, await o.evaluate(() => document.activeElement.className)];
  await o.keyboard.press('Enter'); await o.waitForTimeout(600);
  check(vGone[0] === null && vGone[1] === '' && vGone[2] === 'link undo' && await secret('tts:openai') === 'voice-5678' && (await stored('voice')).voice === 'openai:nova' && await rm.isVisible(), `voice key: Remove, then Undo from the keyboard (${JSON.stringify(vGone)} -> ${await o.locator('#tts-status').innerText()})`);
  // The same question in Lucid's settings window on the page, in dark mode.
  await page.emulateMedia({ colorScheme: 'dark' }); await page.bringToFront(); await send({ type: 'lucid:settings' }); await wait(1500);
  const f = page.frames().find((x) => x.url().includes('options.html'));
  await f.click('nav.side [data-pane="privacy"]'); await wait(200);
  await f.evaluate(() => { document.querySelector('#pane-privacy details').open = true; });
  await f.locator('[data-clear="all"]').click(); await wait(300);
  await page.screenshot({ path: path.join(out, 'confirm-embed-dark.png') });
  await page.keyboard.press('Escape'); await wait(300);
  check(await dock.locator('iframe').isVisible() && !(await f.locator('dialog').count()), "settings window: Esc closes the question, not the window");
  for (const w of [320, 400, 430, 520, 640]) {
    await o.setViewportSize({ width: w, height: 800 }); await o.waitForTimeout(150);
    const m = await o.evaluate(() => ({ sw: document.documentElement.scrollWidth, out: [...document.querySelectorAll('.pane button, .pane select, .pane input')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > innerWidth); }).map((e) => e.id || e.textContent) }));
    check(m.sw <= w && !m.out.length, `${w}px: everything fits (${JSON.stringify(m)})`);
  }
  await o.setViewportSize({ width: 320, height: 800 });
  await o.locator('#pane-voice').screenshot({ path: path.join(out, 'settings-320.png') });
} catch (e) { console.error(e); failed++; }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
