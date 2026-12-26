// Reading view on a page with every tricky content type. Usage: node tests/edge-shots.mjs <outDir> [file]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] ?? '/tmp/edge'; mkdirSync(out, { recursive: true });
const file = process.argv[3] ?? 'edge.html';
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { const f = q.url === '/' ? 'article.html' : q.url.slice(1); try { const d = readFileSync('tests/fixtures/' + f); r.writeHead(200, { 'content-type': f.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); } catch { r.writeHead(404); r.end(); } }).listen(0);
const base = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
await ctx.route('https://www.youtube.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<body style="margin:0;background:#111;color:#fff;font:16px sans-serif;display:grid;place-items:center;height:100vh">YouTube player</body>' }));
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
if (process.env.THEME) await sw.evaluate(async (t) => chrome.storage.local.set({ appearance: { theme: t, custom: [] } }), process.env.THEME);
const page = await ctx.newPage(); await page.goto(base + file); await page.waitForTimeout(300);
await page.screenshot({ path: path.join(out, '0-original.png'), fullPage: true });
await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); await chrome.tabs.sendMessage(t.id, { type: 'lucid:open' }); }, base + file);
await page.waitForTimeout(1200);
const report = await page.evaluate(() => {
  const b = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-body');
  const q = (s) => b.querySelectorAll(s).length;
  return { imgs: [...b.querySelectorAll('img')].map((i) => `${i.getAttribute('src')?.split('/').pop()}|alt=${i.alt}|cap=${i.closest('figure')?.querySelector('figcaption')?.textContent ?? ''}`),
    table: q('table'), caption: b.querySelector('table caption')?.textContent, svg: q('svg'), svgText: [...b.querySelectorAll('svg text')].map((t) => t.textContent).join(','),
    canvas: q('canvas'), iframes: [...b.querySelectorAll('iframe')].map((f) => f.getAttribute('src')), video: q('video'),
    pre: q('pre'), preText: b.querySelector('pre')?.textContent.slice(0, 40), math: q('math'), katex: q('.katex'), mathText: [...b.querySelectorAll('p')].filter((p) => /MathML|KaTeX/.test(p.textContent)).map((p) => p.textContent),
    details: q('details'), inputs: q('input, button'), dl: q('dl'), sup: q('sup'), tweet: q('blockquote'), headings: [...b.querySelectorAll('h2')].map((h) => h.textContent) };
});
console.log(JSON.stringify(report, null, 1));
// A footnote link scrolls reading view to the footnote (no new tab).
const fn = await page.evaluate(async () => {
  const r = document.getElementById('lucid-reader-host').shadowRoot, sc = r.querySelector('.lucid-scroller');
  const a = r.querySelector('.lucid-body sup a'); const before = sc.scrollTop; a.click();
  await new Promise((res) => setTimeout(res, 900));
  return { target: a.getAttribute('target'), moved: sc.scrollTop > before + 100 };
});
console.log('footnote', JSON.stringify(fn), 'pages', ctx.pages().length);
const sc = await page.evaluateHandle(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller'));
const H = await page.evaluate((s) => s.scrollHeight, sc);
let i = 1;
for (let y = 0; y < H; y += 850) { await page.evaluate(([s, y]) => { s.scrollTop = y; }, [sc, y]); await page.waitForTimeout(250); await page.screenshot({ path: path.join(out, `r${String(i++).padStart(2, '0')}.png`) }); }
await ctx.close(); server.close();
