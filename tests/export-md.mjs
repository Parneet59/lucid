// Export as Markdown in the Highlights tab, in Reader View and on the web page: what's in the
// downloaded file and its name, and where the button sits. Screenshots in test-results/export.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/export'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync('dist', dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>']; manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const H1 = 'Is *calm* reading: worth it?';
const html = readFileSync('tests/fixtures/article.html', 'utf8').replaceAll('Why calm reading matters', H1)
  .replace('Paragraph 2. Reading on', '1. Use snake_case and _this_ [link] &lt;b&gt; now. Reading on');
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "default-src 'self' 'unsafe-inline'" }); r.end(html); }).listen(0);
const base = `http://localhost:${server.address().port}/`, url = `${base}?id=7&utm_source=x#part`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), { channel: 'chromium', headless: true, acceptDownloads: true, viewport: { width: 1280, height: 860 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const page = await ctx.newPage(); await page.goto(url);
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const send = async (msg) => { await sw.evaluate(async (m) => { const t = (await chrome.tabs.query({})).find((x) => x.url.startsWith('http://localhost')); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, msg); await page.waitForTimeout(600); };
  const seed = (list) => sw.evaluate(([k, l]) => chrome.storage.local.set({ highlights: { [k]: l } }), [`${base}?id=7`, list]);
  const reader = page.locator('#lucid-reader-host'), panel = page.locator('#lucid-page-panel-host');
  const grab = async (host) => {
    const [d] = await Promise.all([page.waitForEvent('download'), host.locator('[data-act="export"]').click()]);
    return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') };
  };
  const day = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  await send({ type: 'lucid:open' });
  await page.keyboard.press('m'); await page.waitForTimeout(500);
  await reader.locator('[data-tab="highlights"]').click(); await page.waitForTimeout(400);
  check(await reader.locator('[data-act="export"]').count() === 0, 'nothing to export: no button');
  await send({ type: 'lucid:close' });

  // Saved out of order; the file follows the article.
  await seed([
    { id: 'b', quote: '1. Use snake_case and _this_ [link] <b> now.', prefix: '', at: 2, color: 'green', note: 'First line\nSecond line with **bold**' },
    { id: 'a', quote: 'Paragraph 1. Reading on', prefix: '', at: 3 },
    { id: 'gone', quote: 'Words the page no longer has', prefix: '', at: 1, note: 'Still mine' },
  ]);
  await send({ type: 'lucid:open' });
  if (await reader.locator('.lucid-side').isHidden()) await page.keyboard.press('m');
  await page.waitForTimeout(500); await reader.locator('[data-tab="highlights"]').click(); await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, 'reader.png') });
  const r = await grab(reader);
  const want = `# Is \\*calm\\* reading: worth it?

Link: <${base}?id=7>  
Exported: ${day}

## Highlights

> Paragraph 1. Reading on

---

> 1\\. Use snake_case and \\_this\\_ \\[link\\] \\<b> now.

**Note:** First line  
Second line with **bold**

---

> Words the page no longer has

**Note:** Still mine
`;
  check(r.text === want, `Reader View: title, link, date, then each highlight with its note, in article order${r.text === want ? '' : `\n${r.text}`}`);
  check(r.name === 'Is calm reading worth it - highlights.md', `the file is named after the article (${r.name})`);
  check((await reader.locator('[data-act="export"]').innerText()).trim() === 'Exported', 'the button says Exported');
  await page.waitForTimeout(2200);
  check((await reader.locator('[data-act="export"]').innerText()).trim() === 'Export as Markdown', 'and goes back to Export as Markdown');
  await send({ type: 'lucid:close' });

  await send({ type: 'lucid:panel', tab: 'highlights' });
  const p = await grab(panel);
  check(p.text === want && p.name === r.name, `the web page's panel gives the same file (${p.name})${p.text === want ? '' : `\n${p.text}`}`);
  await page.screenshot({ path: path.join(out, 'page.png') });
  await send({ type: 'lucid:panelClose' });

  // A long list: the button stays at the bottom, and the last row scrolls clear of it.
  await seed(Array.from({ length: 11 }, (_, i) => ({ id: `n${i}`, quote: `Paragraph ${i === 1 ? 12 : i + 1}. Reading on the web is full of distractions, ads, and sidebars that pull`, prefix: '', at: i, note: 'A note' })));
  for (const [name, host, box, open] of [['page', panel, '.content', () => send({ type: 'lucid:panel', tab: 'highlights' })], ['reader', reader, '.lucid-side-content', () => send({ type: 'lucid:open' })]]) {
    await open(); if (name === 'reader') { await reader.locator('[data-tab="highlights"]').click(); await page.waitForTimeout(400); }
    const at = () => host.locator(box).evaluate((c) => { const f = c.querySelector('.lucid-hl-foot').getBoundingClientRect(), l = [...c.querySelectorAll('.lucid-hl-list > li')].at(-1).getBoundingClientRect(); return { foot: Math.round(f.bottom), end: Math.round(c.getBoundingClientRect().bottom), clear: l.bottom <= f.top, scrolls: c.scrollHeight > c.clientHeight, wide: c.scrollWidth > c.clientWidth }; });
    const a = await at(); await page.screenshot({ path: path.join(out, `${name}-long.png`) });
    await host.locator(box).evaluate((c) => { c.scrollTop = 1e5; }); const b = await at();
    check(a.scrolls && !a.wide && a.foot === a.end && b.foot === b.end && b.clear, `${name}: with a long list the button stays at the bottom and covers nothing at the end (${JSON.stringify([a, b])})`);
    if (name === 'page') await send({ type: 'lucid:panelClose' });
  }
  // The reading progress sits on the window's top edge, above the header, and nothing covers it.
  await reader.locator('.lucid-scroller').evaluate((e) => { e.scrollTop = (e.scrollHeight - e.clientHeight) * .4; }); await page.waitForTimeout(500);
  const strip = async (name, x) => {
    const b = await reader.locator('.lucid-progress').evaluate((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, fill: Math.round(e.firstChild.getBoundingClientRect().width) }; });
    const png = await page.screenshot({ path: path.join(out, `progress-${name}.png`) });
    const px = await sw.evaluate(async ([b64, x, innerH]) => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()); const c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); return [[x, 0], [x, 1], [x, 4], [i.width - 5, 0], [i.width - 5, 30 * i.height / innerH]].map(([x, y]) => [...c.getImageData(x, y, 1, 1).data].slice(0, 3).join()); }, [png.toString('base64'), x, 860]);
    return { ...b, px };
  };
  for (const [name, side] of [['panel', true], ['plain', false], ['narrow', false], ['phone', false]]) {
    if (name === 'plain') { await page.keyboard.press('m'); await page.waitForTimeout(500); }
    const W = { narrow: 640, phone: 420 }[name] ?? 1280; await page.setViewportSize({ width: W, height: 860 }); await page.waitForTimeout(500);
    const s = await strip(name, 20);
    check(s.top === 0 && s.bottom === 2 && s.left === 0 && s.right === W && s.fill > 100 && s.px[0] === s.px[1] && s.px[1] !== s.px[2] && s.px[3] === s.px[4], `progress is a thin line on the top edge with nothing behind the rest of it, ${name}, the full width (${JSON.stringify(s)})`);
  }
  await page.setViewportSize({ width: 1280, height: 860 }); await page.keyboard.press('m'); await page.waitForTimeout(500);
  const bar = await page.evaluate(() => { const d = document.getElementById('lucid-dock-host').shadowRoot, r = document.getElementById('lucid-reader-host').shadowRoot; const b = (x) => x.getBoundingClientRect(); return { bar: b(d.querySelector('.dock.rail')).toJSON(), logo: b(d.querySelector('.brand')).left, side: b(r.querySelector('.lucid-side')).top, tools: b(d.querySelector('.items')).right }; });
  check(bar.bar.left === 0 && bar.bar.width === 1280 && bar.bar.bottom === 52 && bar.side === 52 && bar.logo === 16 && bar.tools === 1272, `logo left, tools right, the panel starts under the bar (${JSON.stringify([bar.logo, bar.tools, bar.side])})`);
  // Turn off guide sits beside the logo, clear of the tools, at every width.
  await send({ type: 'lucid:ruler', on: true });
  for (const W of [1280, 700, 560, 480]) {
    await page.setViewportSize({ width: W, height: 860 }); await page.waitForTimeout(600);
    const g = await page.evaluate(() => { const d = document.getElementById('lucid-dock-host').shadowRoot, o = document.getElementById('lucid-guide-off-host').shadowRoot.querySelector('button'); const l = d.querySelector('.brand').getBoundingClientRect(), b = o.getBoundingClientRect(); return { logo: Math.round(l.right), left: b.left, right: Math.round(b.right), tools: Math.round(d.querySelector('.items').getBoundingClientRect().left), shown: getComputedStyle(o).visibility === 'visible' }; });
    await page.screenshot({ path: path.join(out, `guide-${W}.png`) });
    check(!g.shown || (g.left >= g.logo && g.right <= g.tools), `${W}px: Turn off guide is clear of the logo and the tools (${JSON.stringify(g)})`);
  }
  check(errors.length === 0, `no errors on the page (${errors.join(' | ')})`);
} catch (e) { check(false, String(e)); }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
