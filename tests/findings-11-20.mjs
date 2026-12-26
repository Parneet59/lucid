// Interface review findings 11, 12, 14 to 20: readable placeholder and Free tag, a guide that shows on
// dark pages, a switch for single-letter shortcuts, lang on Settings, the missing-key error marks its
// field, tooltips keep quiet after a click, a 24px options arrow, and one name for each thing.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/findings-11-20'; mkdirSync(out, { recursive: true });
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
const LUM = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
const ratio0 = (a, b) => { const x = LUM(a), y = LUM(b); return Math.round((Math.max(x, y) + .05) / (Math.min(x, y) + .05) * 100) / 100; };
let norm = async (c) => c;
const ratio = (a, b) => ratio0(a, b);
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  const id = new URL(sw.url()).host;
  const page = await ctx.newPage(); await page.goto(url);
  const wait = (ms) => page.waitForTimeout(ms);
  const send = async (msg) => { await sw.evaluate(async ([u, m]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, [url, msg]); await wait(450); };
  const R = (fn, a) => page.evaluate(([f, x]) => new Function('r', 'x', `return (${f})(r, x)`)(document.getElementById('lucid-reader-host')?.shadowRoot, x), [fn.toString(), a]);

  // 11, 12, 16, 20 in Settings
  const o = await ctx.newPage(); await o.goto(`chrome-extension://${id}/options.html`); await o.waitForTimeout(800);
  for (const scheme of ['light', 'dark']) {
    await o.emulateMedia({ colorScheme: scheme }); await o.waitForTimeout(150);
    const ph = await o.evaluate(() => { const i = document.getElementById('key'); return [getComputedStyle(i, '::placeholder').color, getComputedStyle(i).backgroundColor, i.placeholder]; });
    check(ratio(ph[0], ph[1]) >= 4.5, `${scheme}: the key field's hint reads at ${ratio(ph[0], ph[1])}:1 ("${ph[2]}")`);
    const tag = await o.evaluate(() => { const t = document.querySelector('.lb-tag:not(.muted)'); if (!t) return null; const g = document.createElement('canvas').getContext('2d'); const rgb = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); return `rgb(${[...g.getImageData(0, 0, 1, 1).data].slice(0, 3)})`; }; return [rgb(getComputedStyle(t).color), rgb(getComputedStyle(t).backgroundColor), t.textContent]; });
    check(!!tag && ratio(tag[0], tag[1]) >= 4.5, `${scheme}: the "${tag?.[2]}" tag reads at ${tag && ratio(tag[0], tag[1])}:1`);
  }
  await o.emulateMedia({ colorScheme: 'light' });
  check(await o.evaluate(() => document.documentElement.lang) === 'en' && await o.title() === 'Lucid settings', `Settings is marked English and called "${await o.title()}"`);
  // 17
  await o.selectOption('#provider', 'anthropic', { force: true }); await o.fill('#key', ''); await o.click('#save'); await o.waitForTimeout(300);
  const k = await o.evaluate(() => { const i = document.getElementById('key'); return { inv: i.getAttribute('aria-invalid'), by: i.getAttribute('aria-describedby'), focus: document.activeElement === i, msg: document.getElementById('status').textContent }; });
  check(k.inv === 'true' && k.by.split(' ').includes('status') && k.focus && /API key/.test(k.msg), `a missing key marks the field, links the message and puts the cursor there (${JSON.stringify(k)})`);
  await o.keyboard.type('x');
  check(await o.evaluate(() => !document.getElementById('key').hasAttribute('aria-invalid')), 'typing in the field clears the mark');
  await o.locator('#key').screenshot({ path: path.join(out, 'key.png') }).catch(() => {});
  // 15
  await o.click('nav.side [data-pane="a11y"]');
  const box = o.locator('#a-letters');
  check(await box.isChecked(), `"${await o.locator('label[for=a-letters]').textContent()}" is in Accessibility, on by default`);
  await box.click({ force: true }); await o.waitForTimeout(300);
  check((await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.letterKeys)) === false, 'turning it off is saved');

  // 15 in Reader View: M and H do nothing while it's off, and work again when it's on
  await page.bringToFront();
  await send({ type: 'lucid:open' }); await wait(500);
  const sideOpen = () => R((r) => !!r.querySelector('.lucid-side:not([hidden])'));
  const select = () => R((r) => { const p = [...r.querySelectorAll('.lucid-body p')].find((x) => x.textContent.length > 80); const t = document.createTreeWalker(p, 4).nextNode(); const g = document.createRange(); g.setStart(t, 0); g.setEnd(t, 30); const s = getSelection(); s.removeAllRanges(); s.addRange(g); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true })); });
  const marks = () => R((r) => r.querySelectorAll('mark.lucid-hl').length);
  await page.keyboard.press('m'); await wait(400); const mOff = await sideOpen();
  await select(); await wait(400); await page.keyboard.press('h'); await wait(400); const hOff = await marks();
  check(!mOff && hOff === 0, `off: M and H do nothing (${mOff}, ${hOff})`);
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.letterKeys = true; await chrome.storage.local.set({ settings }); }); await wait(300);
  await page.mouse.click(5, 400); await wait(200);
  await page.keyboard.press('m'); await wait(400); const mOn = await sideOpen();
  await page.keyboard.press('m'); await wait(300);
  await select(); await wait(400); await page.keyboard.press('h'); await wait(400);
  check(mOn && await marks() > 0, 'on: M and H work again');

  // 18: a click opens Appearance, and the tooltip doesn't come back over it
  const dock = page.locator('#lucid-dock-host');
  const tipShown = () => page.evaluate(() => !!document.getElementById('lucid-dock-host').shadowRoot.querySelector('.tip.show, [class*=tip].show'));
  await dock.locator('[data-dock="aa"]').hover(); await wait(300); const before = await tipShown();
  await dock.locator('[data-dock="aa"]').click(); await wait(400);
  const b = await dock.locator('[data-dock="aa"]').boundingBox(); await page.mouse.move(b.x + b.width / 2 + 2, b.y + b.height / 2 + 1); await wait(300);
  const after = await tipShown();
  await page.screenshot({ path: path.join(out, 'tooltip.png'), clip: { x: 760, y: 0, width: 520, height: 200 } });
  await page.mouse.move(600, 500); await wait(200); await dock.locator('[data-dock="aa"]').hover(); await wait(300); const back = await tipShown();
  check(before && !after && back, `the tip hides on click and stays hidden until the pointer leaves (${before}, ${after}, ${back})`);
  await page.keyboard.press('Escape'); await wait(300);

  // 14: the guide on Dark, compared with Light
  const band = async (theme) => {
    await sw.evaluate(async (t) => { const { appearance } = await chrome.storage.local.get('appearance'); await chrome.storage.local.set({ appearance: { ...(appearance ?? {}), theme: t } }); }, theme); await wait(500);
    await send({ type: 'lucid:ruler', on: true }); await wait(300);
    const shot = await page.screenshot({ clip: { x: 0, y: 300, width: 6, height: 200 } });
    await send({ type: 'lucid:ruler', on: false });
    return shot;
  };
  // Pixels: the band's middle against the page just above it, read from a canvas.
  const contrastOf = (buf) => page.evaluate(async (b64) => { const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const px = (y) => [...g.getImageData(2, y, 1, 1).data].slice(0, 3); return [px(Math.round(img.height / 2)), px(2)]; }, buf.toString('base64'));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.ruler = { ...settings.ruler, style: 'ruler', lineWidth: 1000, mode: 'fixed', position: 50, lineHeight: 56, opacity: 55, color: 'yellow' }; await chrome.storage.local.set({ settings }); });
  const ratios = {};
  for (const t of ['light', 'dark']) { const [inBand, page_] = await contrastOf(await band(t)); ratios[t] = ratio(`rgb(${inBand})`, `rgb(${page_})`); }
  check(ratios.dark >= 1.4, `on Dark the band now stands out (${ratios.dark}:1 against the page; Light ${ratios.light}:1)`);
  await sw.evaluate(async () => { const { appearance } = await chrome.storage.local.get('appearance'); await chrome.storage.local.set({ appearance: { ...appearance, theme: 'dark' } }); }); await wait(400);
  await send({ type: 'lucid:ruler', on: true }); await wait(300);
  await page.screenshot({ path: path.join(out, 'guide-dark.png'), clip: { x: 150, y: 250, width: 900, height: 300 } });
  await send({ type: 'lucid:ruler', on: false });
  await send({ type: 'lucid:close' });

  // 19: the floating toolbar's options arrow
  await send({ type: 'lucid:dock', on: true }); await wait(500);
  await page.evaluate(() => { const r = document.getElementById('lucid-dock-host').shadowRoot; r.querySelector('.dot')?.click(); }); await wait(500);
  const hit = await page.evaluate(() => { const r = document.getElementById('lucid-dock-host').shadowRoot; const m = r.querySelector('button.more'); if (!m) return null; const b = m.getBoundingClientRect(); const cx = b.x + b.width / 2, cy = b.y + b.height / 2; const at = (x, y) => r.elementFromPoint(x, y) === m; const who = (x, y) => { const e = r.elementFromPoint(x, y); return e?.className || e?.tagName; }; return { right: who(cx + 11, cy), size: Math.round(b.width), hits: [at(cx - 16, cy), at(cx + 6, cy), at(cx - 5, cy - 11), at(cx - 5, cy + 11)] }; });
  check(!!hit && hit.hits.every(Boolean), `the ${hit?.size}px options arrow has a 24px area to click (${JSON.stringify(hit)})`);

  // 20: names
  const texts = await page.evaluate(() => [...document.getElementById('lucid-dock-host').shadowRoot.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')).join('|'));
  const strings = readFileSync('dist/content.js', 'utf8') + readFileSync('dist/options.html', 'utf8') + readFileSync('dist/popup.js', 'utf8') + readFileSync('dist/popup.html', 'utf8') + readFileSync('dist/manifest.json', 'utf8') + readFileSync('dist/background.js', 'utf8').replace('token endpoint base URL', '');
  const visible = strings.replace(/\/\*[\s\S]*?\*\//g, ''); // CSS comments aren't shown
  const left = ['reading view', 'Reading view', 'Lucid options', 'distraction free', 'base URL'].filter((w) => visible.includes(w));
  check(!left.length && !/reading view/i.test(texts.replace(/Reader View/g, '')), `no "reading view", "Lucid options", "distraction free" or "base URL" left (${left.join(', ')})`);
} catch (e) { console.error(e); failed++; }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
