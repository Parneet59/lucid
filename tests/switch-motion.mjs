// Every switch glides between off and on: sampled 70ms after a click, the thumb must be part-way, in both directions,
// also with reduced motion (the OS setting and Lucid's own). Usage: node tests/switch-motion.mjs [dist]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const src = process.argv[2] ?? 'dist';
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
  channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings ?? {}), pageToolbar: true } }); }); // the toolbar is off by default
const ext = `chrome-extension://${new URL(sw.url()).host}`;
const results = [];
const check = (ok, what) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); };
const wait = (p, ms = 300) => p.waitForTimeout(ms);

// In the page: click `sel` (inside host's shadow root, or the document), wait 70ms, read the thumb's x.
async function sample(p, host, sel, thumb) {
  return p.evaluate(async ([host, sel, thumb]) => {
    const root = host ? document.getElementById(host).shadowRoot : document;
    const x = () => {
      const [s, pseudo] = thumb.split('::');
      const el = root.querySelector(s);
      if (!el) return NaN;
      const t = getComputedStyle(el, pseudo ? `::${pseudo}` : null).transform;
      return t === 'none' ? 0 : new DOMMatrix(t).m41;
    };
    const start = x();
    root.querySelector(sel).click();
    await new Promise((r) => setTimeout(r, 70));
    const mid = x();
    await new Promise((r) => setTimeout(r, 600));
    return { start, mid, end: x() };
  }, [host, sel, thumb]);
}
async function glide(p, host, sel, thumb, name) {
  for (const dir of ['first click', 'second click']) {
    const s = await sample(p, host, sel, thumb);
    const lo = Math.min(s.start, s.end), hi = Math.max(s.start, s.end);
    const ok = hi - lo > 8 && s.mid > lo + 0.5 && s.mid < hi - 0.5;
    check(ok, `${name} (${dir}): ${s.start.toFixed(1)} → ${s.mid.toFixed(1)} → ${s.end.toFixed(1)}`);
    await wait(p, 200);
  }
}

for (const mode of ['normal', 'reduce']) {
  console.log(`-- ${mode} motion`);
  // Settings page and the settings window
  const opt = await ctx.newPage();
  await opt.emulateMedia({ reducedMotion: mode === 'reduce' ? 'reduce' : 'no-preference' });
  for (const q of ['', '?embed=1']) {
    await opt.goto(`${ext}/options.html${q}`); await wait(opt, 700);
    for (const [id, tab] of [['s-everywhere', 'sites'], ['p-remember', 'privacy']]) {
      await opt.click(`nav.side [data-pane="${tab}"]`); await wait(opt, 300);
      if (await opt.evaluate((id) => !!document.getElementById(id)?.offsetParent, id)) await glide(opt, null, `#${id}`, `#${id}::after`, `Settings${q ? ' window' : ' page'} ${id}`);
    }
  }
  await opt.close();

  const page = await ctx.newPage();
  await page.emulateMedia({ reducedMotion: mode === 'reduce' ? 'reduce' : 'no-preference' });
  await page.goto(url);
  const send = (msg) => sw.evaluate(async ([pageUrl, msg]) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === pageUrl);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    return chrome.tabs.sendMessage(tab.id, msg);
  }, [url, msg]);
  const D = (fn, arg) => page.evaluate(([fn, arg]) => new Function('r', 'arg', `return (${fn})(r, arg)`)(document.getElementById('lucid-dock-host').shadowRoot, arg), [fn.toString(), arg]);

  // Dock (original page): Reading guide panel
  await send({ type: 'lucid:dock', on: true }); await wait(page, 900);
  await D((r) => r.querySelector('.dot').click()); await wait(page, 300);
  await D((r) => r.querySelector('[data-dock="ruler"]').closest('.tool').querySelector('[data-more]').click()); await wait(page, 500);
  for (const id of ['lg-show', 'lg-follow']) await glide(page, 'lucid-dock-host', `[data-ctl="${id}"] .z-switch`, `[data-ctl="${id}"] .z-thumb`, `Dock guide ${id}`);
  await page.keyboard.press('Escape'); await wait(page, 300);
  await D((r) => r.querySelector('.dot').click()); await wait(page, 300);

  // Reading view: header guide panel, Appearance's Content
  await send({ type: 'lucid:open' }); await wait(page, 900);
  await D((r) => r.querySelector('[data-dock="ruler"]').click()); await wait(page, 500);
  for (const id of ['lg-show', 'lg-follow']) {
    if (id !== 'lg-show' && !(await D((r) => !!r.querySelector('[data-ctl="lg-follow"]')))) { await D((r) => r.querySelector('[data-dock="ruler"]').click()); await wait(page, 500); }
    await glide(page, 'lucid-dock-host', `[data-ctl="${id}"] .z-switch`, `[data-ctl="${id}"] .z-thumb`, `Header guide ${id}`);
  }
  await page.keyboard.press('Escape'); await wait(page, 300);
  await D((r) => r.querySelector('[data-dock="aa"]').click()); await wait(page, 500);
  for (const k of ['outline', 'images', 'videos']) {
    await glide(page, 'lucid-reader-host', `[data-k="${k}"]`, `[data-k="${k}"]::after`, `Content ${k}`);
  }
  await page.close();
}
await ctx.close();
server.close();
const failed = results.filter((r) => !r).length;
console.log(`${results.length - failed}/${results.length} switches glide`);
process.exit(failed ? 1 : 0);
