// Highlight colors on every reading theme (+ custom ones): readable text, visible on the page, the five
// apart from each other, and the Highlights tab marker exactly the article's color. Saves a grid.
// Usage: node tests/hl-themes.mjs [outDir]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] || '/tmp/hlthemes'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, deviceScaleFactor: 1, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
// Five saved highlights, one per color, before Reader View opens.
const COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'];
await sw.evaluate(async ([u, cs]) => chrome.storage.local.set({ highlights: { [u]: cs.map((c, i) => ({ id: 'h' + i, quote: `Paragraph ${i + 1}. Reading on the web`, prefix: '', at: i, color: c })) } }), [url, COLORS]);
const page = await ctx.newPage(); await page.goto(url);
await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); await chrome.tabs.sendMessage(t.id, { type: 'lucid:open' }); }, url);
await page.waitForTimeout(1200);
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const R = (fn, arg) => page.evaluate(([f, a]) => new Function('r', 'a', `return (${f})(r, a)`)(document.getElementById('lucid-reader-host').shadowRoot, a), [String(fn), arg]);
check((await R((r) => r.querySelectorAll('mark.lucid-hl').length)) >= 5, 'five highlights shown');
const lum = (c) => { const v = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lab = (c) => { const [r, g, b] = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
const cdist = (a, b) => { const x = lab(a), y = lab(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
const themes = [['default'], ['light'], ['dark'], ['yellow'], ['blue'], ['contrast'], ['lowlight'], ['lowdark'], ['sepia'], ['custom-forest', '#0b3d2e', '#e8f5e9'], ['custom-rose', '#fde2e4', '#3a1f24'], ['custom-butter', '#fff3b0', '#2b2a1e'], ['custom-sky', '#1e3a5f', '#e6f0ff']];
const rows = [];
for (const [t, bg, fg] of themes) {
  await sw.evaluate(async ([t, bg, fg]) => chrome.storage.local.set({ appearance: bg ? { theme: 'draft', custom: [], draft: { bg, fg, accent: '#4f46e5' } } : { theme: t, custom: [] } }), [t, bg, fg]);
  await page.waitForTimeout(450);
  const c = await R((r, cs) => {
    const sc = r.querySelector('.lucid-scroller'); const st = getComputedStyle(sc);
    const marks = cs.map((c) => r.querySelector(`mark.lucid-hl[data-color="${c}"]`));
    return { page: st.backgroundColor, text: st.color, tints: cs.map((c) => st.getPropertyValue(`--hl-${c}`).trim()),
      marks: marks.map((m) => m ? getComputedStyle(m).backgroundColor : null), ink: marks.map((m) => m ? getComputedStyle(m).color : null) };
  }, COLORS);
  const textOk = c.marks.every((b, i) => !b || ratio(c.ink[i], b) >= Math.min(4.5, ratio(c.text, c.page) * 0.92));
  check(textOk, `${t}: text on every highlight readable (${c.marks.map((b, i) => b ? ratio(c.ink[i], b).toFixed(1) : '-').join(' / ')})`);
  const fromPage = c.marks.map((b) => cdist(b, c.page)), apart = Math.min(...c.marks.flatMap((a, i) => c.marks.slice(i + 1).map((b) => cdist(a, b))));
  // Low-contrast themes leave little room: the text has to stay readable first.
  const low = t.startsWith('low'), see = low ? 0.03 : 0.06, gap = low ? 0.035 : 0.04;
  check(fromPage.every((x) => x >= see) && apart >= gap, `${t}: each color stands out from the page (min ${Math.min(...fromPage).toFixed(3)}) and the five stay apart (min ${apart.toFixed(3)})`);
  rows.push({ t, ...c });
}
// The Highlights tab markers on the last few themes: same color as in the article.
await page.keyboard.press('m'); await page.waitForTimeout(400);
await R((r) => r.querySelector('.lucid-side [data-tab="highlights"], .lucid-side-btns button:last-child')?.click()); await page.waitForTimeout(400);
for (const t of ['default', 'dark', 'yellow', 'custom-forest']) {
  const th = themes.find((x) => x[0] === t);
  await sw.evaluate(async ([t, bg, fg]) => chrome.storage.local.set({ appearance: bg ? { theme: 'draft', custom: [], draft: { bg, fg, accent: '#4f46e5' } } : { theme: t, custom: [] } }), th);
  await page.waitForTimeout(450);
  const same = await R((r) => [...r.querySelectorAll('.lucid-side .lucid-hl-list > li')].map((li) => {
    const c = li.dataset.color; const mk = r.querySelector(`mark.lucid-hl[data-color="${c}"]`);
    return [c, getComputedStyle(li).backgroundImage.match(/rgba?\([^)]*\)/)?.[0], mk && getComputedStyle(mk).backgroundColor];
  }));
  check(same.length >= 5 && same.every(([, a, b]) => a === b), `${t}: Highlights tab markers match the article (${JSON.stringify(same)})`);
  await page.screenshot({ path: path.join(out, `side-${t}.png`) });
}
writeFileSync(path.join(out, 'tints.json'), JSON.stringify(rows, null, 1));
// Grid: each theme, the five colors under a line of its text.
const html = `<body style="margin:0;font:14px/1.4 Inter,system-ui;background:#e5e7eb;padding:16px"><div style="display:grid;grid-template-columns:140px repeat(5,1fr);gap:6px">
<b></b>${COLORS.map((c) => `<b style="text-transform:capitalize">${c}</b>`).join('')}
${rows.map((r) => `<div style="align-self:center">${r.t}</div>${r.tints.map((h) => `<div style="background:${r.page};color:${r.text};padding:10px 8px;font:15px Georgia,serif"><span style="background:${h};padding:1px 0">Reading on the web</span></div>`).join('')}`).join('')}
</div></body>`;
const g = await ctx.newPage(); await g.setViewportSize({ width: 1000, height: 200 }); await g.setContent(html);
await g.screenshot({ path: path.join(out, 'highlight-grid.png'), fullPage: true });
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
