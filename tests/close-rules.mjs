// Every popup closes three ways: its ×, Esc, and a click outside (AI answer cards: only × and Esc). A popup holding typed text
// (note, Ask, theme name, settings key) stays open on a click outside. Usage: node tests/close-rules.mjs


import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const out = process.argv[2] ?? 'test-results/ui';
const src = process.argv[3] ?? 'dist';
const W = +(process.env.W ?? 1280), H = +(process.env.H ?? 800);
mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync(src, dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>'];
manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const server = http.createServer((req, res) => {
  const file = req.url === '/' ? 'article.html' : req.url.slice(1);
  let data;
  try { data = readFileSync(path.join('tests/fixtures', file)); } catch { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': file.endsWith('.svg') ? 'image/svg+xml' : 'text/html' });
  res.end(data);
}).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), {
  channel: 'chromium', headless: true, viewport: { width: W, height: H }, colorScheme: process.env.SCHEME === 'dark' ? 'dark' : 'light',
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
await ctx.route('https://api.anthropic.com/**', async (route) => {
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const body = [
    ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 0 } } }),
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
    ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'It means the web is noisy, so a calm view helps you stay with one idea at a time.' } }),
    ev('content_block_stop', { index: 0 }), ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 6 } }), ev('message_stop', {}),
  ].join('');
  await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body });
});
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings ?? {}), pageToolbar: true } }); }); // the toolbar is off by default
const ext = `chrome-extension://${new URL(sw.url()).host}`;
await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-opus-5-5' }, aiConfirmed: 'anthropic|claude-opus-5-5|' }));
const errors = [];
const watch = (p) => { p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); p.on('pageerror', (e) => errors.push(String(e))); };
const wait = (p, ms = 250) => p.waitForTimeout(ms);

// --- Popup and Settings pages ---
const opt = await ctx.newPage(); watch(opt);
await opt.goto(`${ext}/options.html`); await wait(opt, 600);
await opt.screenshot({ path: path.join(out, '03-settings-page.png') });
await opt.setViewportSize({ width: 420, height: 720 });
await opt.goto(`${ext}/options.html?embed=1`); await wait(opt, 600);
await opt.screenshot({ path: path.join(out, '04-settings-window.png') });
await opt.close();

// --- Original page: dock, its panels, page tools ---
const page = await ctx.newPage(); watch(page);
await page.goto(url);
const send = (msg) => sw.evaluate(async ([pageUrl, msg]) => {
  const tab = (await chrome.tabs.query({})).find((t) => t.url === pageUrl);
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  return chrome.tabs.sendMessage(tab.id, msg);
}, [url, msg]);
const results = [];
const check = (ok, what) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); };
const D = (fn, arg) => page.evaluate(([fn, arg]) => new Function('r', 'arg', `return (${fn})(r, arg)`)(document.getElementById('lucid-dock-host').shadowRoot, arg), [fn.toString(), arg]);
const R = (fn, arg) => page.evaluate(([fn, arg]) => new Function('r', 'arg', `return (${fn})(r, arg)`)(document.getElementById('lucid-reader-host').shadowRoot, arg), [fn.toString(), arg]);
const outside = async (x = 120, y = 700) => { await page.mouse.click(x, y); await wait(page, 400); };
const esc = async () => { await page.keyboard.press('Escape'); await wait(page, 400); };

// ---------- Original page: dock menus and the settings window ----------
await send({ type: 'lucid:dock', on: true }); await wait(page, 900);
await D((r) => r.querySelector('.dot').click()); await wait(page, 300);
const openMini = (k) => D((r, k) => r.querySelector(`[data-dock="${k}"]`).closest('.tool').querySelector('[data-more]').click(), k).then(() => wait(page, 400));
const menuOpen = () => D((r) => !r.querySelector('.menu').hidden);
for (const k of ['ruler']) { // Read aloud has no menu: its player bar holds the controls
  await openMini(k);
  const x = await D((r) => !!r.querySelector('.menu .m-close, .menu .g-close'));
  await D((r) => r.querySelector('.menu .m-close, .menu .g-close').click()); await wait(page, 400);
  const byX = !(await menuOpen());
  await openMini(k); await outside(); const byOut = !(await menuOpen());
  await openMini(k); await esc(); const byEsc = !(await menuOpen());
  check(x && byX && byOut && byEsc, `dock ${k} menu: × ${x && byX}, outside ${byOut}, Esc ${byEsc}`);
}
const setOpen = () => D((r) => !r.querySelector('.settings').hidden);
await D((r) => r.querySelector('[data-dock="settings"]').click()); await wait(page, 1200);
let frame;
for (let i = 0; i < 20 && !frame; i++) { frame = page.frames().find((f) => f.url().includes('options.html?embed=1') && !f.isDetached()); if (!frame) await wait(page, 200); }
await frame.waitForSelector('#key', { state: 'attached' });
await frame.fill('#key', 'sk-ant-typed-not-saved'); await wait(page, 200);
await outside(); const keptTyped = await setOpen();
await frame.fill('#key', ''); await wait(page, 200);
await outside(); const closedEmpty = !(await setOpen());
await D((r) => r.querySelector('[data-dock="settings"]').click()); await wait(page, 1200);
const sx = await D((r) => !!r.querySelector('.settings header button[aria-label="Close settings"]'));
await D((r) => r.querySelector('.settings header button[aria-label="Close settings"]').click()); await wait(page, 400);
const sByX = !(await setOpen());
check(keptTyped && closedEmpty && sx && sByX, `settings window: typed key keeps it open on outside click ${keptTyped}, empty closes ${closedEmpty}, × ${sx && sByX}`);
await D((r) => r.querySelector('.dot').click()); await wait(page, 300);

// ---------- Reading view ----------
await send({ type: 'lucid:open' }); await wait(page, 900);
const rail = (k) => D((r, k) => r.querySelector(`[data-dock="${k}"]`).click(), k).then(() => wait(page, 400));
const shown = (sel) => R((r, sel) => { const e = r.querySelector(sel); return !!e && !e.hidden; }, sel);
for (const [k, sel, name] of [['aa', '.lucid-appearance:not(.lucid-reading-settings)', 'Appearance'], ['settings', '.lucid-reading-settings', 'Reading settings']]) {
  await rail(k);
  const x = await R((r, sel) => !!r.querySelector(`${sel} [data-k="close"]`), sel);
  await R((r, sel) => r.querySelector(`${sel} [data-k="close"]`).click(), sel); await wait(page, 400);
  const byX = !(await shown(sel));
  await rail(k); await outside(); const byOut = !(await shown(sel));
  await rail(k); await esc(); const byEsc = !(await shown(sel));
  check(x && byX && byOut && byEsc, `${name}: × ${x && byX}, outside ${byOut}, Esc ${byEsc}`);
}
// Reading settings → All settings → back arrow returns to Reading settings. Underline links lives in the panel.
await rail('settings');
const ul0 = await R((r) => ({ on: r.querySelector('[data-k="underline"]')?.checked, plain: r.querySelector('.lucid-scroller').classList.contains('lucid-plain-links') }));
await R((r) => r.querySelector('[data-k="underline"]').click()); await wait(page, 500);
const ul1 = await R((r) => ({ on: r.querySelector('[data-k="underline"]')?.checked, plain: r.querySelector('.lucid-scroller').classList.contains('lucid-plain-links') }));
await R((r) => r.querySelector('[data-k="underline"]').click()); await wait(page, 500);
check(ul0.on === true && !ul0.plain && ul1.on === false && ul1.plain, `Reading settings: Underline links switch works in the panel (${JSON.stringify([ul0, ul1])})`);
await R((r) => r.querySelector('[data-k="all-settings"]').click()); await wait(page, 1200);
const allHead = await D((r) => { const b = r.querySelector('.settings:not([hidden]) header'); return b ? { title: b.querySelector('strong').textContent, back: !!b.querySelector('.s-back') } : null; });
await D((r) => r.querySelector('.settings header .s-back').click()); await wait(page, 600);
const afterBack = { settings: await D((r) => !r.querySelector('.settings').hidden), panel: await shown('.lucid-reading-settings') };
check(allHead?.title === 'All settings' && allHead.back && !afterBack.settings && afterBack.panel, `All settings has a back arrow that returns to Reading settings (${JSON.stringify({ allHead, afterBack })})`);
await esc();
// Customize colours: its own ×, and a theme name being typed keeps Appearance open.
await rail('aa');
await R((r) => r.querySelector('.lucid-appearance:not(.lucid-reading-settings) [data-k="colors"]').click()); await wait(page, 400);
const cx = await R((r) => !!r.querySelector('[data-k="colors-close"]'));
await R((r) => r.querySelector('[data-k="colors-close"]').click()); await wait(page, 400);
const cByX = !(await R((r) => !!r.querySelector('.lucid-ap-fly:not([hidden]) .lucid-ap-cust')));
await R((r) => r.querySelector('.lucid-appearance:not(.lucid-reading-settings) [data-k="colors"]').click()); await wait(page, 400);
await R((r) => { const i = r.querySelector('[data-k="hex-bg"]'); i.value = 'fef3c7'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(page, 300);
await R((r) => { const i = r.querySelector('[data-k="theme-name"]'); i.value = 'My calm theme'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(page, 100);
await outside();
const keptName = (await shown('.lucid-appearance:not(.lucid-reading-settings)')) && await R((r) => r.querySelector('[data-k="theme-name"]')?.value === 'My calm theme');
await R((r) => { const i = r.querySelector('[data-k="theme-name"]'); i.value = ''; }); await outside();
const closedNoName = !(await shown('.lucid-appearance:not(.lucid-reading-settings)'));
check(cx && cByX && keptName && closedNoName, `Customize colours: × ${cx && cByX}; typed theme name keeps it open ${keptName}; empty name closes ${closedNoName}`);
await R((r) => r.querySelector('.lucid-appearance [data-k="close"]')); // reset draft not needed
// Reading guide panel from the header
const guideOpen = () => D((r) => !r.querySelector('.menu').hidden);
await rail('ruler'); const gx = await D((r) => !!r.querySelector('.menu .g-close'));
await D((r) => r.querySelector('.menu .g-close').click()); await wait(page, 400); const gByX = !(await guideOpen());
await rail('ruler'); await outside(); const gByOut = !(await guideOpen());
await rail('ruler'); await esc(); const gByEsc = !(await guideOpen());
check(gx && gByX && gByOut && gByEsc, `Reading guide panel: × ${gx && gByX}, outside ${gByOut}, Esc ${gByEsc}`);
await send({ type: 'lucid:ruler', on: false }); await wait(page, 300);
// Cards on selected text
const selectP = (i, from, to) => R((r, [i, from, to]) => {
  r.querySelector('.lucid-toast')?.remove();
  const p = r.querySelectorAll('.lucid-body p')[i];
  p.scrollIntoView({ block: 'center' });
  const range = document.createRange();
  range.setStart(p.firstChild, from); range.setEnd(p.firstChild, to);
  const sel = r.getSelection(); sel.removeAllRanges(); sel.addRange(range);
  p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
}, [i, from, to]).then(() => wait(page, 300));
const card = () => R((r) => !!r.querySelector('.lucid-explain-card'));
const clearSel = () => R((r) => r.getSelection().removeAllRanges());
await selectP(2, 0, 60); await page.keyboard.press('e'); await wait(page, 900);
const ex = await R((r) => !!r.querySelector('.lucid-explain-card .lucid-x'));
await clearSel(); await outside(); const eKept = await card();
// Scrolling the reader far away and back while the card is open: it stays (user, 2026-12-11).
await R((r) => { r.querySelector('.lucid-scroller').scrollTop += 3000; }); await wait(page, 300); const eKeptScroll = await card();
await R((r) => { r.querySelector('.lucid-scroller').scrollTop = 0; }); await wait(page, 300);
await esc(); const eByOut = eKept && eKeptScroll && !(await card());
await selectP(2, 0, 60); await page.keyboard.press('e'); await wait(page, 900); await esc(); const eByEsc = !(await card());
await selectP(2, 0, 60); await page.keyboard.press('e'); await wait(page, 900);
await R((r) => r.querySelector('.lucid-explain-card .lucid-x').click()); await wait(page, 300); const eByX = !(await card());
check(ex && eByX && eByOut && eByEsc, `Explain card: × ${ex && eByX}, stays on outside click ${eKept} and scrolling ${eKeptScroll}, Esc ${eByEsc}`);
await selectP(2, 0, 60); await page.keyboard.press('a'); await wait(page, 500);
await R((r) => { const i = r.querySelector('.lucid-ask-input'); i.value = 'What does this mean for me?'; i.dispatchEvent(new Event('input', { bubbles: true })); });
await clearSel(); await outside(); const askKept = await card();
await R((r) => { r.querySelector('.lucid-ask-input').value = ''; }); await outside(); const askEmptyKept = await card();
await esc(); const askClosed = !(await card());
check(askKept && askEmptyKept && askClosed, `Ask card: stays on outside click, typed ${askKept} or empty ${askEmptyKept}; Esc closes ${askClosed}`);
await selectP(3, 0, 40);
await R((r) => r.querySelector('.lucid-selbar [data-action="highlight"]').click()); await wait(page, 300);
await R((r) => r.querySelector('.lucid-selbar [data-action="note"]')?.click()); await wait(page, 400);
const noteCard = () => R((r) => !!r.querySelector('.lucid-note-card'));
const hadNote = await noteCard();
await R((r) => { r.querySelector('.lucid-note-input').value = 'Remember this'; });
await clearSel(); await outside(); const noteKept = await noteCard();
await R((r) => r.querySelector('.lucid-note-card .lucid-x').click()); await wait(page, 300); const noteX = !(await noteCard());
check(hadNote && noteKept && noteX, `Note card: typed note keeps it open on outside click ${noteKept}; × closes ${noteX}`);
// Image lightbox
const lb = () => R((r) => !!r.querySelector('.lucid-lightbox'));
const openLb = () => R((r) => { const img = r.querySelector('.lucid-body img'); img?.scrollIntoView({ block: 'center' }); img?.click(); return !!img; }).then(async (had) => { await wait(page, 300); return had; });
if (await openLb()) {
  const lx = await R((r) => !!r.querySelector('.lucid-lightbox-x'));
  await R((r) => r.querySelector('.lucid-lightbox-x').click()); await wait(page, 300); const lByX = !(await lb());
  await openLb(); await page.mouse.click(20, 20); await wait(page, 300); const lByOut = !(await lb());
  await openLb(); await esc(); const lByEsc = !(await lb());
  check(lx && lByX && lByOut && lByEsc, `Image viewer: × ${lx && lByX}, outside ${lByOut}, Esc ${lByEsc}`);
}
console.log(errors.length ? `errors:\n${errors.join('\n')}` : 'no console errors');
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
await ctx.close();
server.close();
process.exit(results.every(Boolean) ? 0 : 1);
