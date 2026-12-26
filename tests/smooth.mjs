// Theme changes, Reset to default, Edit note, and the way things open, fold and move:
// every glide passes through in-between positions, and with Reduce motion nothing moves.
// Screenshots in test-results/smooth.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/smooth'; mkdirSync(out, { recursive: true });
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
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const send = async (msg) => { await sw.evaluate(async ([u, m]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, [url, msg]); await page.waitForTimeout(500); };
  const reader = page.locator('#lucid-reader-host'), dock = page.locator('#lucid-dock-host');
  const shot = (n) => page.screenshot({ path: path.join(out, `${n}.png`) });
  // Every value `read` gives over `ms`, one a frame, while `act` runs.
  const during = async (host, sel, read, act, ms = 700) => {
    const seen = page.evaluate(([host, sel, read, ms]) => new Promise((done) => {
      const f = new Function('el', `return ${read}`), out = [], t0 = performance.now();
      const tick = () => { const el = document.getElementById(host)?.shadowRoot.querySelector(sel); out.push(el ? Math.round(f(el)) : null); performance.now() - t0 < ms ? requestAnimationFrame(tick) : done(out); };
      tick();
    }), [host, sel, read, ms]);
    await act();
    return seen;
  };
  const distinct = (l) => new Set(l.filter((x) => x !== null)).size;
  const R = 'lucid-reader-host', D = 'lucid-dock-host';
  const top = 'el.getBoundingClientRect().top', left = 'el.getBoundingClientRect().left', height = 'el.getBoundingClientRect().height';

  await send({ type: 'lucid:open' });
  await dock.locator('[data-dock="aa"]').click(); await page.waitForTimeout(400);
  await shot('appearance');
  const bg = () => reader.locator('.lucid-scroller').evaluate((s) => getComputedStyle(s).backgroundColor);
  const theme = () => reader.locator('.lucid-scroller').evaluate((s) => s.dataset.theme);
  const wipes = () => page.evaluate(() => document.getAnimations().filter((a) => a.effect.pseudoElement === '::view-transition-new(root)').map((a) => Object.keys(a.effect.getKeyframes()[0]).filter((k) => ['clipPath', 'opacity'].includes(k))[0]));
  const styles = () => page.evaluate(() => [...document.documentElement.children].filter((e) => e.tagName === 'STYLE').length);

  // ---- themes ----
  const reset = reader.locator('[data-k="reset-all"]');
  check(await reset.isDisabled(), 'Reset to default is off while everything is standard');
  await reader.locator('[data-k="theme-dark"]').click(); await page.waitForTimeout(150);
  check((await wipes()).includes('clipPath'), `picking a theme spreads its colors from the swatch (${await wipes()})`);
  await page.waitForTimeout(100); await shot('theme-wipe');
  await page.waitForTimeout(700);
  check((await theme()) === 'dark' && (await bg()) === 'rgb(31, 33, 37)' && (await styles()) === 0, `the theme is in and nothing is left behind (${await bg()})`);
  // Two quick picks: the last one wins.
  await reader.locator('[data-k="theme-sepia"]').click(); await reader.locator('[data-k="theme-yellow"]').click(); await page.waitForTimeout(900);
  check((await theme()) === 'yellow' && (await styles()) === 0, 'two quick picks: the last one wins');

  // ---- reset ----
  await reader.locator('[data-k="size+"]').click(); await reader.locator('[data-k="font"]').click(); await page.waitForTimeout(350);
  await reader.locator('.lucid-ap-fly .lucid-ap-choice').nth(1).click(); await page.waitForTimeout(200);
  // From Font to Line height: the list glides over instead of jumping.
  const fly = await during(R, '.lucid-ap-fly', top, () => reader.locator('[data-k="lineHeight"]').click());
  check(distinct(fly) > 4 && !(await reader.locator('.lucid-ap-fly').first().isHidden()), `the side list glides to the next row (${distinct(fly)} positions)`);
  await shot('list'); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const size = () => reader.locator('.lucid-scroller').evaluate((s) => s.style.getPropertyValue('--lucid-size') + s.style.getPropertyValue('--lucid-font').slice(0, 12));
  const changed = await size();
  await reset.scrollIntoViewIfNeeded(); await shot('reset-button');
  await reset.click(); await page.waitForTimeout(900);
  check((await theme()) === 'default' && (await size()) !== changed && /^20px/.test(await size()) && await reset.isDisabled(), `Reset to default: Auto colors and standard text (${await size()})`);
  await shot('reset-done');
  await page.locator('#lucid-undo-host button').click(); await page.waitForTimeout(900);
  check((await theme()) === 'yellow' && (await size()) === changed, `Undo brings it all back (${await size()})`);
  await reset.click(); await page.waitForTimeout(900);
  const kept = await sw.evaluate(async () => { const g = await chrome.storage.local.get(['appearance', 'settings']); return [g.appearance.theme, g.settings.defaultTypography?.fontSize]; });
  check(kept[0] === 'default' && kept[1] === 20, `the reset is saved (${kept})`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // ---- side panel, tabs, notes ----
  const slide = await during(R, '.lucid-side', left, () => page.keyboard.press('m'));
  check(distinct(slide) > 5 && slide.at(-1) === 0 && Math.min(...slide.filter((x) => x !== null)) < -150, `the side panel slides in (${distinct(slide)} positions)`);
  const bar = await during(D, '.dock', left, () => page.keyboard.press('m'));
  check(distinct(bar) === 1 && bar[0] === 0, `the header stays put above it (${distinct(bar)} positions)`);
  check(await reader.locator('.lucid-side').isHidden(), 'the side panel is gone after it slides out');
  // Highlight three passages.
  for (let i = 0; i < 3; i++) {
    await page.evaluate((i) => { const r = document.getElementById('lucid-reader-host').shadowRoot, p = r.querySelectorAll('.lucid-body p')[i]; const range = document.createRange(); range.setStart(p.firstChild, 0); range.setEnd(p.firstChild, 24); const s = r.getSelection?.() ?? getSelection(); s.removeAllRanges(); s.addRange(range); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true })); }, i);
    await page.waitForTimeout(300); await reader.locator('.lucid-selbar [data-action="highlight"]').click(); await page.waitForTimeout(300); await page.keyboard.press('Escape'); await page.waitForTimeout(150); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    if (!(await reader.count())) { await send({ type: 'lucid:open' }); }
  }
  await page.keyboard.press('m'); await page.waitForTimeout(500);
  await reader.locator('[data-tab="highlights"]').click(); await page.waitForTimeout(400);
  const items = reader.locator('.lucid-hl-list > li');
  check(await items.count() === 3 && /Add note/.test(await items.nth(0).innerText()), `three highlights, each with "Add note" (${await items.count()})`);
  const second = '.lucid-hl-list > li:nth-child(2)';
  const open = await during(R, second, top, () => items.nth(0).locator('[data-act="note"]').click());
  check(distinct(open) > 4, `the note box opens and the next highlight makes room (${distinct(open)} positions)`);
  await items.nth(0).locator('textarea').fill('Check this against the other study.'); await shot('note-writing');
  const saved = await during(R, second, top, () => items.nth(0).locator('[data-act="save-note"]').click());
  check(distinct(saved) > 4, `saving folds it again (${distinct(saved)} positions)`);
  const act = items.nth(0).locator('[data-act="note"]');
  check((await act.innerText()).trim() === 'Edit note' && await act.isVisible(), 'a saved note has an "Edit note" button');
  check(await act.evaluate((b) => b.getRootNode().activeElement === b), 'the keyboard is on Edit note after saving');
  await shot('note-saved');
  await act.click(); await page.waitForTimeout(350);
  const area = items.nth(0).locator('textarea');
  check(await area.inputValue() === 'Check this against the other study.', 'Edit note opens the note to change'); await shot('note-editing');
  await area.fill('Changed.'); await items.nth(0).locator('[data-act="save-note"]').click(); await page.waitForTimeout(400);
  check(/Changed\./.test(await items.nth(0).innerText()), 'the changed note is saved');
  await act.click(); await page.waitForTimeout(300); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  check(/Changed\./.test(await items.nth(0).innerText()) && await reader.count() === 1 && await area.count() === 0, 'Esc leaves the note as it was');
  const del = await during(R, second, top, () => items.nth(0).locator('[data-act="remove"]').click());
  check(distinct(del) > 3 && await items.count() === 2, `deleting one: the rest move up (${distinct(del)} positions)`);
  await page.keyboard.press('m'); await page.waitForTimeout(500);

  // ---- reading guide: the chosen mode's pill and the sliders ----
  await dock.locator('[data-dock="ruler"]').click(); await page.waitForTimeout(500);
  const pill = await during(D, '.menu .seg-ind', left, () => dock.locator('.menu .seg label').nth(1).click());
  check(distinct(pill) > 4, `the filled pill slides to Focus window (${distinct(pill)} positions)`); await shot('guide');
  const track = await dock.locator('.menu [data-ctl="lg-height"] .z-control').boundingBox();
  const knob = await during(D, '.menu [data-ctl="lg-height"] .z-thumb', left, () => page.mouse.click(track.x + track.width * .8, track.y + track.height / 2));
  check(distinct(knob) > 4, `a click on a slider glides its knob (${distinct(knob)} positions)`);
  await dock.locator('.menu .g-close').click(); await page.waitForTimeout(60);
  check(await dock.locator('.menu').evaluate((m) => m.classList.contains('sp') || m.hidden && getComputedStyle(m).display === 'none'), 'the panel keeps its look while it fades out');
  await page.waitForTimeout(400); await page.locator('#lucid-guide-off-host button').click(); await page.waitForTimeout(200);

  // ---- a narrow window: Custom's colors open under the themes ----
  await page.setViewportSize({ width: 640, height: 860 }); await page.waitForTimeout(400);
  await dock.locator('[data-dock="aa"]').click(); await page.waitForTimeout(400);
  const fold = await during(R, '[data-k="size-reset"]', top, () => reader.locator('[data-theme-choice="draft"]').click());
  const shut = await during(R, '[data-k="size-reset"]', top, () => reader.locator('[data-theme-choice="light"]').click());
  check(distinct(fold) > 4 && distinct(shut) > 4 && shut.at(-1) === fold[0], `Custom's colors fold open and shut (${distinct(fold)}, ${distinct(shut)} positions)`);
  await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1280, height: 860 }); await page.waitForTimeout(400);

  // ---- the web page's own panel ----
  await send({ type: 'lucid:close' });
  const P = 'lucid-page-panel-host';
  const pin = await during(P, '.panel', left, () => send({ type: 'lucid:panel', tab: 'contents' }), 1200);
  check(distinct(pin) > 5 && pin.at(-1) === 0, `the web page's panel slides in (${distinct(pin)} positions)`);
  const back = page.evaluate(() => new Promise((done) => { const l = [], t0 = performance.now(); const f = () => { l.push(Math.round(document.body.getBoundingClientRect().left)); performance.now() - t0 < 1000 ? requestAnimationFrame(f) : done(l); }; f(); }));
  await send({ type: 'lucid:panelClose' });
  const moved = await back;
  const inline = await page.evaluate(() => document.documentElement.getAttribute('style') ?? '');
  check(distinct(moved) > 4 && !/margin|width|transition/.test(inline), `the page glides back and keeps nothing of ours (${distinct(moved)} positions, "${inline}")`);

  // ---- Reduce motion: nothing moves ----
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await send({ type: 'lucid:open' });
  const still = await during(R, '.lucid-side', left, () => page.keyboard.press('m'));
  const stillOut = await during(R, '.lucid-side', left, () => page.keyboard.press('m'));
  check(distinct(still) <= 2 && !still.some((x) => x !== null && x !== 0) && distinct(stillOut) <= 2, `Reduce motion: the side panel only fades (${[...new Set(still)]} / ${[...new Set(stillOut)]})`);
  await dock.locator('[data-dock="aa"]').click(); await page.waitForTimeout(300);
  await reader.locator('[data-k="theme-dark"]').click(); await page.waitForTimeout(70);
  const w = await wipes();
  check(!w.includes('clipPath'), `Reduce motion: the theme only fades (${w})`);
  await page.waitForTimeout(400); check((await theme()) === 'dark', 'Reduce motion: the theme is in');
  await dock.locator('[data-dock="ruler"]').click(); await page.waitForTimeout(400);
  const pill2 = await during(D, '.menu .seg-ind', left, () => dock.locator('.menu .seg label').nth(0).click());
  check(distinct(pill2) <= 2, `Reduce motion: the pill doesn't slide (${distinct(pill2)})`);
  check(errors.length === 0, `no errors on the page (${errors.join('; ')})`);
} catch (e) { console.error(e); failed++; }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
