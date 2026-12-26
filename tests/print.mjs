// Print or save as PDF: the button, and what comes out on paper (a real PDF from Chrome), in light and
// dark themes and with the side panel open. PDFs in test-results/print. Needs pdftotext and pdftoppm.
import { chromium } from 'playwright';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/print'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync('dist', dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>']; manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const html = readFileSync('tests/fixtures/article.html', 'utf8').replace('<h2>The fix</h2>', '<figure><img src="/pic.svg" width="600" height="300" loading="lazy" alt="A chart"><figcaption>A chart far down</figcaption></figure><h2>The fix</h2>');
const server = http.createServer((q, r) => {
  if (q.url === '/pic.svg') { r.writeHead(200, { 'content-type': 'image/svg+xml' }); return r.end('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="#00aa55"/></svg>'); }
  r.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "default-src 'self'; style-src 'self'" }); r.end(html);
}).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(8000);
let failed = 0;
const check = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const page = await ctx.newPage(); await page.goto(url);
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const send = async (msg) => { await sw.evaluate(async (m) => { const t = (await chrome.tabs.query({})).find((x) => x.url.startsWith('http://localhost')); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, msg); await page.waitForTimeout(600); };
  const reader = page.locator('#lucid-reader-host'), dock = page.locator('#lucid-dock-host');
  const pdf = async (name) => {
    const f = path.join(out, `${name}.pdf`); writeFileSync(f, await page.pdf({ format: 'A4', printBackground: false, preferCSSPageSize: true }));
    const text = execFileSync('pdftotext', ['-layout', f, '-']).toString();
    execFileSync('pdftoppm', ['-r', '50', '-png', f, path.join(out, name)]);
    return { text, pages: text.split('\f').length - 1 };
  };
  await sw.evaluate((k) => chrome.storage.local.set({ highlights: { [k]: [{ id: 'a', quote: 'Paragraph 1. Reading on the web', prefix: '', at: 1, color: 'yellow', note: 'n' }] } }), url);
  await send({ type: 'lucid:open' });
  const btn = dock.locator('[data-dock="print"]');
  check(await btn.getAttribute('aria-label') === 'Print or save as PDF', 'the toolbar has "Print or save as PDF"');
  await btn.hover(); await page.waitForTimeout(700); await page.screenshot({ path: path.join(out, 'button.png') });
  const light = await pdf('light');
  const whole = (t) => [1, 6, 12].every((n) => t.includes(`Paragraph ${n}.`)) && /The fix/.test(t) && /First tip/.test(t) && /A chart far down/.test(t);
  check(whole(light.text) && light.pages >= 2, `the whole article is on ${light.pages} pages`);
  check((light.text.match(/Why calm reading matters/g) ?? []).length === 1 && /By Jane Writer/.test(light.text), 'its title once, with the author');
  check(!/Summary|Select any text|Outline|Turn off|min read|min left|Related:|Copyright|1x/.test(light.text), "none of Lucid's controls, nor the page underneath");

  await page.keyboard.press('m'); await page.waitForTimeout(500);
  await sw.evaluate(() => chrome.storage.local.set({ appearance: { theme: 'dark', custom: [] } })); await page.waitForTimeout(700);
  await reader.locator('.lucid-scroller').evaluate((e) => { e.scrollTop = 900; });
  await send({ type: 'lucid:ruler', on: true });
  const dark = await pdf('dark');
  check(dark.text === light.text, 'dark theme, scrolled down, side panel and guide on: the same pages');
  await page.emulateMedia({ media: 'print' });
  const look = await reader.locator('.lucid-body p').first().evaluate((p) => { const m = p.querySelector('mark'), c = (e, k) => getComputedStyle(e)[k]; return { fg: c(p, 'color'), size: c(p, 'fontSize'), mark: m && c(m, 'backgroundColor'), adjust: m && c(m, 'printColorAdjust') }; });
  check(look.fg === 'rgb(17, 17, 17)' && look.size === '16px' && look.mark && look.adjust === 'exact', `dark text, 12pt, highlights kept (${JSON.stringify(look)})`);
  await page.emulateMedia({ media: null });
  await send({ type: 'lucid:ruler', on: false });
  await send({ type: 'lucid:close' });
  const own = await pdf('page');
  check(/Related:/.test(own.text) && /Copyright/.test(own.text), 'with Reader View closed, the page prints as itself again');
  await send({ type: 'lucid:open' });
  for (const [w, want] of [[560, 'in the bar'], [510, 'in the bar'], [470, 'by Ctrl+P only'], [420, 'in the More menu']]) {
    await page.setViewportSize({ width: w, height: 860 }); await page.waitForTimeout(500);
    const inBar = await btn.count() > 0, more = dock.locator('[data-dock="more"]');
    let inMore = false;
    if (await more.count()) { await more.click(); await page.waitForTimeout(300); inMore = await dock.locator('[data-fold="print"]').count() > 0; await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
    const tools = await dock.locator('[data-dock="aa"], [data-dock="ruler"], [data-dock="notes"], [data-dock="settings"], [data-dock="hide"]').count();
    const fits = await dock.locator('.dock.rail').evaluate((e) => e.scrollWidth <= e.clientWidth && e.querySelector('.items').getBoundingClientRect().left >= 0);
    check((inBar ? 'in the bar' : inMore ? 'in the More menu' : 'by Ctrl+P only') === want && fits && (w < 450 || tools === 5), `${w}px: ${tools} tools in view, Print ${want} (${JSON.stringify({ inBar, inMore, fits })})`);
  }
  await page.setViewportSize({ width: 1280, height: 860 });
  // Last: the print window stays open here.
  await page.reload(); await send({ type: 'lucid:open' });
  await page.evaluate(() => { window.printed = 0; addEventListener('beforeprint', () => window.printed++); });
  await btn.click(); await page.waitForTimeout(800);
  check(await page.evaluate(() => window.printed) === 1, 'it opens the print window');
  check(await reader.locator('.lucid-body img').evaluate((i) => i.complete && i.naturalWidth > 0), 'a picture further down is loaded for it');
  check(errors.length === 0, `no errors on the page (${errors.join(' | ')})`);
} catch (e) { check(false, String(e)); }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
