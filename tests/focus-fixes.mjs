// The interface review's focus fixes (findings 6, 7, 8 and 10): focus shows in Windows high contrast
// and on small buttons, images open from the keyboard, and white button text reads well in dark mode.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/focus-fixes'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync('dist', dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>']; manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const server = http.createServer((q, r) => {
  const svg = q.url.endsWith('.svg'), tiny = q.url.includes('formula');
  r.writeHead(200, { 'content-type': svg ? 'image/svg+xml' : 'text/html' });
  const P = '<p>Reading on the web is full of distractions, ads and sidebars that pull attention away from the text itself, so a calm page helps people think.</p>'.repeat(3);
  r.end(svg ? `<svg xmlns="http://www.w3.org/2000/svg" width="${tiny ? 20 : 600}" height="${tiny ? 20 : 300}"><rect width="100%" height="100%" fill="#8ab"/></svg>`
    : `<!doctype html><html lang="en"><title>Images</title><article><h1>Images here</h1>${P}<figure><img src="/plain.svg" width="600" height="300" alt="A plain picture"><figcaption>One</figcaption></figure>${P}<p><a href="https://example.com/more"><img src="/linked.svg" width="600" height="300" alt="Linked picture"></a></p>${P}<p>Text with <img src="/formula.svg" alt="tiny formula" width="60" height="60"> inside it, which goes on for a while so it counts as text.</p>${P}</article></html>`);
}).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(5000);
let failed = 0;
const check = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  const id = new URL(sw.url()).host;
  const page = await ctx.newPage(); await page.goto(url);
  const wait = (ms) => page.waitForTimeout(ms);
  const send = async (msg) => { const r = await sw.evaluate(async ([u, m]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, [url, msg]); await wait(450); return r; };
  const focus = () => page.evaluate(() => { const p = []; let a = document.activeElement; while (a) { p.push(a.id || a.getAttribute('aria-label') || a.dataset?.k || a.className || a.tagName); a = a.shadowRoot?.activeElement; } return p.join(' > '); });
  const reader = page.locator('#lucid-reader-host'), dock = page.locator('#lucid-dock-host'), undo = page.locator('#lucid-undo-host button');
  const stored = (k) => sw.evaluate(async (x) => (await chrome.storage.local.get(x))[x], k);

  await send({ type: 'lucid:open' }); await wait(500);
  const inReader = (fn, a) => page.evaluate(([f, x]) => new Function('r', 'x', `return (${f})(r, x)`)(document.getElementById('lucid-reader-host').shadowRoot, x), [fn.toString(), a]);
  const ring = (el) => { const c = getComputedStyle(el); return { style: c.outlineStyle, w: c.outlineWidth, color: c.outlineColor }; };

  // 8. Images from the keyboard
  const info = await inReader((r) => [...r.querySelectorAll('.lucid-body img')].map((i) => ({ src: i.src.split('/').pop(), tab: i.tabIndex, role: i.getAttribute('role'), label: i.getAttribute('aria-label') })));
  const by = (n) => info.find((x) => x.src === n);
  check(by('plain.svg')?.tab === 0 && by('plain.svg').role === 'button' && by('plain.svg').label === 'View image: A plain picture', `an image is a tab stop with a name (${JSON.stringify(info)})`);
  check(by('linked.svg')?.tab === -1 && by('formula.svg')?.tab !== 0, 'a linked image adds no second stop, and a tiny one is never a stop');
  let found = false;
  for (let i = 0; i < 40 && !found; i++) { await page.keyboard.press('Tab'); found = (await focus()).endsWith('View image: A plain picture'); }
  const r1 = await inReader((r) => { const c = getComputedStyle(r.activeElement); return `${c.outlineStyle} ${c.outlineWidth}`; });
  check(found && r1 === 'solid 2px', `Tab reaches it, with a ring (${r1})`);
  await page.screenshot({ path: path.join(out, 'image-focus.png') });
  await page.keyboard.press('Enter'); await wait(300);
  const box = () => inReader((r) => { const b = r.querySelector('.lucid-lightbox'); return b && { links: [...b.querySelectorAll('a')].map((a) => a.textContent), ring: getComputedStyle(b.querySelector('button')).outlineStyle + getComputedStyle(b.querySelector('button')).outlineWidth, top: document.elementFromPoint(...(({ x, y, width, height }) => [x + width / 2, y + height / 2])(b.querySelector('button').getBoundingClientRect()))?.id === 'lucid-reader-host' }; });
  const b1 = await box();
  check(!!b1 && (await focus()).endsWith('Close image') && b1.ring === 'solid2px' && b1.links.join() === 'Open original' && b1.top, `Enter opens it with focus and a ring on Close (${JSON.stringify(b1)})`);
  await page.screenshot({ path: path.join(out, 'viewer.png') });
  await page.keyboard.press('Tab'); const t1 = await inReader((r) => r.activeElement.textContent); await page.keyboard.press('Tab');
  check(t1 === 'Open original' && (await focus()).endsWith('Close image'), 'Tab stays in the viewer');
  await page.keyboard.press('Enter'); await wait(300);
  check(!(await box()) && (await focus()).endsWith('A plain picture'), `Enter on Close returns to the image (${await focus()})`);
  await page.keyboard.press(' '); await wait(300); const bySpace = !!(await box()); await page.keyboard.press('Escape'); await wait(300);
  check(bySpace && !(await box()) && (await focus()).endsWith('A plain picture') && await page.locator('#lucid-reader-host').count() === 1, 'Space opens it too; Esc closes just the viewer');
  await page.keyboard.press('Tab');
  const onLink = await inReader((r) => r.activeElement.tagName); await page.keyboard.press('Enter'); await wait(300);
  const b2 = await box(); const tabs = ctx.pages().length;
  await page.keyboard.press('Escape'); await wait(200);
  check(onLink === 'A' && b2?.links.join() === 'Open original,Open link' && await inReader((r) => r.activeElement?.tagName) === 'A', `a linked image opens too and keeps its link (${JSON.stringify([onLink, b2, tabs])})`);
  await reader.locator('.lucid-body img[src$="plain.svg"]').click(); await wait(300);
  const m = await box(); await reader.locator('.lucid-lightbox').click({ position: { x: 20, y: 200 } }); await wait(200);
  check(!!m && m.ring.startsWith('none') && !(await box()), `mouse: still opens and closes, no ring (${JSON.stringify(m)})`);

  // 7. Small buttons
  const small = await inReader((r) => {
    const sc = r.querySelector('.lucid-scroller');
    const kp = document.createElement('div'); kp.className = 'lucid-keypoints'; kp.id = 'probe';
    kp.innerHTML = '<div class="lucid-answer-tools"><button class="lucid-atool">a</button></div><button class="lucid-kp-redo">Redo</button>'; r.querySelector('.lucid-body').before(kp);
    return !!sc;
  });
  await page.keyboard.press('Tab');
  const rings = {};
  for (const [n, sel] of [['hint', '.lucid-aihint .lucid-x'], ['tool', '#probe .lucid-atool'], ['redo', '#probe .lucid-kp-redo']]) rings[n] = await inReader((r, s) => { const h = r.querySelector('.lucid-aihint'); h.hidden = false; const e = r.querySelector(s); e.focus(); const c = getComputedStyle(e); const o = `${e.matches(':focus-visible')} ${c.outlineStyle} ${c.outlineWidth} ${c.outlineColor}`; return o; }, sel);
  check(small && Object.values(rings).every((x) => x.startsWith('true solid 2px') && !x.includes('rgba(0, 0, 0, 0)')), `small buttons show a 2px ring (${JSON.stringify(rings)})`);
  await inReader((r) => r.getElementById('probe').remove());

  // 6. High contrast
  await page.emulateMedia({ forcedColors: 'active' });
  await dock.locator('[data-dock="aa"]').focus(); await page.keyboard.press('Enter'); await wait(400);
  const bad = [], names = {}; let n = 0;
  const deep = () => page.evaluate(() => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; if (!a) return null; const chain = [a, a.closest('label'), a.nextElementSibling, a.closest('.lucid-cfield'), a.closest('.z-switch')].filter(Boolean); const ok = chain.some((e) => { const c = getComputedStyle(e); return c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 1; }); return { ok, name: a.getAttribute('aria-label') || a.dataset.k || a.textContent.slice(0, 30) || a.className, tag: a.tagName }; });
  const walk = async (label, max) => { const seen = new Set(); for (let i = 0; i < max; i++) { await page.keyboard.press('Tab'); const d = await deep(); if (i === 2) await page.screenshot({ path: path.join(out, `hc-${label}.png`) }); if (!d || seen.has(d.name)) continue; seen.add(d.name); n++; if (!d.ok) bad.push(`${label}: ${d.name}`); } names[label] = [...seen]; };
  await walk('appearance', 25);
  await page.keyboard.press('Escape'); await wait(300);
  await dock.locator('[data-dock="ruler"]').click(); await wait(500);
  if (!(await dock.locator('.menu.sp').count())) await dock.locator('[data-more="ruler"]').first().click().catch(() => {});
  await wait(400);
  const guide = await dock.locator('.menu.sp').count();
  await dock.locator('.menu.sp button.g-close').focus();
  await walk('guide', 14);
  check(guide > 0 && !bad.length && n > 15, `high contrast: every control shows an outline (${n} controls; missing: ${bad.join(', ')}; guide: ${names.guide.join(' | ')})`);
  await page.emulateMedia({ forcedColors: null });
  await send({ type: 'lucid:ruler', on: false });

  // 10. White on purple
  const lum = `(c) => { const v = c.match(/[\\d.]+/g).slice(0, 3).map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; }`;
  const ratio = (f, sel, root) => f.evaluate(([s, l, ro]) => { const L = (0, eval)(l); const e = (ro ? document.getElementById(ro).shadowRoot : document).querySelector(s); const c = getComputedStyle(e); const a = L(c.color), b = L(c.backgroundColor); return Math.round((Math.max(a, b) + .05) / (Math.min(a, b) + .05) * 100) / 100; }, [sel, lum, root]);
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await inReader((r) => { r.getElementById('probe2')?.remove(); const d = document.createElement('div'); d.id = 'probe2'; d.className = 'lucid-explain-card lucid-note-card'; d.innerHTML = '<form class="lucid-ask-form"><button type="submit">Ask</button></form><button class="lucid-note-save">Save note</button>'; r.querySelector('.lucid-scroller').append(d); });
    const got = [await ratio(page, '#probe2 .lucid-note-save', 'lucid-reader-host'), await ratio(page, '#probe2 [type=submit]', 'lucid-reader-host')];
    await send({ type: 'lucid:settings' }); await wait(1300);
    const f = page.frames().find((x) => x.url().includes('options.html'));
    got.push(await ratio(f, 'button.primary'));
    if (scheme === 'dark') await page.screenshot({ path: path.join(out, 'save-dark.png') });
    check(got.every((x) => x >= 4.5), `${scheme}: Save note, Ask and Settings' Save read at 4.5:1 or better (${got.join(', ')})`);
    await send({ type: 'lucid:settings' }); await wait(300);
  }
} catch (e) { console.error(e); failed++; }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
