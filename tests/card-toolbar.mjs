// The answer card sits beside its text (never in the side panel's gap), and the selection
// toolbar stays open on the other side of the text with the chosen action marked (user, 2026-12-22).
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || path.join(tmpdir(), 'card-toolbar'); mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
for (const scheme of ['light', 'dark']) {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1440, height: 760 }, colorScheme: scheme, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
  await ctx.route('https://api.anthropic.com/**', () => {}); // never answers: the card stays "thinking"
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  await sw.evaluate((s) => chrome.storage.local.set({ explain: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-opus-5-5' }, aiConfirmed: 'anthropic|claude-opus-5-5|', ...(s === 'dark' ? { appearance: { theme: 'dark', custom: [] } } : {}) }), scheme);
  const page = await ctx.newPage(); await page.goto(url);
  await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); await chrome.tabs.sendMessage(t.id, { type: 'lucid:open' }); }, url);
  await page.waitForTimeout(900);
  const R = (fn, arg) => page.evaluate(([f, a]) => eval(f)(document.getElementById('lucid-reader-host').shadowRoot, a), [String(fn), arg]);
  await page.keyboard.press('m'); await page.waitForTimeout(500);
  check(await R((r) => !r.querySelector('.lucid-side').hidden), `${scheme} side panel open`);
  const select = (y) => R((r, y) => { const p = r.querySelectorAll('.lucid-body p')[4]; p.scrollIntoView({ block: 'start' }); r.querySelector('.lucid-scroller').scrollTop -= y;
    const range = document.createRange(); range.setStart(p.firstChild, 0); range.setEnd(p.firstChild, Math.min(150, p.firstChild.length)); const sel = r.getSelection(); sel.removeAllRanges(); sel.addRange(range); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); }, y);
  const tall = () => R((r) => { const b = r.querySelector('.lucid-explain-card .lucid-card-body'); const d = document.createElement('div'); d.style.height = '600px'; b.append(d); });
  const state = () => R((r) => { const c = r.querySelector('.lucid-explain-card'), bar = r.querySelector('.lucid-selbar'), s = r.getSelection();
    const box = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom), right: Math.round(b.right) }; };
    const t = r.querySelector('.lucid-body p:nth-of-type(5)');
    return { card: box(c), side: c?.dataset.side, action: c?.dataset.action, bar: bar.hidden ? null : box(bar), on: [...bar.querySelectorAll('button.on')].map((b) => b.dataset.action),
      text: s.rangeCount ? box(s.getRangeAt(0)) : null, away: bar.dataset.away !== undefined }; });
  const overlap = (a, b) => a && b && a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y;

  // 1. Text low in the window, a long answer: the card goes above, the toolbar below the text.
  await select(450); await page.waitForTimeout(400);
  const t0 = (await state()).text;
  await page.keyboard.press('s'); await page.waitForTimeout(700); await tall(); await page.waitForTimeout(500);
  let st = await state();
  check(st.card && st.card.x >= 312 && st.card.w === 400, `${scheme} card stays beside the text, not in the panel (${JSON.stringify(st.card)})`);
  check(st.side === 'above' && st.bar && st.bar.y >= t0.bottom, `${scheme} answer above, toolbar under the text (${st.side}, bar ${JSON.stringify(st.bar)}, text ${JSON.stringify(t0)})`);
  check(st.on.join() === 'simplify', `${scheme} Simplify shows as on (${st.on})`);
  check(!overlap(st.card, st.bar), `${scheme} card doesn't cover the toolbar`);
  check(st.card.bottom <= t0.y, `${scheme} card doesn't cover its text (${st.card.bottom} vs ${t0.y})`);
  await page.screenshot({ path: path.join(out, `${scheme}-1-above.png`) });

  // 2. Another action swaps the answer in the same place.
  await R((r) => r.querySelector('.lucid-selbar button[data-action="explain"]').click()); await page.waitForTimeout(600);
  st = await state();
  check(st.action === 'explain' && st.side === 'above' && st.on.join() === 'explain' && st.bar, `${scheme} Explain swaps the answer, same side, toolbar still up (${st.action} ${st.side} ${st.on})`);
  check(await R((r) => r.querySelectorAll('.lucid-explain-card').length) === 1, `${scheme} one card`);

  // 3. A click in the margin keeps the toolbar with its answer; its buttons still work.
  await page.mouse.click(1350, 400); await page.waitForTimeout(500);
  st = await state();
  check(!!st.bar && !!st.card, `${scheme} clicking elsewhere keeps the card and its toolbar`);
  await R((r) => r.querySelector('.lucid-selbar button[data-action="simplify"]').click()); await page.waitForTimeout(500);
  check((await state()).action === 'simplify', `${scheme} toolbar still works after the click`);

  // 4. Esc closes both.
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  st = await state();
  check(!st.card && !st.bar, `${scheme} Esc closes the card and the toolbar (${JSON.stringify(st)})`);

  // 5. Text high in the window: card below, toolbar above.
  await select(120); await page.waitForTimeout(400);
  const t1 = (await state()).text;
  await page.keyboard.press('e'); await page.waitForTimeout(700);
  st = await state();
  check(st.side === 'below' && st.bar && st.bar.bottom <= t1.y && st.card.y >= t1.bottom && !overlap(st.card, st.bar), `${scheme} answer below, toolbar above (${JSON.stringify({ bar: st.bar, card: st.card, t1 })})`);
  check(st.card.x >= 312, `${scheme} card beside the text (${st.card.x})`);
  await page.screenshot({ path: path.join(out, `${scheme}-2-below.png`) });
  // 6. The × closes both.
  await R((r) => r.querySelector('.lucid-explain-card .lucid-x').click()); await page.waitForTimeout(400);
  st = await state();
  check(!st.card && !st.bar, `${scheme} × closes the card and the toolbar`);
  // 7. Scrolling away hides the toolbar, scrolling back shows it.
  await select(120); await page.waitForTimeout(300); await page.keyboard.press('e'); await page.waitForTimeout(500);
  await R((r) => { r.querySelector('.lucid-scroller').scrollTop += 1500; }); await page.waitForTimeout(400);
  check((await state()).away, `${scheme} toolbar waits out of sight while its text is scrolled away`);
  await R((r) => { r.querySelector('.lucid-scroller').scrollTop -= 1500; }); await page.waitForTimeout(400);
  st = await state();
  check(!st.away && !!st.bar, `${scheme} and comes back with it`);
  await page.keyboard.press('Escape');
  await ctx.close();
}
server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
