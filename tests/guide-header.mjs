// Reading view's header while the Reading guide's Focus window dims the page: the bar is the same
// color as the dimmed page, follows the Dimming slider and the mode, goes back to normal with Tinted
// line and with the guide off, and its icons stay readable. Screenshots in test-results/guide-header.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/guide-header'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync('dist', dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>']; manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const page = await ctx.newPage(); await page.goto(url);
  const probe = await ctx.newPage(); await page.bringToFront();
  const send = async (msg) => { await sw.evaluate(async ([u, m]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, [url, msg]); await page.waitForTimeout(450); };
  const ruler = async (r) => { await sw.evaluate(async (r) => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings ?? {}), ruler: { ...(settings?.ruler ?? {}), ...r } } }); }, r); await page.waitForTimeout(500); };
  const theme = async (t) => { await sw.evaluate(async (theme) => { const { appearance } = await chrome.storage.local.get('appearance'); await chrome.storage.local.set({ appearance: { ...(appearance ?? {}), theme } }); }, t); await page.waitForTimeout(500); };
  // Real pixels, in CSS px.
  const pixels = async (pts) => {
    const png = (await page.screenshot()).toString('base64');
    return probe.evaluate(async ([png, pts]) => {
      const i = new Image(); i.src = `data:image/png;base64,${png}`; await i.decode();
      const c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0);
      return pts.map(([x, y]) => [...g.getImageData(x * 2, y * 2, 1, 1).data].slice(0, 3));
    }, [png, pts]);
  };
  const lum = (p) => { const [r, g, b] = p.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2);
  const shot = (n) => page.screenshot({ path: path.join(out, `${n}.png`) });
  const dock = page.locator('#lucid-dock-host');
  const color = (key) => dock.locator(`[data-dock="${key}"]`).first().evaluate((b) => getComputedStyle(b).color.match(/[\d.]+/g).slice(0, 3).map(Number));
  const at = (key) => dock.locator(`[data-dock="${key}"]`).first().evaluate((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left + 5), Math.round(r.top + 6)]; });

  await send({ type: 'lucid:open' });
  await page.mouse.move(600, 420);
  await page.evaluate(() => { const s = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller'); s.scrollTop = 330; });
  await ruler({ style: 'focus', dimness: 70 });
  await shot('light-off');
  const [plain] = await pixels([[400, 26]]);
  await dock.locator('[data-dock="ruler"]').click(); await page.waitForTimeout(300);
  await page.waitForTimeout(400); // opening the panel turns the guide on
  check(await page.locator('#lucid-ruler-host').count() === 1, 'the guide is on');
  await shot('light-panel');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  for (const [t, dims] of [['light', [0, 70, 100]], ['dark', [0, 70]], ['sepia', [70]], ['contrast', [70]]]) {
    await theme(t);
    for (const dimness of dims) {
      await ruler({ dimness });
      const [bar, body, tool, pill] = await pixels([[400, 26], [30, 640], await at('settings'), await at('listen-toggle')]);
      check(near(bar, body) && (t === 'contrast' || t === 'dark' || lum(bar) < 0.4), `${t}, dimming ${dimness}: the bar matches the dimmed page (${bar} / ${body})`);
      const a = contrast(await color('settings'), tool), b = contrast(await color('listen-toggle'), pill);
      check(a >= 4.5 && b >= 4.5, `${t}, dimming ${dimness}: icons are readable (${a.toFixed(1)}, ${b.toFixed(1)})`);
      await shot(`${t}-${dimness}`);
    }
  }
  await theme('light'); await ruler({ dimness: 70 });
  // The Turn off guide button lines up with the tools.
  const off = page.locator('#lucid-guide-off-host button');
  const [o, s] = [await off.boundingBox(), await dock.locator('[data-dock="settings"]').boundingBox()];
  check(o.y === s.y && o.height === s.height && o.x > 38 && o.x < 70, `Turn off guide sits by the logo and lines up with the tools (${JSON.stringify(o)})`);
  await page.setViewportSize({ width: 560, height: 720 }); await page.waitForTimeout(400); await shot('light-narrow');
  await page.setViewportSize({ width: 1280, height: 720 }); await page.waitForTimeout(400);
  await dock.locator('[data-dock="panel"]').click().catch(() => page.keyboard.press('m')); await page.waitForTimeout(600); await shot('light-side');
  await page.keyboard.press('m'); await page.waitForTimeout(500);
  await dock.locator('[data-dock="settings"]').hover(); await page.waitForTimeout(300); await shot('light-hover'); await page.mouse.move(600, 420);
  // The mode change glides, with the page.
  const mid = page.evaluate(() => new Promise((done) => {
    const d = document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dock'); const seen = new Set(); const t0 = performance.now();
    const f = () => { seen.add(getComputedStyle(d, "::before").boxShadow); performance.now() - t0 < 1500 ? requestAnimationFrame(f) : done(seen.size); }; f();
  }));
  await ruler({ style: 'ruler' });
  check((await mid) > 3, 'changing to Tinted line glides the bar back');
  const [tinted] = await pixels([[400, 26]]);
  check(near(tinted, plain), `Tinted line: the bar is its normal color (${tinted})`);
  await ruler({ style: 'focus' });
  await page.emulateMedia({ reducedMotion: 'reduce' }); await shot('light-reduced'); await page.emulateMedia({ reducedMotion: null });
  await page.emulateMedia({ forcedColors: 'active' }); await page.waitForTimeout(300); await shot('high-contrast'); await page.emulateMedia({ forcedColors: null });
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(300); await shot('light-system-dark'); await page.emulateMedia({ colorScheme: 'light' });
  // A selection pauses the guide, and the bar brightens with the page.
  await page.mouse.move(420, 300); await page.mouse.down(); await page.mouse.move(700, 300, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(700);
  await shot('light-paused');
  const paused = await page.evaluate(() => document.getElementById('lucid-ruler-host').style.opacity === '0');
  const [b2] = await pixels([[400, 26]]);
  check(paused && near(b2, plain), `selecting text pauses the guide and the bar with it (${paused}, ${b2})`);
  await page.mouse.click(60, 600); await page.waitForTimeout(500);
  await off.click(); await page.waitForTimeout(300);
  const [gone] = await pixels([[400, 26]]);
  check(near(gone, plain), `turning the guide off brings the bar back (${gone})`);
} catch (e) { console.error(e); failed++; }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
