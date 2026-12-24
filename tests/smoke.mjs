// Smoke test: loads the built extension in Chromium, opens a fixture article,
// toggles the reader from the service worker (same path as the shortcut),
// and checks the overlay rendered the article without the page chrome.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

// The real extension relies on activeTab (granted by a click), which a headless
// test can't produce, so the test copy also gets host access.
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync('dist', dist, { recursive: true });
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
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
// Lucid opens the connection to the AI service early (a bare HEAD, no key, no text)
// when the selection toolbar shows. Answer those here so each test sees real requests only.
const warmups = [];
{
  const route = ctx.route.bind(ctx);
  ctx.route = (pattern, handler) => route(pattern, (r, req) => {
    if (r.request().method() === 'HEAD') { warmups.push({ url: r.request().url(), headers: r.request().headers(), body: r.request().postData() }); return r.fulfill({ status: 200, body: '' }); }
    return handler(r, req);
  });
}
let failed = false;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed = true; };

try {
  // --- Voice ranking (pure functions) ---
  {
    const out = path.join(mkdtempSync(path.join(tmpdir(), 'lucid-voices-')), 'voices.mjs');
    await esbuild.build({ entryPoints: ['src/shared/voices.ts'], bundle: true, format: 'esm', outfile: out, logLevel: 'silent' });
    const V = await import(pathToFileURL(out).href);
    const mk = (name, lang, localService = true, isDefault = false) => ({ name, lang, voiceURI: name, localService, default: isDefault });
    const edge = [
      mk('Microsoft David - English (United States)', 'en-US', true, true),
      mk('Microsoft Zira - English (United States)', 'en-US'),
      mk('Microsoft Aria Online (Natural) - English (United States)', 'en-US', false),
      mk('Microsoft Denise Online (Natural) - French (France)', 'fr-FR', false),
      mk('Microsoft Sonia Online (Natural) - English (United Kingdom)', 'en-GB', false),
    ];
    const chrome = [
      mk('Samantha', 'en-US', true, true),
      mk('Google Deutsch', 'de-DE', false),
      mk('Google UK English Female', 'en-GB', false),
      mk('Google US English', 'en-US', false),
      mk('Alex', 'en-US'),
    ];
    check(V.bestVoice(edge, 'en-US').name.startsWith('Microsoft Aria Online (Natural)'), 'Edge: best English voice is a Natural voice');
    check(V.bestVoice(edge, 'fr-FR').name.includes('Denise'), 'Edge: French page gets the French Natural voice');
    check(V.bestVoice(chrome, 'en-US').name === 'Google US English', 'Chrome: best English voice is a Google voice');
    check(V.bestVoice(chrome, 'en-GB').name === 'Google UK English Female', 'Chrome: exact accent preferred within the same tier');
    check(V.bestVoice([mk('Alex', 'en-US'), mk('Samantha', 'en-US', true, true)], 'en-US').name === 'Samantha', 'no premium voices: falls back to the OS default');
    const chunks = V.chunkText('One. Two is longer. ' + 'Word '.repeat(80) + 'end.', 120);
    check(chunks.length > 2 && chunks.every((c) => c.length <= 121), `long text is spoken in short pieces (${chunks.map((c) => c.length).join(',')})`);
  }

  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  // The toolbar (dock) is off by default; most of these tests drive it, so turn it on.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...(settings ?? {}), pageToolbar: true } }); });
  const page = await ctx.newPage();
  if (process.env.DEBUG) page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.text()); });
  await page.goto(url);

  const toggle = () => sw.evaluate(async (pageUrl) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === pageUrl);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    return chrome.tabs.sendMessage(tab.id, { type: 'lucid:toggle' });
  }, url);

  const r1 = await toggle();
  check(r1.ok && r1.open, `toggle opens reader (${JSON.stringify(r1)})`);
  const info = await page.evaluate(() => {
    const root = document.getElementById('lucid-reader-host')?.shadowRoot;
    const body = root?.querySelector('.lucid-body');
    return {
      title: root?.querySelector('.lucid-title')?.textContent,
      paras: body?.querySelectorAll('p').length ?? 0,
      hasAside: body?.textContent.includes("won't believe"),
      hasAd: body?.textContent.includes('AD'),
      linkTarget: body?.querySelector('a')?.getAttribute('target'),
    };
  });
  check(info.title === 'Why calm reading matters', `title rendered (${info.title})`);
  check(info.paras >= 12, `paragraphs rendered (${info.paras})`);
  check(!info.hasAside && !info.hasAd, 'page clutter removed');
  check(info.linkTarget === '_blank', 'links open in new tab');

  await page.screenshot({ path: 'test-results/reader.png' });
  await page.keyboard.press('Escape');
  check(!(await page.$('#lucid-reader-host')), 'Esc closes reader');

  const r2 = await toggle();
  const r3 = await toggle();
  check(r2.open && r3.ok && !r3.open, 'toggle twice opens then closes (no double injection)');

  // --- Part 2: presets and typography ---
  const send = (msg) => sw.evaluate(async ([pageUrl, msg]) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === pageUrl);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    return chrome.tabs.sendMessage(tab.id, msg);
  }, [url, msg]);
  const shadow = (fn, arg) => page.evaluate(fn, arg);
  // Click a dock control (works whether the dock is collapsed or expanded).
  const dockClick = (key) => page.evaluate((key) => document.getElementById('lucid-dock-host').shadowRoot.querySelector(`[data-dock="${key}"]`).click(), key);
  const readerVars = () => shadow(() => {
    const sc = document.getElementById('lucid-reader-host')?.shadowRoot?.querySelector('.lucid-scroller');
    return sc ? { style: sc.getAttribute('style'), theme: sc.dataset.theme } : null;
  });

  // Presets change text settings only; colors are their own choice now.
  const a1 = await send({ type: 'lucid:applyPreset', presetId: 'night' });
  let v = await readerVars();
  check(a1.ok && a1.open && a1.presetId === 'night' && v?.style.includes('--lucid-size: 19px') && v.theme === 'default', `a preset sets text only; the color theme stays (${v?.theme})`);
  await send({ type: 'lucid:applyPreset', presetId: 'large' });
  v = await readerVars();
  check(v?.style.includes('--lucid-size: 26px') && v.theme === 'default', 'switching preset restyles the text live');

  // The Appearance panel: Color theme and Typography, nothing else.
  const ap = (fn, arg) => shadow(fn, arg);
  const apClick = (sel) => ap((sel) => document.getElementById('lucid-reader-host').shadowRoot.querySelector(`.lucid-appearance ${sel}, .lucid-ap-fly ${sel}`).click(), sel);
  const apState = () => ap(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const p = root.querySelector('.lucid-appearance');
    const sc = root.querySelector('.lucid-scroller');
    return {
      open: !p.hidden, title: p.querySelector('.lucid-ap-head strong')?.textContent,
      sections: [...p.querySelectorAll('h3')].map((x) => x.textContent),
      themes: [...p.querySelectorAll('[data-theme-choice]')].map((b) => b.querySelector('.lucid-sw-name').textContent),
      active: p.querySelector('[data-theme-choice][aria-checked="true"]')?.dataset.themeChoice ?? null,
      rows: [...p.querySelectorAll('.lucid-ap-row')].map((r) => `${r.querySelector('.lucid-ap-label')?.textContent}${r.querySelector('.lucid-ap-value')?.textContent ? '=' + r.querySelector('.lucid-ap-value').textContent : ''}`),
      size: p.querySelector('.lucid-stepper')?.title, sizeShown: !!p.querySelector('output'), presets: p.querySelectorAll('[data-preset-choice]').length, save: !!p.querySelector('[data-act="save-prefs"]'),
      style: sc.getAttribute('style'), theme: sc.dataset.theme, tone: sc.dataset.tone, bg: getComputedStyle(sc).backgroundColor,
    };
  });
  await send({ type: 'lucid:close' });
  await page.waitForTimeout(150);
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); if (!settings) return; settings.siteRules = {}; delete settings.defaultTypography; settings.pageTypography = {}; await chrome.storage.local.set({ settings }); });
  await send({ type: 'lucid:open' });
  await page.waitForTimeout(300);
  await dockClick('aa');
  await page.waitForTimeout(150);
  let s0 = await apState();
  check(s0.open && s0.title === 'Appearance' && s0.sections.join('|') === 'Color theme'
    && s0.themes.join('|') === 'Auto|Light|Dark|Sepia|Yellow|Blue|High contrast|Soft light|Soft dark' && s0.active === 'default'
    && s0.rows.join('|') === 'Customize colors|Text size|Font=Serif|Line height=Standard|Letter spacing=Standard|Page width=Standard' && s0.size === '100%' && !s0.sizeShown && !s0.presets && !s0.save,
    `the sun opens Appearance: nine color themes (Auto on), Customize colors, then text size, font, line height, letter spacing and page width (${JSON.stringify(s0)})`);
  await page.screenshot({ path: 'test-results/appearance.png' });
  // A theme changes colors only.
  await apClick('[data-theme-choice="dark"]');
  await page.waitForTimeout(400);
  let s1 = await apState();
  const savedLook = await sw.evaluate(async () => (await chrome.storage.local.get('appearance')).appearance);
  check(s1.active === 'dark' && s1.theme === 'dark' && s1.tone === 'dark' && s1.bg === 'rgb(31, 33, 37)' && s1.style.includes('--lucid-size: 20px') && savedLook?.theme === 'dark',
    `picking Dark recolors the article at once, keeps the text settings, and is remembered (${JSON.stringify({ theme: s1.theme, bg: s1.bg, saved: savedLook?.theme })})`);
  // The whole article follows: headings, links, captions, code, selection.
  const looks = () => ap(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const sc = root.querySelector('.lucid-scroller');
    const cs = (el) => el ? getComputedStyle(el) : null;
    return { h: cs(root.querySelector('.lucid-body h2'))?.color, a: cs(root.querySelector('.lucid-body a'))?.color, sel: getComputedStyle(sc).getPropertyValue('--sel').trim(), code: getComputedStyle(sc).getPropertyValue('--code').trim(), muted: getComputedStyle(sc).getPropertyValue('--muted').trim() };
  });
  const darkLooks = await looks();
  await apClick('[data-theme-choice="sepia"]');
  await page.waitForTimeout(200);
  const sepiaLooks = await looks();
  check(darkLooks.h !== sepiaLooks.h && darkLooks.a !== sepiaLooks.a && darkLooks.sel !== sepiaLooks.sel && darkLooks.code !== sepiaLooks.code && darkLooks.muted !== sepiaLooks.muted,
    `headings, links, selection, code and secondary text all follow the theme (${JSON.stringify({ darkLooks, sepiaLooks })})`);
  // Typography: size −/+ and Reset, font, line height, letter spacing; kept as you go.
  await apClick('[data-step="size+"]');
  await apClick('[data-step="size+"]');
  let s2 = await apState();
  await apClick('[data-k="size-reset"]');
  const s3 = await apState();
  await apClick('[data-step="size+"]');
  await page.waitForTimeout(500);
  const keptSize = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.defaultTypography?.fontSize);
  check(s2.size === '120%' && s2.style.includes('--lucid-size: 24px') && s3.size === '100%' && s3.style.includes('--lucid-size: 20px') && keptSize === 22 && (await apState()).theme === 'sepia',
    `text size steps 10% at a time, Reset goes back to 100%, it's kept, and the theme doesn't move (${s2.size}, ${s3.size}, saved ${keptSize}px)`);
  await apClick('[data-k="font"]');
  const flyInfo = () => ap(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const f = root.querySelector('.lucid-ap-fly'), p = root.querySelector('.lucid-appearance');
    const fr = f.getBoundingClientRect(), pr = p.getBoundingClientRect();
    const row = p.querySelector('.lucid-ap-row.open');
    return { open: !f.hidden, beside: fr.right <= pr.left + 1, level: row ? fr.top <= row.getBoundingClientRect().top + 12 && fr.bottom >= row.getBoundingClientRect().bottom - 12 : false, panelMain: !!p.querySelector('[data-theme-choice]'),
      items: [...f.querySelectorAll('button')].map((b) => b.textContent.trim() + (b.getAttribute('aria-checked') === 'true' ? '*' : '')), icons: f.querySelectorAll('.lucid-ap-fly-icon svg').length, row: row?.dataset.k };
  });
  await page.waitForTimeout(350); // the list glides out beside the panel
  const fontFly = await flyInfo();
  await apClick('[data-choice="font-hyperlegible"]');
  await apClick('[data-k="lineHeight"]');
  const lhFly = await flyInfo();
  await apClick('[data-choice="lh-1.9"]');
  await apClick('[data-k="letterSpacing"]');
  const lsFly = await flyInfo();
  await apClick('[data-choice="ls-0.05"]');
  // Page width: Narrow, Standard, Wide, Full, in ch so the column grows with the text.
  const colW = () => ap(() => Math.round(document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-article').getBoundingClientRect().width));
  await apClick('[data-k="pageWidth"]');
  const pwFly = await flyInfo();
  const widths = {};
  for (const x of [55, 0, 85]) { await apClick(`[data-choice="pw-${x}"]`); await page.waitForTimeout(80); widths[x] = await colW(); if (x !== 85) await apClick('[data-k="pageWidth"]'); }
  check(pwFly.items.join('|') === 'Narrow|Standard*|Wide|Full' && pwFly.icons === 4 && pwFly.row === 'pageWidth' && widths[55] < widths[85] && widths[85] < widths[0],
    `Page width: Narrow, Standard, Wide, Full with icons; each one widens the column (${JSON.stringify({ items: pwFly.items, widths })})`);
  await page.screenshot({ path: 'test-results/appearance-spacing.png' });
  const s4 = await apState();
  check(fontFly.open && fontFly.beside && fontFly.level && fontFly.panelMain && fontFly.row === 'font' && fontFly.items.join('|') === 'Sans-serif|Serif*|Atkinson Hyperlegible|OpenDyslexic|Verdana|Book|Monospace',
    `Font opens a list beside the panel, level with its row; the panel stays as it is (${JSON.stringify(fontFly)})`);
  check(lhFly.beside && lhFly.items.join('|') === 'Standard*|Loose|Very loose' && lhFly.icons === 3 && lsFly.items.join('|') === 'Standard*|Wide|Very wide' && lsFly.icons === 3 && lsFly.row === 'letterSpacing',
    `line height and letter spacing: names and icons only, a tick on the one in use (${JSON.stringify({ lh: lhFly.items, ls: lsFly.items })})`);
  check(s4.rows.join('|') === 'Customize colors|Text size|Font=Atkinson Hyperlegible|Line height=Loose|Letter spacing=Wide|Page width=Wide'
    && /Hyperlegible/.test(s4.style) && s4.style.includes('--lucid-width: 85ch') && s4.style.includes('--lucid-lh: 1.9') && s4.style.includes('--lucid-ls: 0.05em'),
    `font, line height, letter spacing and page width apply at once (${JSON.stringify(s4.rows)})`);
  // Keyboard: Esc steps back from a list, then closes.
  await apClick('[data-k="lineHeight"]');
  await page.keyboard.press('Escape');
  const escBack = { ...(await apState()), fly: (await flyInfo()).open };
  await page.keyboard.press('Escape');
  const escClosed = await apState();
  check(escBack.open && !escBack.fly && escBack.title === 'Appearance' && !escClosed.open && !!(await page.$('#lucid-reader-host')), `Esc closes the list, then the panel (reading view stays) (${JSON.stringify({ fly: escBack.fly })})`);
  await dockClick('aa');
  await page.waitForTimeout(100);
  // Customize colors: live, checked for contrast; built-in themes never change.
  await apClick('[data-k="colors"]');
  await page.waitForTimeout(350);
  const custFly = await ap(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const f = root.querySelector('.lucid-ap-fly'), p = root.querySelector('.lucid-appearance');
    const fr = f.getBoundingClientRect(), pr = p.getBoundingClientRect();
    return { open: !f.hidden, beside: fr.right <= pr.left, title: f.querySelector('h3')?.textContent, themesStay: p.querySelectorAll('[data-theme-choice]').length, panelTitle: p.querySelector('.lucid-ap-head strong')?.textContent };
  });
  check(custFly.open && custFly.beside && custFly.title === 'Customize colors' && custFly.themesStay >= 9 && custFly.panelTitle === 'Appearance',
    `Customize colors opens beside the panel; the themes stay in view (${JSON.stringify(custFly)})`);
  // One row per color (swatch, name, code, button). The button opens suggested colors with a picker below.
  const rows0 = await ap(() => { const f = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-ap-fly'); return { rows: [...f.querySelectorAll('.lucid-crow label')].map((l) => l.textContent), hex: f.querySelectorAll('.lucid-crow input.lucid-hex').length, trig: f.querySelectorAll('.lucid-ctrig').length, pops: f.querySelectorAll('.lucid-cpop').length, sw: f.querySelectorAll('.lucid-cs').length }; });
  await apClick('[data-k="cpop-bg"]');
  await page.waitForTimeout(150);
  const pop = await ap(() => { const f = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-ap-fly'); const t = f.querySelector('[data-k="cpop-bg"]'); return { expanded: t.getAttribute('aria-expanded'), sw: f.querySelectorAll('.lucid-cpop [data-k^="sw-bg-"]').length, picker: !!f.querySelector('.lucid-cpop .lucid-sv') && !!f.querySelector('.lucid-cpop input.lucid-hue'), pickerLast: f.querySelector('.lucid-cpop').lastElementChild.querySelector('.lucid-cs') !== null && f.querySelector('.lucid-cpop .lucid-cpop-x') !== null && f.querySelector('.lucid-cpop > .lucid-sv') !== null }; });
  await apClick('[data-k="sw-bg-#dbeafe"]');
  await page.waitForTimeout(400);
  const sw1 = await ap(() => { const r = document.getElementById('lucid-reader-host').shadowRoot; const f = r.querySelector('.lucid-ap-fly'); return { bg: getComputedStyle(r.querySelector('.lucid-scroller')).backgroundColor, hex: f.querySelector('[data-k="hex-bg"]').value, closed: !f.querySelector('.lucid-cpop'), focus: r.activeElement?.dataset.k, verdict: f.querySelector('.lucid-ap-verdict')?.textContent }; });
  await apClick('[data-k="cpop-bg"]');
  await page.waitForTimeout(100);
  const sw2 = await ap(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-ap-fly [data-k="sw-bg-#dbeafe"]')?.getAttribute('aria-checked'));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  const sw3 = await ap(() => { const r = document.getElementById('lucid-reader-host').shadowRoot; return { pop: !!r.querySelector('.lucid-cpop'), fly: !r.querySelector('.lucid-ap-fly').hidden }; });
  check(rows0.rows.join() === 'Background,Text,Accent' && rows0.hex === 3 && rows0.pops === 0 && rows0.sw === 0 && !rows0.trig && pop.expanded === 'true' && pop.sw === 8 && pop.picker && pop.pickerLast
    && sw1.bg === 'rgb(219, 234, 254)' && sw1.hex === 'dbeafe' && sw1.closed && sw1.focus === 'cpop-bg' && /Good contrast/.test(sw1.verdict) && sw2 === 'true' && !sw3.pop && sw3.fly,
    `Customize colors: a row per color; its square preview opens a picker with 8 suggestions below; a pick applies and closes; Esc closes only the suggestions (${JSON.stringify({ rows0, pop, sw1, sw2, sw3 })})`);
  const setHex = (key, val) => ap(([key, val]) => { const i = document.getElementById('lucid-reader-host').shadowRoot.querySelector(`.lucid-ap-fly [data-k="hex-${key}"]`); i.value = val; i.dispatchEvent(new Event('input', { bubbles: true })); }, [key, val]);
  const verdict = () => ap(() => { const m = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-ap-verdict .lucid-msg'); return { tone: m?.dataset.tone, text: m?.textContent ?? '' }; });
  await setHex('fg', '#e8e8e8');
  await setHex('bg', '#203040');
  await page.waitForTimeout(300);
  const c1 = await apState();
  const v1 = await verdict();
  await setHex('fg', '#2a3a4a');
  const v2 = await verdict();
  await setHex('fg', '#e8e8e8');
  await page.screenshot({ path: 'test-results/appearance-colors.png' });
  check(c1.bg === 'rgb(32, 48, 64)' && c1.theme === 'draft' && v1.tone !== 'err' && /\(11\.0:1\)/.test(v1.text) && v2.tone === 'err' && /hard to read/.test(v2.text),
    `color changes show at once, and too little contrast is called out (${JSON.stringify({ bg: c1.bg, v1, v2 })})`);
  await ap(() => { const i = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-ap-fly [data-k="theme-name"]'); i.value = 'Night blue'; });
  await apClick('[data-k="save-theme"]');
  await page.waitForTimeout(400);
  let look = await sw.evaluate(async () => (await chrome.storage.local.get('appearance')).appearance);
  const mine = look.custom[0];
  check(look.custom.length === 1 && mine.name === 'Night blue' && mine.bg === '#203040' && look.theme === mine.id && !look.draft, `Save theme keeps it under its name (${JSON.stringify(look)})`);
  // Rename, then delete.
  await ap(() => { const i = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-ap-fly [data-k="theme-name"]'); i.value = 'Deep blue'; i.dispatchEvent(new Event('change')); });
  await page.waitForTimeout(400);
  look = await sw.evaluate(async () => (await chrome.storage.local.get('appearance')).appearance);
  const renamed = look.custom[0]?.name;
  await apClick('[data-k="colors"]');
  const s5 = await apState();
  await apClick('[data-theme-choice="light"]');
  await page.waitForTimeout(150);
  const lightNow = await apState();
  check(renamed === 'Deep blue' && s5.themes.at(-1) === 'Deep blue' && s5.active === mine.id && lightNow.bg === 'rgb(255, 255, 255)',
    `a saved theme can be renamed and shows after the built-ins; Light is untouched (${JSON.stringify({ renamed, last: s5.themes.at(-1), light: lightNow.bg })})`);
  await apClick(`[data-theme-choice="${mine.id}"]`);
  await apClick('[data-k="colors"]');
  await apClick('[data-k="delete-theme"]');
  await page.waitForTimeout(400);
  look = await sw.evaluate(async () => (await chrome.storage.local.get('appearance')).appearance);
  check(look.custom.length === 0 && look.theme === 'default', `Delete removes it and goes back to Auto (${JSON.stringify(look)})`);
  await apClick('[data-k="colors"]');
  await apClick('[data-theme-choice="sepia"]');
  await page.waitForTimeout(400);
  // Kept across visits.
  await send({ type: 'lucid:close' });
  await send({ type: 'lucid:open' });
  v = await readerVars();
  check(v.theme === 'sepia' && v.style.includes('--lucid-lh: 1.9'), `reopening keeps the color theme and the text settings (${v.theme})`);
  await send({ type: 'lucid:close' });
  // Colors saved with text settings by an earlier version carry over once.
  await sw.evaluate(async () => {
    await chrome.storage.local.remove('appearance');
    const { settings } = await chrome.storage.local.get('settings');
    settings.defaultTypography = { ...settings.presets[0].typography, theme: 'lowglare' };
    await chrome.storage.local.set({ settings });
  });
  await send({ type: 'lucid:open' });
  v = await readerVars();
  check(v.theme === 'lowdark', `an older saved theme carries over (${v.theme})`);
  await send({ type: 'lucid:close' });
  await sw.evaluate(async () => {
    await chrome.storage.local.set({ appearance: { theme: 'default', custom: [] } });
    const { settings } = await chrome.storage.local.get('settings');
    settings.siteRules = {}; delete settings.defaultTypography; settings.pageTypography = {};
    await chrome.storage.local.set({ settings });
  });

  // Default preset applies on sites without a rule.
  await sw.evaluate(async (id) => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.siteRules = {}; settings.defaultPresetId = 'compact';
    await chrome.storage.local.set({ settings });
  });
  const def = await send({ type: 'lucid:open' });
  check(def.presetId === 'compact', 'default preset used when no site rule');
  await send({ type: 'lucid:close' });

  // The Focus preset is gone: anything that pointed at it, or saved exactly its settings, falls back.
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    const oldFocus = { ...settings.presets[0].typography, font: 'hyperlegible', fontSize: 21, lineHeight: 1.75, width: 640, focus: true };
    settings.presets = [...settings.presets, { id: 'focus', name: 'Focus', builtIn: true, typography: oldFocus }];
    settings.defaultPresetId = 'focus';
    settings.siteRules = { localhost: { presetId: 'focus' } };
    settings.defaultTypography = oldFocus;
    await chrome.storage.local.set({ settings });
  });
  const noFocus = await send({ type: 'lucid:open' });
  v = await readerVars();
  check(noFocus.presetId === 'classic' && v.style.includes('--lucid-size: 20px'),
    `the Focus preset is gone, and an old Focus choice falls back to the default (${noFocus.presetId})`);
  // Paragraph focus was on somewhere: the Reading guide now uses the Focus guide style.
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.ruler = { ...settings.ruler, style: 'ruler' };
    settings.presets = settings.presets.filter((p) => p.id !== 'focus');
    settings.defaultPresetId = 'classic'; settings.siteRules = {}; delete settings.defaultTypography;
    settings.pageTypography = { 'https://example.com/a': { ...settings.presets[0].typography, fontSize: 23, focus: true } };
    await chrome.storage.local.set({ settings });
  });
  await page.waitForTimeout(200);
  await dockClick('ruler');
  await page.waitForTimeout(300);
  const focusBand = await page.evaluate(() => !!document.getElementById('lucid-ruler-host')?.shadowRoot?.querySelector('.dim'));
  check(focusBand, 'anyone who had Paragraph focus on gets the Focus guide');
  await dockClick('ruler');
  await send({ type: 'lucid:close' });
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.presets = settings.presets.filter((p) => p.id !== 'focus');
    settings.defaultPresetId = 'classic'; settings.siteRules = {}; delete settings.defaultTypography;
    settings.pageTypography = {}; settings.ruler = { ...settings.ruler, style: 'ruler' };
    await chrome.storage.local.set({ settings });
  });

  // Auto-open: rule + permission registers content.js; a reload opens the reader.
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.siteRules = { localhost: { autoOpen: true } };
    await chrome.storage.local.set({ settings });
  });
  await page.waitForTimeout(300);
  await page.reload();
  const auto = await page.waitForSelector('#lucid-reader-host', { timeout: 3000 }).then(() => true, () => false);
  check(auto, 'auto-open opens the reader on page load');
  await page.screenshot({ path: 'test-results/reader-panel.png' });

  // --- Part 3: reading aids ---
  await send({ type: 'lucid:close' });
  await page.waitForTimeout(100);
  const dys = await send({ type: 'lucid:applyPreset', presetId: 'dyslexia' });
  const fontOk = await page.evaluate(async () => {
    await document.fonts.ready;
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const fam = getComputedStyle(root.querySelector('.lucid-article')).fontFamily;
    await document.fonts.load("16px 'Lucid OpenDyslexic'");
    return { fam, loaded: document.fonts.check("16px 'Lucid OpenDyslexic'") };
  });
  check(dys.presetId === 'dyslexia' && fontOk.fam.includes('OpenDyslexic') && fontOk.loaded, `dyslexia preset loads OpenDyslexic (${JSON.stringify(fontOk)})`);

  // Word anchors come from the Bionic reading preset (no switch in the panel).
  const setAid = async (key, on) => { await send({ type: 'lucid:applyPreset', presetId: on ? 'bionic' : 'classic' }); await page.waitForTimeout(100); };
  const anchorsBefore = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-anchor').length);
  await setAid('anchors', true);
  const anchors = await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const first = root.querySelector('.lucid-body p .lucid-anchor');
    return {
      count: root.querySelectorAll('.lucid-anchor').length,
      inCode: root.querySelectorAll('pre .lucid-anchor').length,
      weight: getComputedStyle(first).fontWeight,
      first: first.textContent + first.nextSibling.textContent,
      text: root.querySelector('.lucid-body p').textContent.slice(0, 30),
    };
  });
  check(anchorsBefore === 0 && anchors.count > 100 && anchors.inCode === 0 && anchors.weight === '700', `word anchors bold word starts, skip code (${JSON.stringify(anchors)})`);
  check(anchors.text.startsWith('Paragraph 1. Reading on the'), 'anchors keep the text intact');
  await setAid('anchors', false);
  const offWeight = await shadow(() => getComputedStyle(document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-body p .lucid-anchor')).fontWeight);
  check(offWeight === '400', 'anchors off un-bolds');

  await dockClick('aa');
  await page.waitForTimeout(100);
  const aidRows = await shadow(() => { const p = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-appearance'); return { more: !!p.querySelector('[data-k="more"]'), sliders: p.querySelectorAll('input[type=range]').length, h3: [...p.querySelectorAll('h3')].map((x) => x.textContent) }; });
  check(!aidRows.more && !aidRows.sliders && aidRows.h3.join() === 'Color theme', `Appearance has no More text options and no Typography label (${JSON.stringify(aidRows)})`);
  await dockClick('aa');
  await page.screenshot({ path: 'test-results/reader-aids.png' });

  // --- Part 4: article map + resume ---
  await send({ type: 'lucid:close' });
  await page.waitForTimeout(150);
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.siteRules = {}; settings.defaultPresetId = 'classic'; delete settings.defaultTypography; settings.pageTypography = {};
    await chrome.storage.local.set({ settings, positions: {} });
  });
  await sw.evaluate(() => chrome.storage.local.remove('sideOpen'));
  await send({ type: 'lucid:open' });
  await page.waitForTimeout(400);
  const sideState = () => shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const side = root.querySelector('.lucid-side');
    const nav = root.querySelector('.lucid-map');
    return { open: !side.hidden, left: Math.round(side.getBoundingClientRect().left), handle: !root.querySelector('.lucid-side-handle').hidden, items: [...nav.querySelectorAll('li')].map((l) => l.textContent) };
  });
  const mapOff = await sideState();
  check(!mapOff.open && !mapOff.handle, `the outline is off by default, with no tab showing (${JSON.stringify(mapOff)})`);
  await page.keyboard.press('m');
  const mapInfo = await sideState();
  check(mapInfo.open && mapInfo.left < 40 && mapInfo.items.includes('The problem') && mapInfo.items.includes('The fix'), `m shows the outline on the left (${JSON.stringify(mapInfo)})`);
  await page.keyboard.press('m');
  const collapsed = await sideState();
  await page.keyboard.press('m');
  const sideBack = await sideState();
  check(!collapsed.open && !collapsed.handle && sideBack.open, `m hides it and shows it again (${JSON.stringify(collapsed)})`);
  await shadow(() => [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-map button')].find((b) => b.textContent === 'The fix').click());
  await page.waitForTimeout(900);
  const jumped = await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const fix = [...root.querySelectorAll('.lucid-body h2')].find((x) => x.textContent === 'The fix');
    return {
      top: Math.round(fix.getBoundingClientRect().top),
      active: root.querySelector('.lucid-map li.on')?.textContent,
      pct: root.querySelector('.lucid-map-pct').textContent,
      bar: root.querySelector('.lucid-progress-fill').style.width,
    };
  });
  check(jumped.top > 0 && jumped.top < 200 && jumped.active === 'The fix', `map jump scrolls to section and highlights it (${JSON.stringify(jumped)})`);
  check(parseInt(jumped.bar) > 50, `progress bar tracks reading (${jumped.bar})`);
  await page.screenshot({ path: 'test-results/reader-map.png' });

  // Scroll to the middle, close, reopen: should resume there.
  await shadow(() => {
    const sc = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller');
    sc.scrollTop = (sc.scrollHeight - sc.clientHeight) * 0.5;
  });
  await page.waitForTimeout(1200);
  const before = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller').scrollTop);
  await send({ type: 'lucid:close' });
  await page.waitForTimeout(200);
  await send({ type: 'lucid:open' });
  await page.waitForTimeout(400);
  const resumeInfo = () => shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const bar = root.querySelector('.lucid-resume');
    return {
      top: root.querySelector('.lucid-scroller').scrollTop, bar: bar?.textContent.replace(/\s+/g, ' ') ?? '',
      aboveTitle: bar?.nextElementSibling?.classList.contains('lucid-title') ?? false,
      fixed: bar ? getComputedStyle(bar).position : '', toast: !!root.querySelector('.lucid-toast:not(.lucid-speaking)'),
    };
  });
  const after = await resumeInfo();
  check(after.top < 5 && after.aboveTitle && after.fixed === 'static' && !after.toast,
    `reopening stays at the top and shows a slim bar above the headline, no overlay (${JSON.stringify(after)})`);
  check(/^Pick up where you left off\?\s*“.+”\s*Jump to it$/.test(after.bar) && !/%|last time|paused/i.test(after.bar),
    `the bar asks "Pick up where you left off?" with the first words, no percentage or "last time" (${after.bar})`);
  const savedFor = (k) => sw.evaluate(async (k) => (await chrome.storage.local.get('positions')).positions?.[k], k);
  const articleUrl = page.url().replace(/#.*$/, '');
  await page.screenshot({ path: 'test-results/resume-bar.png' });
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-resume-go').click());
  await page.waitForTimeout(300);
  const jumpedBack = await resumeInfo();
  check(Math.abs(jumpedBack.top - before) < 80 && !jumpedBack.bar, `"Jump to it" goes to the saved spot and the bar goes away (${Math.round(before)} -> ${Math.round(jumpedBack.top)})`);
  // Scrolling past the bar removes it without moving the text (and keeps the spot).
  await send({ type: 'lucid:close' });
  await page.waitForTimeout(200);
  await send({ type: 'lucid:open' });
  await page.waitForTimeout(400);
  const drift = await shadow(async () => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const sc = root.querySelector('.lucid-scroller');
    const p = root.querySelectorAll('.lucid-body p')[2];
    sc.scrollTop = 400;
    await new Promise((r) => setTimeout(r, 100));
    const y1 = p.getBoundingClientRect().top;
    sc.scrollTop += 1;
    await new Promise((r) => setTimeout(r, 100));
    return { gone: !root.querySelector('.lucid-resume'), moved: Math.round(p.getBoundingClientRect().top - y1) };
  });
  check(drift.gone && Math.abs(drift.moved) <= 3, `scrolling past the bar removes it without the text jumping (${JSON.stringify(drift)})`);
  await shadow(() => { const sc = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller'); sc.scrollTop = (sc.scrollHeight - sc.clientHeight) * 0.5; });
  await page.waitForTimeout(1200);
  await send({ type: 'lucid:close' });
  await page.waitForTimeout(200);
  await send({ type: 'lucid:open' });
  await page.waitForTimeout(400);
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-resume-x').click());
  await page.waitForTimeout(300);
  const dismissed = await savedFor(articleUrl);
  await send({ type: 'lucid:close' });
  await send({ type: 'lucid:open' });
  await page.waitForTimeout(400);
  const fresh = await resumeInfo();
  check(!dismissed && fresh.top < 5 && !fresh.bar, `× forgets the spot, so it isn't offered again (${JSON.stringify({ dismissed, bar: fresh.bar })})`);
  // Near the end counts as finished: nothing is offered.
  await shadow(() => { const sc = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller'); sc.scrollTop = sc.scrollHeight; });
  await page.waitForTimeout(1200);
  await send({ type: 'lucid:close' });
  await send({ type: 'lucid:open' });
  await page.waitForTimeout(400);
  const finished = await resumeInfo();
  check(!finished.bar && finished.top < 5, `finishing the article doesn't offer a spot (${finished.bar})`);
  // Settings: "Remember my place in articles" off → nothing saved or offered.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.rememberPlace = false; await chrome.storage.local.set({ settings, positions: {} }); });
  await shadow(() => { const sc = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller'); sc.scrollTop = (sc.scrollHeight - sc.clientHeight) * 0.5; });
  await page.waitForTimeout(1200);
  const offSaved = await savedFor(articleUrl);
  check(!offSaved, `with "Remember my place" off, nothing is saved (${JSON.stringify(offSaved)})`);
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.rememberPlace = true; await chrome.storage.local.set({ settings }); });
  await shadow(() => { document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller').scrollTop = 0; });
  await page.waitForTimeout(1000);

  // --- Selection toolbar shows for every way of selecting (real mouse and keys) ---
  {
    const barState = () => page.evaluate(() => {
      const r = document.getElementById('lucid-reader-host').shadowRoot;
      const b = r.querySelector('.lucid-selbar');
      const rc = b.getBoundingClientRect();
      return { shown: !b.hidden && rc.width > 0, onScreen: rc.top >= 0 && rc.bottom <= innerHeight, sel: r.getSelection().toString().length };
    });
    const clear = () => page.evaluate(() => {
      const r = document.getElementById('lucid-reader-host').shadowRoot;
      r.getSelection().removeAllRanges();
      r.querySelector('.lucid-selbar').hidden = true;
    });
    const para = (last) => page.evaluate((last) => {
      const ps = document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-body p');
      const p = last ? ps[ps.length - 1] : ps[1];
      p.scrollIntoView({ block: 'center' });
      const r = p.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, b: r.bottom };
    }, last);
    await page.mouse.click(4, 400);
    await clear();
    let r = await para(false);
    await page.mouse.move(r.x + 2, r.y + 4);
    await page.mouse.down();
    await page.mouse.move(r.x + r.w + 60, r.b + 12, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    let b = await barState();
    check(b.shown && b.sel > 100, `toolbar shows when a drag ends past the paragraph, in the margin (${JSON.stringify(b)})`);
    await clear();
    await page.mouse.click(r.x + 30, r.y + 8, { clickCount: 3 });
    await page.waitForTimeout(150);
    b = await barState();
    check(b.shown, `toolbar shows for a triple-clicked paragraph (${JSON.stringify(b)})`);
    await clear();
    r = await para(true);
    await page.mouse.click(r.x + 10, r.y + 6, { clickCount: 3 });
    await page.waitForTimeout(150);
    b = await barState();
    check(b.shown, `toolbar shows for the last paragraph triple-clicked (${JSON.stringify(b)})`);
    await clear();
    // A selection that runs from the last paragraph out past the article body.
    await page.evaluate(() => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      const ps = root.querySelectorAll('.lucid-body p');
      const last = ps[ps.length - 1];
      const scroller = root.querySelector('.lucid-scroller');
      root.getSelection().setBaseAndExtent(last.firstChild, 0, scroller, scroller.childNodes.length);
      scroller.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true }));
    });
    await page.waitForTimeout(150);
    b = await barState();
    check(b.shown, `toolbar shows when the selection runs past the end of the article (${JSON.stringify(b)})`);
    await clear();
    // Keyboard selection.
    r = await para(false);
    await page.mouse.click(r.x + 30, r.y + 8, { clickCount: 2 });
    await page.waitForTimeout(100);
    const word = (await barState()).sel;
    await page.keyboard.down('Shift');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.up('Shift');
    await page.waitForTimeout(400);
    b = await barState();
    check(b.shown && b.sel > word, `toolbar follows a selection extended with Shift+arrow keys (${JSON.stringify(b)})`);
    await clear();
    // Very long selection taller than the window: bar still shows, on screen.
    await page.evaluate(() => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      const body = root.querySelector('.lucid-body');
      const extra = document.createElement('p');
      extra.className = 'lucid-test-long';
      extra.textContent = 'Long text for the selection test. '.repeat(260);
      body.append(extra);
      extra.scrollIntoView({ block: 'end' });
      const range = document.createRange();
      range.selectNodeContents(body);
      const sel = root.getSelection();
      sel.removeAllRanges(); sel.addRange(range);
      body.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, composed: true, key: 'Shift' }));
    });
    await page.waitForTimeout(150);
    b = await barState();
    check(b.shown && b.onScreen && b.sel > 6000, `toolbar shows, on screen, for a very long selection (${JSON.stringify(b)})`);
    await clear();
    await page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-test-long')?.remove());
  }

  // --- Part 5: explain selection (API mocked) ---
  const selectAndExplain = async () => {
    await shadow(() => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      root.querySelector('.lucid-toast')?.remove();
      const p = root.querySelectorAll('.lucid-body p')[1];
      p.scrollIntoView();
      const text = p.firstChild;
      const range = document.createRange();
      range.setStart(text, 13); range.setEnd(text, 40);
      const sel = root.getSelection();
      sel.removeAllRanges(); sel.addRange(range);
      p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await page.waitForTimeout(100);
    const btnVisible = await shadow(() => {
      const bar = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar');
      const main = [...bar.querySelectorAll(':scope > button')].map((b) => b.textContent).join('|');
      const icons = bar.querySelectorAll(':scope > button svg').length;
      return !bar.hidden && main === 'Explain|Simplify|Ask|Read aloud|Highlight|Translate' && icons === 6;
    });
    await page.keyboard.press('e');
    await page.waitForTimeout(800);
    return { btnVisible, card: await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card')?.textContent ?? null) };
  };

  const cardState0 = () => shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card')?.textContent ?? '');
  const noKey = await selectAndExplain();
  check(noKey.btnVisible, 'selecting text shows six actions with icons and labels: Explain, Simplify, Ask, Listen, Highlight, Translate');
  const aiBlock = () => shadow(() => {
    const c = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card');
    const st = c?.querySelector('.lucid-ai-status');
    return st && { state: st.dataset.state, tone: st.dataset.tone, toneIcon: !!st.querySelector('.lucid-ico svg'), title: st.querySelector('.lucid-ai-title')?.textContent, sub: st.querySelector('.lucid-ai-sub')?.textContent ?? null,
      link: st.querySelector('.lucid-ai-link')?.textContent, buttons: st.querySelectorAll('button').length, icon: !!st.querySelector('.lucid-ico svg'), composer: c.querySelector(':scope > .lucid-ask-form').hidden, card: c.textContent };
  });
  const firstBlock = await aiBlock();
  check(firstBlock && ['missing', 'unavailable', 'error'].includes(firstBlock.state) && firstBlock.icon && firstBlock.buttons === 1 && /Settings$/.test(firstBlock.link) && firstBlock.composer,
    `no AI ready: a short status block with a title, one line and a Settings link, nothing to download or fill in (${JSON.stringify(firstBlock)})`);
  await page.keyboard.press('Escape');
  const stillOpen = await page.$('#lucid-reader-host');
  check(!!stillOpen, 'Esc closes the explain card before the reader');

  let apiRequest = null;
  let keyChecks = 0;
  let apiCalls = 0;
  await ctx.route('https://api.anthropic.com/**', async (route) => {
    // Checking a key: the models endpoint.
    if (route.request().method() === 'GET' && /\/v1\/models\//.test(route.request().url())) {
      // (Headers from the service worker aren't visible here, so the first check fails and later ones pass.)
      if (keyChecks++ === 0) return route.fulfill({ status: 401, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }) });
      return route.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'claude-opus-5-5', type: 'model', display_name: 'Claude Opus 5.5', created_at: '2026-01-01T00:00:00Z' }) });
    }
    apiRequest = { url: route.request().url(), headers: await route.request().allHeaders(), body: route.request().postDataJSON() };
    apiCalls++;
    const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
    const kp = /numbered paragraphs/.test(apiRequest.body.system ?? '');
    const parts = kp
      ? ['In brief: Calm reading helps you focus.\n- The web is full of ', 'distractions [1]\n- Ads pull attention away [4]\n- Sidebars add noise [8]\n- A reader view fixes it [15]\n']
      : ['It means the web ', 'is noisy.'];
    const body = [
      ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 0 } } }),
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
      ...parts.map((text) => ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } })),
      ev('content_block_stop', { index: 0 }),
      ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 6 } }),
      ev('message_stop', {}),
    ].join('');
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body });
  });
  // Each state of the browser's built-in AI gets its own short status block.
  const fakeAi = (state) => sw.evaluate((state) => {
    if (state === 'missing') { delete globalThis.LanguageModel; return; }
    let st = state;
    globalThis.LanguageModel = {
      availability: async () => { if (st === 'error') throw new Error('boom'); return st; },
      create: async (o = {}) => {
        const t = new EventTarget(); o.monitor?.(t);
        await new Promise((r) => setTimeout(r, 300));
        const ev = new Event('downloadprogress'); ev.loaded = 0.45; t.dispatchEvent(ev);
        await new Promise((r) => setTimeout(r, st === 'downloading' ? 2500 : 0));
        st = 'available';
        return { destroy() {}, async *promptStreaming() { yield 'From the built-in '; yield 'model.'; } };
      },
    };
  }, state);
  const expectBlock = {
    downloadable: { title: /Chrome built-in AI needs a one-time download/, sub: /free and runs on your device/, link: 'Download it in Settings' },
    unavailable: { title: /Chrome built-in AI can't run on this device/, sub: /your own API key/, link: 'Change provider in Settings' },
    missing: { title: /This browser has no built-in AI/, sub: /your own API key/, link: 'Choose a provider in Settings' },
    error: { title: /Couldn't check Chrome's built-in AI/, sub: /your own API key/, link: 'Change provider in Settings' },
  };
  for (const [state, want] of Object.entries(expectBlock)) {
    await fakeAi(state);
    await selectAndExplain();
    const b = await aiBlock();
    check(b?.state === state && b.tone === { downloadable: 'warn', unavailable: 'err', missing: 'err', error: 'err' }[state] && b.toneIcon && want.title.test(b.title) && want.sub.test(b.sub ?? '') && b.link === want.link && b.buttons === 1 && b.composer,
      `built-in AI ${state}: "${b?.title}" / "${b?.sub}" / ${b?.link}`);
    await page.screenshot({ path: `test-results/ai-state-${state}.png` });
    await page.keyboard.press('Escape');
  }
  // Built-in AI chosen in Settings but not downloaded yet: the same block, not an error.
  await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'chrome', apiKey: '', model: 'gemini-nano' } }));
  await fakeAi('downloadable');
  await selectAndExplain();
  const chosenDl = await aiBlock();
  check(chosenDl?.state === 'downloadable' && chosenDl.link === 'Download it in Settings', `built-in AI chosen but not downloaded: the card points to Settings for the download (${JSON.stringify(chosenDl?.state)})`);
  await page.keyboard.press('Escape');
  await sw.evaluate(() => chrome.storage.local.remove('explain'));
  // Downloading: progress shows, and the answer follows when it's done.
  await fakeAi('downloading');
  await selectAndExplain();
  await page.waitForTimeout(250);
  const dl = await aiBlock();
  check(dl?.state === 'downloading' && dl.tone === 'info' && /Chrome built-in AI is getting ready/.test(dl.title) && /One-time download in progress · 45%\. Your answer will appear here\./.test(dl.sub ?? '') && dl.link === 'Change provider in Settings',
    `built-in AI downloading: shows progress (${JSON.stringify({ title: dl?.title, sub: dl?.sub })})`);
  await page.screenshot({ path: 'test-results/ai-state-downloading.png' });
  await page.waitForTimeout(3000);
  const confirmLine = () => shadow(() => {
    const c = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card');
    const el = c?.querySelector('.lucid-ai-confirm');
    return { confirm: el?.textContent ?? null, tone: el?.dataset.tone, block: !!c?.querySelector('.lucid-ai-status'), card: c?.textContent ?? '' };
  });
  const dlDone = await confirmLine();
  check(dlDone.confirm === 'Using Chrome built-in AI · on your device · Change' && dlDone.tone === 'ok' && !dlDone.block && /From the built-in model\./.test(dlDone.card),
    `when the download finishes, the answer follows, with a small one-time line saying which AI answered (${JSON.stringify(dlDone.confirm)})`);
  await page.screenshot({ path: 'test-results/ai-confirm.png' });
  await page.waitForTimeout(5600);
  const faded = await confirmLine();
  check(faded.confirm === null && /From the built-in model\./.test(faded.card), 'the confirmation goes away by itself after a few seconds');
  await page.keyboard.press('Escape');
  // Available, and already confirmed once: no setup and no provider line, just the answer.
  await sw.evaluate(async () => { await chrome.storage.local.remove('explain'); });
  await selectAndExplain();
  await page.waitForTimeout(400);
  const used = await confirmLine();
  check(used.confirm === null && !used.block && /From the built-in model\./.test(used.card),
    `built-in AI available: used straight away, and after the first time the card shows only the answer (${used.card.slice(-60)})`);
  await page.screenshot({ path: 'test-results/ai-state-available.png' });
  await page.keyboard.press('Escape');
  await sw.evaluate(async () => { delete globalThis.LanguageModel; await chrome.storage.local.remove('explain'); });

  // Your own key, chosen in Settings: the card answers with it and says so.
  await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-opus-5-5' } }));
  await selectAndExplain();
  await page.waitForTimeout(700);
  const withKey = { card: await cardState0() };
  const changed = await confirmLine();
  check(changed.confirm === 'Using Claude · Change', `after changing to another AI, a brief line names it once (${JSON.stringify(changed.confirm)})`);
  check(/It means the web is noisy\./.test(withKey.card ?? ''), `streams the explanation into the card (${withKey.card})`);
  check((apiRequest?.headers['x-api-key'] === 'sk-ant-test' || apiRequest?.headers.authorization === 'Bearer sk-ant-test') && apiRequest.body.model === 'claude-opus-5-5', 'calls Anthropic with the saved key and model');
  check(/web is full of distractions/.test(apiRequest?.body.messages[0].content ?? '') && /<selection>/.test(apiRequest.body.messages[0].content), 'sends the selection with its paragraph as context');
  await page.screenshot({ path: 'test-results/reader-explain.png' });
  await page.keyboard.press('Escape');
  await selectAndExplain();
  await page.waitForTimeout(700);
  const sameAi = await confirmLine();
  check(sameAi.confirm === null && /It means the web is noisy\./.test(sameAi.card), 'the same AI again: no provider line, only the answer');
  await page.keyboard.press('Escape');

  // Other providers: OpenAI-compatible services (custom base URL, Gemini) stream the same way.
  {
    const compat = [];
    const sse = (route) => {
      compat.push({ url: route.request().url(), auth: route.request().headers().authorization, body: route.request().postDataJSON() });
      const chunk = (t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`;
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: chunk('From another ') + chunk('provider.') + 'data: [DONE]\n\n' });
    };
    await ctx.route('https://llm.example.test/**', sse);
    await ctx.route('https://generativelanguage.googleapis.com/**', sse);
    await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'custom', baseUrl: 'https://llm.example.test/v1/', apiKey: 'k-custom', model: 'my-model' } }));
    const custom = await selectAndExplain();
    check(/From another provider\./.test(custom.card ?? '') && compat[0]?.url === 'https://llm.example.test/v1/chat/completions' && compat[0].auth === 'Bearer k-custom'
      && compat[0].body.model === 'my-model' && compat[0].body.stream === true && compat[0].body.messages[0].role === 'system' && /<selection>/.test(compat[0].body.messages[1].content),
      `a custom OpenAI-compatible service streams the answer (${custom.card}, ${compat[0]?.url})`);
    await page.keyboard.press('Escape');
    await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'gemini', apiKey: 'AIza-test', model: 'gemini-2.5-flash' } }));
    const gem = await selectAndExplain();
    check(/From another provider\./.test(gem.card ?? '') && compat[1]?.url === 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions' && compat[1].auth === 'Bearer AIza-test',
      `Gemini answers with the user's key (${compat[1]?.url})`);
    await page.keyboard.press('Escape');
    // Speed: least thinking each model allows, and a ceiling on answer length. Unknown services get neither reasoning setting.
    check(compat[0].body.reasoning_effort === undefined && compat[0].body.max_tokens > 0 && compat[1].body.reasoning_effort === 'none' && compat[1].body.max_tokens > 0,
      `fast settings: Gemini 2.5 Flash answers without thinking; a custom service gets only a length ceiling (${JSON.stringify([compat[0].body.reasoning_effort, compat[0].body.max_tokens, compat[1].body.reasoning_effort, compat[1].body.max_tokens])})`);
    await ctx.route('https://api.openai.com/v1/chat/completions', sse);
    await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'openai', apiKey: 'sk-oa-test', model: 'gpt-5.4-mini' } }));
    const oa = await selectAndExplain();
    const oaBody = compat.at(-1)?.body ?? {};
    check(/From another provider\./.test(oa.card ?? '') && oaBody.reasoning_effort === 'none' && oaBody.max_completion_tokens > 0 && oaBody.max_tokens === undefined,
      `OpenAI GPT-5.4 mini: no reasoning before the first word, max_completion_tokens set (${JSON.stringify(oaBody.reasoning_effort)})`);
    await page.keyboard.press('Escape');
    await ctx.unroute('https://api.openai.com/v1/chat/completions');
    // Chrome's built-in AI: no key; where the browser lacks it, it says so plainly.
    await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'chrome', apiKey: '', model: 'gemini-nano' } }));
    const nano = await selectAndExplain();
    check(/built-in AI|From another/.test(nano.card ?? '') || (nano.card ?? '').length > 20, `Chrome's built-in AI works without a key, or explains why it can't here (${nano.card})`);
    await page.keyboard.press('Escape');
    await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-opus-5-5' } }));
  }

  // Each action uses its own prompt.
  const selectP = (i, from, to) => shadow(([i, from, to]) => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    root.querySelector('.lucid-toast')?.remove();
    const p = root.querySelectorAll('.lucid-body p')[i];
    p.scrollIntoView({ block: 'center' });
    const range = document.createRange();
    range.setStart(p.firstChild, from); range.setEnd(p.firstChild, to);
    const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  }, [i, from, to]);
  const cardState = () => shadow(() => {
    const c = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card');
    return c && { action: c.dataset.action, title: c.querySelector('strong').textContent, text: c.querySelector('.lucid-explain-text')?.textContent ?? '' };
  });
  const runAction = async (key) => {
    await selectP(2, 0, 60);
    await page.waitForTimeout(100);
    await page.keyboard.press(key);
    await page.waitForTimeout(800);
    const card = await cardState();
    await page.keyboard.press('Escape');
    return card;
  };
  check(/Explain only what the reader needs/.test(apiRequest.body.system) && !/## /.test(apiRequest.body.system) && /No headings/.test(apiRequest.body.system) && /answer in one or two sentences, under 45 words|keep your answer under \d+ words/.test(apiRequest.body.messages[0].content),
    'Explain asks for only what the reader needs, with no fixed sections, and a length in proportion to the selection');
  const simp = await runAction('s');
  check(simp?.action === 'simplify' && /Restructure, don't just swap words/.test(apiRequest.body.system) && /about as long as the original/.test(apiRequest.body.system) && simp.text.length > 0, `s simplifies the selection (${simp?.title})`);
  await sw.evaluate(() => chrome.storage.local.set({ translateTo: 'French' }));
  const tr = await runAction('t');
  check(tr?.action === 'translate' && /into French/.test(apiRequest.body.messages[0].content), `t translates into the language from Options (${tr?.title})`);

  // Ask: a question box in the card.
  await selectP(2, 0, 60);
  await page.waitForTimeout(100);
  await page.keyboard.press('a');
  await page.waitForTimeout(100);
  await page.keyboard.type('Why does this matter?');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  const askCard = await shadow(() => {
    const c = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card');
    return c && { action: c.dataset.action, q: c.querySelector('.lucid-ask-q')?.textContent, text: c.querySelector('.lucid-explain-text').textContent };
  });
  check(askCard?.action === 'ask' && askCard.q === 'Why does this matter?' && /Question: Why does this matter\?/.test(apiRequest.body.messages[0].content) && askCard.text.length > 0, `a asks a typed question (${JSON.stringify(askCard)})`);
  const readerAfterTyping = !!(await page.$('#lucid-reader-host'));
  check(readerAfterTyping, 'typing a question does not trigger reader shortcuts');
  await page.keyboard.press('Escape');

  // Summary of the whole article, under the headline.
  {
    const calls0 = apiCalls;
    await shadow(() => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      root.querySelector('.lucid-scroller').scrollTop = 0;
      root.querySelector('.lucid-act[data-act="keypoints"]').click();
    });
    await page.waitForTimeout(900);
    const kp = await shadow(() => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      const el = root.querySelector('.lucid-keypoints');
      return { open: !el.hidden, brief: el.querySelector('.lucid-kp-brief')?.textContent, points: [...el.querySelectorAll('li')].map((li) => li.textContent), links: el.querySelectorAll('.lucid-kp-point').length };
    });
    check(kp.open && /^In brief: Calm reading helps you focus\./.test(kp.brief ?? '') && kp.points.length === 4 && kp.points[0] === 'The web is full of distractions',
      `Summary shows "In brief" and bullets (${JSON.stringify(kp)})`);
    check(/numbered paragraphs/.test(apiRequest.body.system) && /\[1\] The problem\n\[2\] Paragraph 1\./.test(apiRequest.body.messages[0].content) && /<article>/.test(apiRequest.body.messages[0].content),
      'Summary sends the whole article as numbered paragraphs');
    await page.screenshot({ path: 'test-results/reader-keypoints.png' });
    await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-kp-point')[2].click());
    await page.waitForTimeout(900);
    const jumped = await shadow(() => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      const blocks = [...root.querySelectorAll('.lucid-body p, .lucid-body h2, .lucid-body li, .lucid-body pre')];
      const p8 = [...root.querySelectorAll('.lucid-body p')].find((p) => p.textContent.startsWith('Paragraph 7.'));
      return { top: Math.round(p8.getBoundingClientRect().top), n: blocks.length };
    });
    check(jumped.top > 0 && jumped.top < 250, `a key point jumps to its paragraph (${JSON.stringify(jumped)})`);
    await shadow(() => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      root.querySelector('.lucid-act[data-act="keypoints"]').click();
      root.querySelector('.lucid-act[data-act="keypoints"]').click();
    });
    await page.waitForTimeout(400);
    const again = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-keypoints li').length);
    check(again === 4 && apiCalls === calls0 + 1, `the summary is saved for the article; reopening doesn't call the AI again (${apiCalls - calls0} call)`);
    await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-act[data-act="keypoints"]').click());
  }

  // The toolbar adapts: one word gets Define instead of Explain; a long passage adds Summarize.
  const barLabels = () => shadow(() => [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-selbar > button')].map((b) => b.textContent).join('|'));
  await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const p = root.querySelectorAll('.lucid-body p')[2];
    const t = p.firstChild; const i = t.data.indexOf('Reading');
    const range = document.createRange(); range.setStart(t, i); range.setEnd(t, i + 7);
    const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.waitForTimeout(100);
  const oneWord = await barLabels();
  check(oneWord === 'Define|Simplify|Ask|Read aloud|Highlight|Translate', `one word: Define takes Explain's place, the rest stay put (${oneWord})`);
  await page.keyboard.press('d');
  await page.waitForTimeout(800);
  const defCard = await cardState();
  check(defCard?.action === 'define' && defCard.title === 'Define' && /what it means as used here/.test(apiRequest.body.system) && /Section: The problem/.test(apiRequest.body.messages[0].content),
    `Define gives the meaning in context, with the section it sits in (${defCard?.title})`);
  await page.keyboard.press('Escape');
  await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const ps = root.querySelectorAll('.lucid-body p');
    const range = document.createRange(); range.setStart(ps[2].firstChild, 0); range.setEnd(ps[4].firstChild, 20);
    const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    ps[4].dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.waitForTimeout(100);
  const longBar = await barLabels();
  check(longBar === 'Explain|Summarize|Ask|Read aloud|Highlight|Translate', `a long passage: Summarize takes Simplify's place, still six buttons (${longBar})`);
  await page.screenshot({ path: 'test-results/selbar-long.png' });
  await page.keyboard.press('u');
  await page.waitForTimeout(800);
  const sum = await cardState();
  check(sum?.action === 'summarize' && /main idea of the selected passage in one sentence/.test(apiRequest.body.system) && sum.text.length > 0, `Summarize gives the main idea of a long passage (${sum?.title})`);
  await page.keyboard.press('Escape');
  // Tiny selections don't bring up the toolbar.
  await selectP(2, 0, 1);
  await page.waitForTimeout(100);
  const tiny = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar').hidden);
  check(tiny, 'a one-letter selection shows no toolbar');

  // One conversation: Explain answers, then follow-ups (typed or a suggestion) keep the same selection.
  await selectP(2, 0, 60);
  await page.waitForTimeout(100);
  await page.keyboard.press('e');
  await page.waitForTimeout(800);
  const chat1 = await shadow(() => {
    const c = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card');
    return { chips: [...c.querySelectorAll('.lucid-chip')].map((b) => b.textContent), input: c.querySelector('.lucid-ask-input')?.placeholder, active: CSS.highlights?.has('lucid-active') };
  });
  check(chat1.chips.includes('Go deeper') && chat1.input === 'Ask a follow-up question…' && chat1.active,
    `Explain's card offers suggestions and a follow-up box, and keeps the selection marked (${JSON.stringify(chat1)})`);
  await shadow(() => {
    const c = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card');
    const i = c.querySelector('.lucid-ask-input'); i.focus();
  });
  await page.keyboard.type('Is this always true?');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  const chat2 = await shadow(() => {
    const c = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card');
    return { qs: [...c.querySelectorAll('.lucid-ask-q')].map((x) => x.textContent), answers: c.querySelectorAll('.lucid-explain-text').length, chips: !c.querySelector('.lucid-chips').hidden };
  });
  const msgs = apiRequest.body.messages;
  check(chat2.qs[0] === 'Is this always true?' && chat2.answers === 2 && !chat2.chips && msgs.length === 3 && msgs[1].role === 'assistant' && /It means the web is noisy/.test(msgs[1].content)
    && msgs[2].content === 'Is this always true?' && /<selection>/.test(msgs[0].content),
    `a follow-up goes into the same conversation, with the selection and the first answer (${JSON.stringify(chat2)}, ${msgs.length} messages)`);
  // Copy and Listen under every finished answer.
  const tools = () => shadow(() => [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-explain-card .lucid-answer-tools')]
    .map((t) => [...t.querySelectorAll('button')].map((b) => `${b.dataset.act}:${b.getAttribute('aria-label')}:${b.getAttribute('aria-pressed') ?? ''}`).join(',')));
  const t0 = await tools();
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card .lucid-answer-tools [data-act="copy"]').click());
  await page.waitForTimeout(150);
  const t1 = await tools();
  // (Click, read the button, click again: headless voices finish at once.)
  const [t2, t3] = await shadow(() => {
    const b = document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-explain-card .lucid-answer-tools [data-act="listen"]')[1];
    const read = () => [`listen:${b.getAttribute('aria-label')}:${b.getAttribute('aria-pressed')}`];
    b.click(); const on = read();
    b.click(); return [['', on[0]], ['', read()[0]]];
  });
  // Regenerate (newest answer only): asks again with the same conversation and replaces that answer.
  const beforeRegen = apiRequest.body.messages.length;
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card .lucid-answer-tools [data-act="regenerate"]').click());
  await page.waitForTimeout(800);
  const rg = await shadow(() => { const c = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card');
    return { answers: c.querySelectorAll('.lucid-explain-text').length, tools: c.querySelectorAll('.lucid-answer-tools').length, regen: c.querySelectorAll('[data-act="regenerate"]').length, send: c.querySelector('.lucid-send').dataset.state }; });
  check(rg.answers === 2 && rg.tools === 2 && rg.regen === 1 && rg.send === 'send' && apiRequest.body.messages.length === beforeRegen,
    `Regenerate asks again with the same conversation and replaces the newest answer; the button is Send again after (${JSON.stringify(rg)})`);
  await page.screenshot({ path: 'test-results/reader-explain-chat.png' });
  check(t0.length === 2 && t0[0] === 'copy:Copy:,listen:Read aloud:' && t0[1] === 'copy:Copy:,listen:Read aloud:,regenerate:Regenerate:' && /^copy:(Copied|Couldn't copy)/.test(t1[0]) && /Copied/.test(t1[0])
    && /listen:Stop reading aloud:true/.test(t2[1]) && /listen:Read aloud:false/.test(t3[1]),
    `every answer, follow-ups too, has Copy and Listen (the newest also Regenerate); Copy confirms, Listen turns into Stop and back (${JSON.stringify({ t0, t1, t2, t3 })})`);
  await page.keyboard.press('Escape');
  // A repeat of the same question is answered from memory; Regenerate asks again.
  {
    const before = apiCalls;
    await selectP(4, 0, 50); await page.waitForTimeout(100); await page.keyboard.press('e'); await page.waitForTimeout(700);
    await page.keyboard.press('Escape');
    await selectP(4, 0, 50); await page.waitForTimeout(100); await page.keyboard.press('e'); await page.waitForTimeout(700);
    const afterRepeat = apiCalls;
    const repeatText = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card .lucid-explain-text')?.textContent ?? '');
    await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card [data-tool="regenerate"], .lucid-explain-card [aria-label="Regenerate"]')?.click());
    await page.waitForTimeout(700);
    check(afterRepeat - before === 1 && /It means the web is noisy/.test(repeatText) && apiCalls - afterRepeat === 1,
      `a repeated question is answered from memory, and Regenerate asks the AI again (${before}->${afterRepeat}->${apiCalls})`);
    // Lucid warms whichever AI service is chosen at that moment, at most every 20-45 s, so the one
    // warm-up in this run can land while an earlier test has another provider set. Count them all.
    const aiOrigins = ['https://api.anthropic.com', 'https://llm.example.test', 'https://generativelanguage.googleapis.com', 'https://api.openai.com'];
    const w = warmups.filter((x) => aiOrigins.some((o) => x.url.startsWith(o)));
    check(w.length > 0 && w.every((x) => !x.body && !x.headers['x-api-key'] && !x.headers.authorization), `the selection toolbar opens the connection early, with no key and no text (${w.length} warm-ups: ${w.map((x) => new URL(x.url).host).join(', ')})`);
    await page.keyboard.press('Escape');
  }
  const clearAnswers = () => sw.evaluate(() => chrome.storage.session.remove('answerCache'));
  // Errors say what went wrong and offer Retry.
  // (The client retries once by itself, so fail twice.)
  await clearAnswers();
  let failures = 2;
  await ctx.route('https://api.anthropic.com/**', async (route) => {
    if (failures <= 0) return route.fallback();
    failures--;
    await route.fulfill({ status: 529, headers: { 'content-type': 'application/json', 'retry-after-ms': '10' }, body: JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }) });
  });
  await selectP(2, 0, 60);
  await page.waitForTimeout(100);
  await page.keyboard.press('e');
  await page.waitForTimeout(2500);
  const failed = await shadow(() => {
    const c = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card');
    const m = c.querySelector('.lucid-msg');
    return { err: c.querySelector('.lucid-error')?.textContent ?? '', retry: !!c.querySelector('.lucid-retry'), tone: m?.dataset.tone, icon: !!m?.querySelector('.lucid-ico svg'), tools: c.querySelectorAll('.lucid-answer-tools').length };
  });
  await page.screenshot({ path: 'test-results/msg-error-retry.png' });
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-retry')?.click());
  await page.waitForTimeout(800);
  const retried = await cardState();
  const retriedTools = (await tools()).length;
  check(failed.err.length > 0 && failed.retry && failed.tone === 'err' && failed.icon && /It means the web is noisy/.test(retried?.text ?? ''), `an error offers Retry, which tries again (${JSON.stringify(failed)})`);
  check(failed.tools === 0 && retriedTools === 1, `an error has no Copy or Listen; the answer after Retry does (${failed.tools}, ${retriedTools})`);
  await page.keyboard.press('Escape');
  // Translate: the original and the translation together; the language changes in the card and is remembered.
  await clearAnswers();
  await selectP(2, 0, 60);
  await page.waitForTimeout(100);
  await page.keyboard.press('t');
  await page.waitForTimeout(800);
  const trCard = await shadow(() => {
    const c = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card');
    return { original: c.querySelector('.lucid-original')?.textContent ?? '', lang: c.querySelector('.lucid-lang')?.value, text: c.querySelector('.lucid-explain-text')?.textContent ?? '' };
  });
  await shadow(() => {
    const s = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-lang');
    s.value = 'German'; s.dispatchEvent(new Event('change'));
  });
  await page.waitForTimeout(800);
  const savedLang = await sw.evaluate(async () => (await chrome.storage.local.get('translateTo')).translateTo);
  check(/^Original/.test(trCard.original) && trCard.lang === 'French' && trCard.text.length > 0 && /into German/.test(apiRequest.body.messages[0].content) && savedLang === 'German',
    `Translate shows the original with the translation; changing the language re-translates and is remembered (${JSON.stringify({ ...trCard, savedLang })})`);
  const trTools = await tools();
  check(trTools.length === 1 && trTools[0] === 'copy:Copy:,listen:Read aloud:,regenerate:Regenerate:', `a translation has Copy and Listen too, once, after changing the language (${JSON.stringify(trTools)})`);
  await page.screenshot({ path: 'test-results/reader-translate.png' });
  await page.keyboard.press('Escape');
  await sw.evaluate(() => chrome.storage.local.set({ translateTo: 'French' }));

  // Highlight: saved, restored on reopen, removable.
  await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const p = root.querySelectorAll('.lucid-body p')[3];
    const range = document.createRange();
    range.setStart(p.firstChild, 13); range.setEnd(p.firstChild, 40);
    const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.waitForTimeout(100);
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar [data-action="highlight"]').click());
  await page.waitForTimeout(300);
  const marked = () => shadow(() => [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('mark.lucid-hl')].map((m) => m.textContent).join(''));
  const hl1 = await marked();
  check(hl1.trim() === 'Reading on the web is full', `highlight wraps the selection (${hl1})`);
  await send({ type: 'lucid:close' });
  await send({ type: 'lucid:open' });
  await page.waitForTimeout(400);
  const hl2 = await marked();
  check(hl2.trim() === 'Reading on the web is full', `highlight is restored on reopen (${hl2})`);
  await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    root.querySelector('.lucid-toast')?.remove();
    const m = root.querySelector('mark.lucid-hl');
    m.scrollIntoView({ block: 'center' });
  });
  // (Scrolling past the resume prompt removes it and shifts the page once; let that settle.)
  await page.waitForTimeout(200);
  await shadow(() => {
    const m = document.getElementById('lucid-reader-host').shadowRoot.querySelector('mark.lucid-hl');
    m.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true }));
  });
  await page.waitForTimeout(100);
  const markBar = await shadow(() => [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-selbar:not([hidden]) button')].map((b) => b.textContent));
  // Add a note to the highlight.
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar [data-action="note"]').click());
  await page.waitForTimeout(100);
  await page.keyboard.type('Key claim');
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-note-save').click());
  await page.waitForTimeout(300);
  const noted = await shadow(() => {
    const m = document.getElementById('lucid-reader-host').shadowRoot.querySelector('mark.lucid-hl');
    return { title: m.title, cls: m.classList.contains('lucid-hl-note') };
  });
  const storedNote = await sw.evaluate(async () => Object.values((await chrome.storage.local.get('highlights')).highlights ?? {}).flat()[0]?.note);
  // With the outline off, the header's Highlights & notes button (shown once there's one) opens the list.
  await page.waitForTimeout(150);
  await shadow(() => { const s = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-side'); if (!s.hidden) s.querySelector('.lucid-side-close').click(); });
  await page.waitForTimeout(150);
  const notesBtn = await page.evaluate(() => { const b = document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="notes"]'); return b ? { label: b.getAttribute('aria-label'), badge: b.querySelector('.badge')?.textContent } : null; });
  const sideWasOpen = await shadow(() => !document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-side').hidden);
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="notes"]').click());
  await page.waitForTimeout(250);
  const viaHeader = await shadow(() => { const r = document.getElementById('lucid-reader-host').shadowRoot; const s = r.querySelector('.lucid-side'); return { open: !s.hidden, tab: s.querySelector('[role=tab].on')?.dataset.tab, text: s.querySelector('.lucid-side-content')?.textContent ?? '' }; });
  const outlinePref = await sw.evaluate(async () => (await chrome.storage.local.get('sideOpen')).sideOpen);
  const notesOn = await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="notes"]').classList.contains('on'));
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="notes"]').click());
  await page.waitForTimeout(200);
  const closedAgain = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-side').hidden);
  check(notesBtn && notesBtn.label === 'Highlights & notes (1)' && notesBtn.badge === '1' && !sideWasOpen && viaHeader.open && viaHeader.tab === 'highlights' && /Key claim/.test(viaHeader.text) && !outlinePref && notesOn && closedAgain,
    `with the outline off, the header's Highlights & notes button opens the highlight and its note, without turning the outline on (${JSON.stringify({ notesBtn, sideWasOpen, viaHeader: { ...viaHeader, text: viaHeader.text.slice(0, 60) }, outlinePref, notesOn, closedAgain })})`);
  await page.keyboard.press('m');
  await page.waitForTimeout(100);
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-side [data-tab="highlights"]').click());
  const sideHl = await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    return { tab: root.querySelector('.lucid-side [data-tab="highlights"]').textContent, items: [...root.querySelectorAll('.lucid-hl-list li')].map((li) => li.textContent) };
  });
  check(sideHl.tab === 'Highlights1' && /Reading on the web is full/.test(sideHl.items[0] ?? '') && /Key claim/.test(sideHl.items[0] ?? ''), `side panel lists highlights with notes (${JSON.stringify(sideHl)})`);
  // Side panel: edit the note and change the color from the list.
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-hl-list [data-act="note"]').click());
  await page.waitForTimeout(100);
  await shadow(() => {
    const a = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-hl-list textarea');
    a.value = 'Key claim, edited'; a.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-hl-list [data-act="save-note"]').click());
  await page.waitForTimeout(300);
  const sideEdit = await sw.evaluate(async () => { const h = Object.values((await chrome.storage.local.get('highlights')).highlights ?? {}).flat()[0]; return { note: h?.note }; });
  const sideButtons = await shadow(() => ({
    swatches: document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-hl-list button[data-color], .lucid-hl-list .lucid-sw').length,
    acts: [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-hl-list .lucid-hl-act')].map((b) => b.title || b.textContent),
  }));
  check(sideEdit.note === 'Key claim, edited' && sideButtons.swatches === 0 && sideButtons.acts.join() === 'Edit note,Delete highlight', `side panel edits a highlight's note; just Edit note and Delete, no color dots (${JSON.stringify({ ...sideEdit, ...sideButtons })})`);
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-side [data-tab="outline"], .lucid-side [data-tab="map"]')?.click());
  // Selecting already-highlighted text offers Remove/note/color, not a second highlight.
  await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    root.querySelector('.lucid-toast')?.remove();
    const m = root.querySelector('mark.lucid-hl');
    const range = document.createRange(); range.selectNodeContents(m);
    const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    m.parentElement.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.waitForTimeout(150);
  const reselect = await shadow(() => {
    const bar = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar');
    return { mode: bar.dataset.mode, hidden: bar.hidden, buttons: [...bar.querySelectorAll('button')].map((b) => b.dataset.action || b.dataset.color || b.textContent) };
  });
  check(!reselect.hidden && reselect.mode === 'mark' && reselect.buttons.includes('remove-highlight') && reselect.buttons.includes('note') && reselect.buttons.includes('green') && !reselect.buttons.includes('highlight'),
    `selecting highlighted text again offers Remove, note and colors (${JSON.stringify(reselect)})`);
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar .lucid-sw[data-color="green"]').click());
  await page.waitForTimeout(300);
  const recolor = await shadow(() => [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('mark.lucid-hl')].map((m) => m.dataset.color));
  const lastColor = await sw.evaluate(async () => (await chrome.storage.local.get('hlColor')).hlColor);
  check(recolor.length >= 1 && recolor.every((c) => c === 'green') && lastColor === 'green', `highlight color changes, and new ones use it (${recolor.join(',')}, ${lastColor})`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  check(markBar.includes('Add note') && noted.title === 'Key claim' && noted.cls && storedNote === 'Key claim', `a highlight can carry a note (${JSON.stringify(noted)}, ${storedNote})`);
  await shadow(() => {
    const m = document.getElementById('lucid-reader-host').shadowRoot.querySelector('mark.lucid-hl');
    m.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true }));
  });
  await page.waitForTimeout(100);
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar [data-action="remove-highlight"]').click());
  await page.waitForTimeout(300);
  const storedHl = await sw.evaluate(async () => (await chrome.storage.local.get('highlights')).highlights ?? {});
  check(markBar.includes('Remove highlight') && (await marked()) === '' && Object.keys(storedHl).length === 0, `clicking a highlight offers Remove, which deletes it (${markBar.join('|')})`);
  // Remove from the side panel too.
  await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const p = root.querySelectorAll('.lucid-body p')[3];
    const range = document.createRange();
    range.setStart(p.firstChild, 13); range.setEnd(p.firstChild, 40);
    const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.waitForTimeout(100);
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar [data-action="highlight"]').click());
  await page.waitForTimeout(300);
  const hlColorNew = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('mark.lucid-hl')?.dataset.color);
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-side [data-tab="highlights"]').click());
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-hl-list [data-act="remove"]').click());
  await page.waitForTimeout(300);
  const storedHl2 = await sw.evaluate(async () => Object.values((await chrome.storage.local.get('highlights')).highlights ?? {}).flat().length);
  check(hlColorNew === 'green' && (await marked()) === '' && storedHl2 === 0, `side panel Remove deletes a highlight (new one was ${hlColorNew})`);

  // Read aloud: shows a Stop control, which stops speech.
  await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const p = root.querySelectorAll('.lucid-body p')[3];
    const range = document.createRange();
    range.setStart(p.firstChild, 0); range.setEnd(p.firstChild, 60);
    const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.waitForTimeout(100);
  await page.keyboard.press('r');
  const speak1 = await shadow(() => !!document.getElementById('lucid-reader-host')?.shadowRoot.querySelector('.lucid-speaking'));
  const reading = await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const p = root.querySelectorAll('.lucid-body p')[3];
    const t = root.querySelector('.lucid-speaking');
    return { queue: Number(t?.dataset.queue), marked: p.hasAttribute('data-lucid-reading') };
  });
  check(reading.marked && reading.queue > 1, `read aloud starts at the selection's paragraph and continues through the article (${JSON.stringify(reading)})`);
  await page.keyboard.press('Escape');
  const speak2 = await shadow(() => !!document.getElementById('lucid-reader-host')?.shadowRoot.querySelector('.lucid-speaking'));
  const readerStill = !!(await page.$('#lucid-reader-host'));
  check(speak1 && !speak2 && readerStill, `r reads aloud with a Stop control; Esc stops it first (${speak1}, ${speak2})`);

  // --- Premium voices (APIs mocked) ---
  const wav = (() => {
    const rate = 8000, n = 1600; // 0.2 s of silence
    const b = Buffer.alloc(44 + n * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
    b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
    b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
    return b;
  })();
  const ttsCalls = [];
  let openaiStatus = 200;
  await ctx.route('https://api.openai.com/**', async (route) => {
    ttsCalls.push({ provider: 'openai', auth: route.request().headers().authorization, body: route.request().postDataJSON() });
    if (openaiStatus !== 200) return route.fulfill({ status: openaiStatus, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Incorrect API key' } }) });
    await route.fulfill({ status: 200, contentType: 'audio/wav', body: wav });
  });
  await ctx.route('https://api.elevenlabs.io/**', async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/v1/voices') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ voices: [{ voice_id: 'el123', name: 'Rachel', category: 'premade' }] }) });
    }
    ttsCalls.push({ provider: 'elevenlabs', key: route.request().headers()['xi-api-key'], path: u.pathname, body: route.request().postDataJSON() });
    await route.fulfill({ status: 200, contentType: 'audio/wav', body: wav });
  });

  const vopts = await ctx.newPage();
  const vErrors = [];
  vopts.on('pageerror', (e) => vErrors.push(e.message));
  await vopts.goto(`chrome-extension://${new URL(sw.url()).host}/options.html?pane=voice`);
  await vopts.waitForTimeout(1800); // voices load
  const firstVoice = await vopts.$eval('#voice', (s) => s.options[0].textContent);
  check(/^Automatic/.test(firstVoice) && vErrors.length === 0, `voice picker starts with Automatic (${firstVoice})`);
  const voiceRowHidden = () => vopts.$eval('#voice-row', (r) => r.hidden);
  const keyShown = () => vopts.$$eval('.tts-key', (bs) => bs.filter((b) => !b.hidden).map((b) => b.dataset.provider).join(','));
  check(await vopts.$eval('#voice-provider', (s) => s.value) === 'browser' && await keyShown() === '' && !(await voiceRowHidden()), 'Voice provider starts on Browser voices with no key field');
  await vopts.selectOption('#voice-provider', 'openai');
  await vopts.waitForTimeout(400); // rows fold away
  const oaNoKey = { key: await keyShown(), rowHidden: await voiceRowHidden(), getKey: await vopts.textContent('#get-openai') };
  check(oaNoKey.key === 'openai' && oaNoKey.rowHidden && /platform\.openai\.com\/api-keys/.test(oaNoKey.getKey), `OpenAI without a key: its key field and "Get your key at" show, no voice list yet (${JSON.stringify(oaNoKey)})`);
  await vopts.fill('#key-openai', 'sk-openai-test');
  await vopts.click('.tts-key[data-provider="openai"] .tts-save');
  await vopts.waitForTimeout(400);
  const oaList = await vopts.$$eval('#voice option', (os) => os.map((o) => o.value));
  check(oaList.includes('openai:nova') && oaList.every((v) => v.startsWith('openai:')), `after saving the key the Voice list shows only OpenAI voices (${oaList.length})`);
  await vopts.selectOption('#voice-provider', 'elevenlabs');
  await vopts.waitForTimeout(200);
  await vopts.fill('#key-elevenlabs', 'sk_eleven_test');
  await vopts.click('.tts-key[data-provider="elevenlabs"] .tts-save');
  await vopts.waitForTimeout(500);
  const elList = await vopts.$$eval('#voice option', (os) => os.map((o) => o.value));
  check(elList.includes('elevenlabs:el123|Rachel') && elList.every((v) => v.startsWith('elevenlabs:')), `ElevenLabs shows its own voices (${elList.length})`);
  await vopts.selectOption('#voice-provider', 'browser');
  await vopts.waitForTimeout(300);
  const back = { first: await vopts.$eval('#voice', (s) => s.options[0].textContent), saved: (await sw.evaluate(async () => (await chrome.storage.local.get('voice')).voice))?.voice, key: await keyShown() };
  check(/^Automatic/.test(back.first) && back.saved === '' && back.key === '', `back to Browser voices: Automatic, no key field (${JSON.stringify(back)})`);
  await vopts.selectOption('#voice-provider', 'openai');
  await vopts.waitForTimeout(300);
  await vopts.selectOption('#voice', 'openai:nova');
  await vopts.selectOption('#rate', '1.25');
  await vopts.waitForTimeout(200);
  const savedVoice = await sw.evaluate(async () => (await chrome.storage.local.get('voice')).voice);
  check(savedVoice?.voice === 'openai:nova' && savedVoice.rate === 1.25, `picker saves the voice and speed (${JSON.stringify(savedVoice)})`);
  ttsCalls.length = 0;
  await vopts.click('#preview');
  await vopts.waitForFunction(() => !/Loading/.test(document.getElementById('voice-status').textContent), null, { timeout: 4000 }).catch(() => {});
  const previewStatus = await vopts.textContent('#voice-status');
  check(ttsCalls[0]?.body.voice === 'nova' && /Playing Nova/.test(previewStatus), `Preview plays the premium voice (${previewStatus})`);
  await vopts.close();

  // Read aloud with the OpenAI voice: paragraph by paragraph, next one fetched ahead.
  ttsCalls.length = 0;
  await selectP(5, 0, 40);
  await page.waitForTimeout(100);
  await page.keyboard.press('r');
  // The word being spoken is highlighted as the audio plays.
  const spoken = await page.evaluate(async () => {
    const seen = [];
    const end = Date.now() + 1500;
    while (Date.now() < end) {
      const hl = CSS.highlights.get('lucid-word');
      const w = hl && [...hl][0]?.toString();
      if (w && seen[seen.length - 1] !== w) seen.push(w);
      await new Promise((r) => setTimeout(r, 25));
    }
    return seen;
  });
  check(spoken.length >= 3 && spoken.every((w) => /^\S+$/.test(w)), `read aloud highlights each word as it's spoken (${spoken.slice(0, 8).join(' ')})`);
  const premium = await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const t = root.querySelector('.lucid-speaking');
    const blocks = [...root.querySelectorAll('.lucid-body p')];
    return { voice: t?.dataset.voice, label: t?.textContent, speed: t?.querySelector('.lucid-speed')?.value, reading: blocks.findIndex((b) => b.hasAttribute('data-lucid-reading')) };
  });
  check(ttsCalls[0]?.auth === 'Bearer sk-openai-test' && ttsCalls[0].body.model === 'gpt-4o-mini-tts' && ttsCalls[0].body.voice === 'nova' && /^Paragraph 6/.test(ttsCalls[0].body.input),
    `premium voice reads the selection's paragraph with the user's key (${ttsCalls[0]?.body.input.slice(0, 20)})`);
  check(premium.voice === 'Nova' && premium.speed === '1.25', `toast shows the voice and speed (${JSON.stringify({ v: premium.voice, s: premium.speed })})`);
  check(ttsCalls.length >= 3 && premium.reading > 5, `it moves on paragraph by paragraph, fetching ahead (${ttsCalls.length} requests, now on paragraph ${premium.reading + 1})`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const afterStop = ttsCalls.length;
  await page.waitForTimeout(800);
  check(ttsCalls.length <= afterStop + 1 && !(await shadow(() => !!document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-speaking'))), 'Esc stops premium reading');

  // Listen to the whole article, with a player: pause/play, skip, speed.
  {
    const player = () => shadow(() => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      const t = root.querySelector('.lucid-player');
      const blocks = [...root.querySelectorAll('.lucid-body p, .lucid-body h2, .lucid-body li, .lucid-body pre')];
      return {
        shown: !!t, state: t?.dataset.state, count: t?.dataset.pos ? ` · ${t.dataset.pos}` : '',
        reading: root.querySelector('[data-lucid-reading]')?.textContent.slice(0, 12) ?? null,
        btn: document.getElementById('lucid-dock-host')?.shadowRoot.querySelector('[data-dock="listen-toggle"]')?.getAttribute('aria-label'),
        underHeadline: !!root.querySelector('.lucid-act[data-act="listen"]'),
        // In reading view the header's pill is the player (the bottom bar stays hidden).
        controls: [...(document.getElementById('lucid-dock-host')?.shadowRoot.querySelectorAll('.player button') ?? [])].map((b) => `${b.dataset.dock}${b.disabled ? '-off' : ''}`).join(','),
        speed: document.getElementById('lucid-dock-host')?.shadowRoot.querySelector('.player .rate')?.textContent,
        barHidden: !t || getComputedStyle(t).display === 'none',
      };
    });
    const pclick = (act) => page.evaluate((act) => document.getElementById('lucid-dock-host').shadowRoot.querySelector(`.player [data-dock="listen-${act}"]`).click(), act);
    const l0 = await player();
    check(l0.controls === 'listen-restart,listen-prev-off,listen-toggle,listen-next-off,rate,listen-more' && /^[\d.]+x$/.test(l0.speed) && l0.btn === 'Read aloud',
      `the header has a read-aloud pill: start over, previous, play, next, speed, ⋯ (skips off until it plays) (${JSON.stringify(l0)})`);
    await shadow(() => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      root.querySelector('.lucid-scroller').scrollTop = 0;
    });
    await pclick('toggle');
    await page.waitForTimeout(300);
    const l1 = await player();
    check(l1.shown && l1.barHidden && l1.state === 'playing' && l1.btn === 'Pause reading aloud' && !l1.underHeadline && l1.controls === 'listen-restart,listen-prev,listen-toggle,listen-next,rate,listen-more' && /^ · [12] of \d+/.test(l1.count),
      `Listen in the header reads the whole article from the top; the pill is the player (${JSON.stringify(l1)})`);
    await page.waitForTimeout(1200);
    const l2 = await player();
    check(parseInt(l2.count.slice(3)) > 1, `it moves through the article, highlighting each paragraph (${l2.count}, "${l2.reading}")`);
    await page.screenshot({ path: 'test-results/reader-listen.png' });
    // Speed: one click steps it up, and it's remembered.
    await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.player .rate').click());
    await page.waitForTimeout(150);
    const sp = await player();
    const savedRate = await sw.evaluate(async () => (await chrome.storage.local.get('voice')).voice?.rate);
    const RATES = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
    const want = RATES[(RATES.indexOf(parseFloat(l1.speed)) + 1) % RATES.length];
    check(sp.speed === `${want}x` && savedRate === want, `the speed button steps the speed and remembers it (${sp.speed}, ${savedRate})`);
    await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.player .rate').click());
    await page.waitForTimeout(100);
    await pclick('toggle');
    await page.waitForTimeout(150);
    const callsAtPause = ttsCalls.length;
    const l3 = await player();
    await page.waitForTimeout(800);
    check(l3.state === 'paused' && l3.btn === 'Resume reading aloud' && ttsCalls.length <= callsAtPause + 1, `pause stops it and the button says Resume (${l3.state}, ${l3.btn})`);
    await pclick('next');
    await page.waitForTimeout(100);
    const l4 = await player();
    check(parseInt(l4.count.slice(3)) === parseInt(l3.count.slice(3)) + 1 && l4.state === 'paused', `skip moves to the next paragraph (${l3.count} -> ${l4.count})`);
    await pclick('toggle');
    await page.waitForTimeout(400);
    const l5 = await player();
    check(l5.state === 'playing' && ttsCalls.length > callsAtPause + 1, `play resumes from there (${l5.count})`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    const l6 = await player();
    check(!l6.shown && l6.btn === 'Read aloud', 'Esc stops listening');
  }

  // A rejected key says so in the toast.
  openaiStatus = 401;
  await sw.evaluate(() => chrome.storage.local.set({ voice: { voice: 'openai:onyx', rate: 1 } }));
  await selectP(5, 0, 40);
  await page.waitForTimeout(100);
  await page.keyboard.press('r');
  await page.waitForTimeout(800);
  const badKey = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-speaking')?.textContent ?? '');
  check(/OpenAI rejected the API key/.test(badKey) && /Open voice settings/.test(badKey), `bad key: explains what to fix (${badKey})`);
  await page.keyboard.press('Escape');
  openaiStatus = 200;

  // ElevenLabs voice uses its own endpoint and key.
  ttsCalls.length = 0;
  await sw.evaluate(() => chrome.storage.local.set({ voice: { voice: 'elevenlabs:el123|Rachel', rate: 1 } }));
  await selectP(5, 0, 40);
  await page.waitForTimeout(100);
  await page.keyboard.press('r');
  await page.waitForTimeout(800);
  check(ttsCalls[0]?.provider === 'elevenlabs' && ttsCalls[0].key === 'sk_eleven_test' && ttsCalls[0].path === '/v1/text-to-speech/el123' && ttsCalls[0].body.model_id === 'eleven_multilingual_v2',
    `ElevenLabs voice calls ElevenLabs with the user's key (${ttsCalls[0]?.path})`);
  await page.keyboard.press('Escape');
  await sw.evaluate(() => chrome.storage.local.remove(['voice', 'ttsKeys']));

  // Options page loads.
  const opts = await ctx.newPage();
  const optErrors = [];
  opts.on('pageerror', (e) => optErrors.push(e.message));
  await opts.goto(`chrome-extension://${new URL(sw.url()).host}/options.html`);
  await opts.waitForTimeout(300);
  const optKey = await opts.inputValue('#key');
  const optKeyHint = await opts.getAttribute('#key', 'placeholder');
  // In a full tab the side nav jumps to a section and marks it.
  await opts.setViewportSize({ width: 1180, height: 800 });
  await opts.click('nav.side [data-pane="lang"]');
  await opts.waitForTimeout(900);
  const tabNav = await opts.evaluate(() => ({ top: Math.round(document.getElementById('pane-lang').getBoundingClientRect().top), on: document.querySelector('nav.side button.on')?.dataset.pane }));
  check(tabNav.top >= 0 && tabNav.top <= 40 && tabNav.on === 'lang', `in a full tab, the side nav jumps to a section and marks it (${JSON.stringify(tabNav)})`);
  await opts.evaluate(() => window.scrollTo(0, 0));
  check(optErrors.length === 0 && optKey === '' && optKeyHint === 'Saved key ••••test', `options page shows a saved key only as its last four characters (${optKeyHint}; ${optErrors.join('; ')})`);
  // Keys are out of storage.local (which content scripts can read); old ones were moved.
  const stored = await sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
  check(!/sk-ant-test|apiKey|ttsKeys/.test(stored), `no API key is left in storage.local (${stored.length} chars checked)`);
  // Saving with the field left empty keeps the saved key.
  await opts.click('#save');
  await opts.waitForTimeout(300);
  const keptKey = await sw.evaluate(() => new Promise((res) => { const r = indexedDB.open('lucid-secrets'); r.onsuccess = () => { const g = r.result.transaction('keys').objectStore('keys').get('ai'); g.onsuccess = () => res(g.result); }; }));
  check(keptKey === 'sk-ant-test', `Save with an empty key field keeps the saved key (${keptKey ? 'kept' : 'lost'})`);
  // Other OpenAI-compatible: http:// only for this computer.
  await opts.evaluate(() => { const s = document.getElementById('provider'); s.value = 'custom'; s.dispatchEvent(new Event('change')); });
  await opts.fill('#base-url', 'http://llm.example.test/v1');
  await opts.fill('#model-name', 'm');
  await opts.click('#save');
  await opts.waitForTimeout(200);
  const httpMsg = await opts.textContent('#status');
  const httpSaved = await sw.evaluate(async () => (await chrome.storage.local.get('explain')).explain?.provider);
  check(/https:\/\//.test(httpMsg) && httpSaved === 'anthropic', `a plain http:// address that isn't localhost is refused (${httpMsg})`);
  await opts.reload();
  await opts.waitForTimeout(300);
  const provs = await opts.$$eval('#provider option', (o) => o.map((x) => x.value));
  const fields = async (v) => { await opts.selectOption('#provider', v); return opts.evaluate(() => ({ base: !document.getElementById('base-row').hidden, key: !document.getElementById('key-row').hidden, name: !document.getElementById('model-name').hidden, model: !document.getElementById('model').hidden })); };
  const fCustom = await fields('custom'), fOpenai = await fields('openai');
  await opts.selectOption('#model', '__other');
  const otherShown = await opts.evaluate(() => !document.getElementById('model-name').hidden);
  const current = await opts.textContent('#ai-current');
  const provTexts = await opts.$$eval('#provider option', (o) => o.map((x) => x.textContent + (x.dataset.tag ? ` (${x.dataset.tag})` : '') + (x.disabled ? ' [off]' : '')));
  check(provs.join() === 'chrome,anthropic,openai,gemini,custom' && provTexts[0] === 'Chrome built-in AI (Not available) [off]',
    `every AI is in one list; without a built-in AI it says so and can't be picked (${provTexts.join(' | ')})`);
  check(/Using Claude \(Anthropic\) · model: Claude Opus 5\.5/.test(current), `settings say which AI is in use (${current})`);
  check(fCustom.base && fCustom.key && fCustom.name && !fCustom.model && fOpenai.key && fOpenai.model && !fOpenai.name && otherShown,
    `each provider shows the fields it needs (${JSON.stringify({ fCustom, fOpenai, otherShown })})`);
  await opts.close();
  // A browser with built-in AI: it's first, marked Free, and chosen when nothing else is.
  await sw.evaluate(() => chrome.storage.local.remove('explain'));
  // Settings asks Lucid's background, where answers run, so it agrees with the AI cards
  // (the settings window inside a webpage may not see the built-in AI itself).
  await sw.evaluate(() => { globalThis.LanguageModel = { availability: async () => 'available' }; });
  const opts2 = await ctx.newPage();
  await opts2.goto(`chrome-extension://${new URL(sw.url()).host}/options.html`);
  await opts2.waitForTimeout(300);
  const bOpts = await opts2.evaluate(() => ({ first: document.querySelector('#provider option')?.textContent, tag: document.querySelector('#provider option')?.dataset.tag, shownTag: document.querySelector('.lb:has(#provider) .lb-button .lb-tag')?.textContent, value: document.getElementById('provider').value, key: !document.getElementById('key-row').hidden, current: document.getElementById('ai-current').textContent }));
  check(bOpts.first === 'Chrome built-in AI' && bOpts.tag === 'Free' && bOpts.shownTag === 'Free' && bOpts.value === 'chrome' && !bOpts.key && /Using Chrome built-in AI · Free/.test(bOpts.current),
    `with built-in AI, settings list it first as Free and pick it by default (${JSON.stringify(bOpts)})`);
  await opts2.screenshot({ path: 'test-results/settings-ai.png', fullPage: false, clip: undefined });
  await opts2.close();
  // Needs the download: Settings is where it starts, with progress, and it says when it's done.
  await sw.evaluate(() => { globalThis.LanguageModel = { availability: async () => 'downloadable' }; });
  const opts3 = await ctx.newPage();
  await opts3.addInitScript(() => {
    let st = 'downloadable';
    globalThis.LanguageModel = {
      availability: async () => st,
      create: async (o = {}) => { const t = new EventTarget(); o.monitor?.(t); const e = new Event('downloadprogress'); e.loaded = 0.3; t.dispatchEvent(e); await new Promise((r) => setTimeout(r, 400)); st = 'available'; return { destroy() {} }; },
    };
  });
  await opts3.goto(`chrome-extension://${new URL(sw.url()).host}/options.html`);
  await opts3.waitForTimeout(300);
  const dl0 = await opts3.evaluate(() => ({ btn: document.getElementById('test').textContent, current: document.getElementById('ai-current').textContent }));
  await opts3.click('#test');
  await opts3.waitForTimeout(150);
  await sw.evaluate(() => { globalThis.LanguageModel.availability = async () => 'available'; });
  const dl1 = await opts3.textContent('#status');
  const dl1Tone = await opts3.evaluate(() => ({ status: document.getElementById('status').dataset.tone, current: document.getElementById('ai-current').dataset.tone }));
  await opts3.screenshot({ path: 'test-results/settings-downloading.png' });
  await opts3.waitForTimeout(600);
  const dl2 = await opts3.evaluate(() => ({ status: document.getElementById('status').textContent, btn: document.getElementById('test').textContent, current: document.getElementById('ai-current').textContent }));
  const dl2Tone = await opts3.evaluate(() => ({ status: document.getElementById('status').dataset.tone, current: document.getElementById('ai-current').dataset.tone }));
  await opts3.screenshot({ path: 'test-results/settings-ready.png' });
  const dlCfg = await sw.evaluate(async () => (await chrome.storage.local.get('explain')).explain);
  check(dl0.btn === 'Download (one time)' && /needs a one-time download\. Click Download \(one time\) below\./.test(dl0.current)
    && /Downloading… 30%/.test(dl1) && /Chrome built-in AI is ready\. Explain will use it\./.test(dl2.status) && dl2.btn === 'Check it works' && /Using Chrome built-in AI/.test(dl2.current) && dlCfg?.provider === 'chrome' && dl1Tone.status === 'info' && dl2Tone.status === 'ok' && dl2Tone.current === 'ok',
    `Settings starts the one-time download, shows progress, then says it's ready (${JSON.stringify({ dl0, dl1, dl2 })})`);
  await opts3.close();
  await sw.evaluate(() => { delete globalThis.LanguageModel; });
  await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-opus-5-5' } }));

  // Bionic reading preset turns word anchors on in one click.
  await send({ type: 'lucid:close' });
  const bio = await send({ type: 'lucid:applyPreset', presetId: 'bionic' });
  const bioState = await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const a = root.querySelector('.lucid-body p .lucid-anchor');
    return { on: root.querySelector('.lucid-scroller').classList.contains('lucid-anchors-on'), weight: a && getComputedStyle(a).fontWeight };
  });
  check(bio.presetId === 'bionic' && bioState.on && bioState.weight === '700', `Bionic reading preset turns word anchors on (${JSON.stringify(bioState)})`);
  await send({ type: 'lucid:applyPreset', presetId: 'classic' });
  const classicOff = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller').classList.contains('lucid-anchors-on'));
  check(!classicOff, 'other presets keep word anchors off');
  await send({ type: 'lucid:close' });
  await page.waitForTimeout(150);

  // Accessibility: saved paragraph spacing still applies, themes, landmarks.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.defaultTypography = { ...settings.presets.find((p) => p.id === 'classic').typography, paraSpacing: 2 }; await chrome.storage.local.set({ settings }); });
  await send({ type: 'lucid:open' });
  await page.waitForTimeout(300);
  const a11y = await shadow(async () => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    if (root.querySelector('.lucid-panel').hidden) document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="aa"]').click();
    const p = root.querySelector('.lucid-body p');
    const gap = parseFloat(getComputedStyle(p).marginBottom), size = parseFloat(getComputedStyle(p).fontSize);
    const themes = [...root.querySelectorAll('[data-theme-choice]')].map((b) => b.dataset.themeChoice);
    const bgOf = async (t) => { root.querySelector(`[data-theme-choice="${t}"]`).click(); await new Promise((r) => setTimeout(r, 50)); return getComputedStyle(root.querySelector('.lucid-scroller')).backgroundColor; };
    const contrast = await bgOf('contrast'), lowglare = await bgOf('lowdark');
    await bgOf('default');
    return { gap, size, themes, contrast, lowglare, main: !!root.querySelector('main.lucid-main .lucid-article'), lang: root.querySelector('.lucid-article').lang };
  });
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); delete settings.defaultTypography; await chrome.storage.local.set({ settings }); });
  check(Math.abs(a11y.gap - 2 * a11y.size) < 1, `saved paragraph spacing still applies (${a11y.gap} vs ${a11y.size})`);
  check(a11y.themes.join(',') === 'default,light,dark,sepia,yellow,blue,contrast,lowlight,lowdark' && a11y.contrast === 'rgb(0, 0, 0)' && a11y.lowglare === 'rgb(49, 43, 38)', `High contrast and Soft dark themes (${JSON.stringify(a11y)})`);
  check(a11y.main, 'reading view wraps the article in a main landmark');
  // Reduce motion (Settings) marks every Lucid host so nothing animates.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.motion = 'reduce'; await chrome.storage.local.set({ settings }); });
  await page.waitForTimeout(300);
  const rm = await page.evaluate(() => ['lucid-reader-host', 'lucid-dock-host'].map((id) => document.getElementById(id)?.hasAttribute('data-reduce-motion')));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.motion = 'system'; await chrome.storage.local.set({ settings }); });
  await page.waitForTimeout(300);
  const rmOff = await page.evaluate(() => document.getElementById('lucid-reader-host')?.hasAttribute('data-reduce-motion'));
  check(rm.every(Boolean) && !rmOff, `Reduce motion setting turns animations off on every Lucid surface (${JSON.stringify(rm)}, off: ${rmOff})`);
  await send({ type: 'lucid:close' });

  // --- Reading ruler ---
  await send({ type: 'lucid:close' });
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.ruler = { style: 'ruler', mode: 'follow', height: 56, position: 40 };
    settings.siteRules = {};
    await chrome.storage.local.set({ settings });
  });
  await page.waitForTimeout(300); // auto-open rule from earlier is gone
  const band = () => page.evaluate(() => {
    const b = document.getElementById('lucid-ruler-host')?.shadowRoot.querySelector('.band');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { top: Math.round(r.top), height: Math.round(r.height), dim: b.classList.contains('dim') };
  });
  const ru1 = await send({ type: 'lucid:ruler', on: true });
  await page.mouse.move(400, 300);
  await page.waitForTimeout(150);
  const b1 = await band();
  check(ru1.ruler && !ru1.open && b1 && Math.abs(b1.top - 272) <= 2 && b1.height === 56, `ruler works on the normal page and follows the cursor (${JSON.stringify(b1)})`);
  const clickThrough = await page.evaluate(() => document.elementFromPoint(400, 300)?.id !== 'lucid-ruler-host');
  check(clickThrough, 'ruler never blocks clicks or selection');
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.ruler = { style: 'focus', mode: 'fixed', height: 100, position: 50 };
    await chrome.storage.local.set({ settings });
  });
  await page.waitForTimeout(200);
  await page.mouse.move(400, 100);
  await page.waitForTimeout(150);
  const b2 = await band();
  check(b2 && Math.abs(b2.top - 310) <= 2 && b2.height === 100 && b2.dim, `fixed guide stays put at its position; Focus guide dims the rest (${JSON.stringify(b2)})`);
  await send({ type: 'lucid:open' });
  const order = await page.evaluate(() => [...document.documentElement.children].map((e) => e.id).filter(Boolean).join(','));
  check(/lucid-reader-host,lucid-ruler-host,lucid-dock-host,lucid-guide-off-host$/.test(order), `guide above reading view, the header and the guide's off button above the guide (${order})`);
  const panelRuler = await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const btn = document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="ruler"]');
    return { pressed: String(btn?.classList.contains('on')), inAppearance: !!root.querySelector('.lucid-appearance .lucid-ruler-toggle') };
  });
  check(panelRuler.pressed === 'true' && !panelRuler.inAppearance, `the header's Reading guide button shows it's on; Appearance has no guide settings (${JSON.stringify(panelRuler)})`);
  await page.screenshot({ path: 'test-results/ruler.png' });
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="ruler"]').click());
  await page.waitForTimeout(200);
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.menu input[type=checkbox]').click());
  await page.waitForTimeout(200);
  check(!(await page.$('#lucid-ruler-host')), 'reading guide turns off from its panel in the header');
  await page.keyboard.press('Escape');
  await send({ type: 'lucid:close' });

  // --- Dock ---
  await send({ type: 'lucid:close' });
  await sw.evaluate(() => chrome.storage.local.remove(['dock', 'dockExpanded']));
  const dockState = () => page.evaluate(() => {
    const root = document.getElementById('lucid-dock-host')?.shadowRoot;
    const d = root?.querySelector('.dock');
    if (!d) return null;
    const r = d.getBoundingClientRect();
    const dot = root.querySelector('.dot').getBoundingClientRect();
    return {
      expanded: d.classList.contains('expanded'), faded: d.classList.contains('faded'), up: d.classList.contains('up'),
      left: Math.round(r.left), right: Math.round(innerWidth - r.right), top: Math.round(r.top),
      dot: { x: dot.left + dot.width / 2, y: dot.top + dot.height / 2 },
      items: [...root.querySelectorAll('.items [data-dock]')].map((b) => b.dataset.dock),
      on: [...root.querySelectorAll('.items button.on')].map((b) => b.dataset.dock),
    };
  });
  await page.mouse.move(300, 300);
  await page.waitForTimeout(700); // entrance animation
  let d0 = await dockState();
  check(d0 && !d0.expanded && d0.right <= 12, `dock starts collapsed at the right (${JSON.stringify(d0 && { right: d0.right, expanded: d0.expanded })})`);
  await page.mouse.move(d0.dot.x, d0.dot.y);
  await page.waitForTimeout(150);
  const hoverOnly = await dockState();
  const dotTip = await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.tip').textContent);
  await page.mouse.click(d0.dot.x, d0.dot.y);
  await page.waitForTimeout(150);
  let d1 = await dockState();
  const dotTip2 = await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.tip').textContent);
  check(!hoverOnly.expanded && /^Show tools/.test(dotTip), `hovering alone doesn't expand; the dot says "Show tools" (${dotTip})`);
  check(d1.expanded && /^Hide tools/.test(dotTip2) && d1.items.join(',') === 'read,listen,ruler,panel,settings,hide', `clicking the dot expands the toolbar to the tools that work on the page (${d1.items.join(',')})`);
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="read"]').click());
  await page.waitForTimeout(300);
  d1 = await dockState();
  const railNow = await page.evaluate(() => ({ rail: document.getElementById('lucid-dock-host')?.shadowRoot.querySelector('.dock').classList.contains('rail') }));
  check(!!(await page.$('#lucid-reader-host')) && railNow.rail, `dock opens reading view, and the dock gives way to reading view's header (${JSON.stringify(railNow)})`);
  const sideIsOpen = () => shadow(() => !document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-side').hidden);
  // Outline & notes isn't in the header: the panel has its own collapse button and handle.
  const sideBtn = (sel) => shadow((sel) => document.getElementById('lucid-reader-host').shadowRoot.querySelector(sel).click(), sel);
  // Reading settings (the gear): Show outline turns the outline on and off; its own ‹ hides it too.
  const rsRow = (k) => shadow((k) => document.getElementById('lucid-reader-host').shadowRoot.querySelector(`.lucid-reading-settings [data-k="${k}"]`).click(), k);
  const rsState = () => shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const p = root.querySelector('.lucid-reading-settings');
    return { open: !p.hidden, top: Math.round(p.getBoundingClientRect().top), sections: [...p.querySelectorAll('h3')].map((x) => x.textContent),
      rows: [...p.querySelectorAll('.lucid-ap-row')].map((x) => x.querySelector('.lucid-ap-label').textContent + (x.querySelector('input') ? (x.querySelector('input').checked ? ':on' : ':off') : '=' + x.querySelector('.lucid-ap-value').textContent)) };
  });
  if (await sideIsOpen()) await sideBtn('.lucid-side-close');
  await dockClick('settings');
  await page.waitForTimeout(150);
  const rs0 = await rsState();
  await rsRow('outline');
  await page.waitForTimeout(100);
  const sideOpen = await sideIsOpen();
  const rs1 = await rsState();
  await sideBtn('.lucid-side-close');
  await page.waitForTimeout(300); // the panel redraws once the switch's glide has finished
  const rs2 = await rsState();
  d1 = await dockState();
  check(rs0.open && rs0.top >= 52 && rs0.sections.join('|') === 'Content|Accessibility'
    && rs0.rows.join('|') === 'Show outline:off|Show images:on|Show videos:on|Show links:on|Big cursor:off|Reduce motion:off|Underline links:on',
    `the gear opens Reading settings under the header: Content, Accessibility (voice moved to the player's ⋯) (${JSON.stringify(rs0)})`);
  check(sideOpen && rs1.rows[0] === 'Show outline:on' && rs2.rows[0] === 'Show outline:off' && !d1.items.includes('panel'), `Show outline shows the outline; hiding it from the outline itself updates the switch (${rs2.rows[0]})`);
  await page.screenshot({ path: 'test-results/reading-settings.png' });
  // Images, videos, links: hidden at once, and kept.
  await shadow(() => {
    const body = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-body');
    const v = document.createElement('video'); v.className = 'test-video'; v.width = 320; v.height = 180;
    const im = document.createElement('img'); im.className = 'test-img'; im.width = 50; im.height = 50; im.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
    body.prepend(v, im);
  });
  const contentLooks = () => shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const a = root.querySelector('.lucid-body p a');
    return { img: getComputedStyle(root.querySelector('.test-img')).display, vid: getComputedStyle(root.querySelector('.test-video')).display, link: getComputedStyle(a).pointerEvents, deco: getComputedStyle(a).textDecorationLine };
  });
  const cv0 = await contentLooks();
  await rsRow('images'); await rsRow('videos'); await rsRow('links');
  await page.waitForTimeout(200);
  const cv1 = await contentLooks();
  const keptContent = await sw.evaluate(async () => (await chrome.storage.local.get('readingContent')).readingContent);
  check(cv0.img !== 'none' && cv0.vid !== 'none' && cv0.link === 'auto' && cv1.img === 'none' && cv1.vid === 'none' && cv1.link === 'none' && cv1.deco === 'none'
    && keptContent?.images === false && keptContent?.videos === false && keptContent?.links === false,
    `Show images, videos and links hide them at once (links become plain text), and are kept (${JSON.stringify({ cv0, cv1 })})`);
  await rsRow('images'); await rsRow('videos'); await rsRow('links');
  // Voice and Voice highlighting live in the read-aloud player's ⋯ menu now (tests/voice-menu.mjs).
  const escFly = await rsState();
  // Reduce motion: follows the system until switched; then it's Lucid's choice.
  await rsRow('motion');
  await page.waitForTimeout(200);
  const mo = { attr: await page.evaluate(() => document.getElementById('lucid-reader-host').hasAttribute('data-reduce-motion')), kept: await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.motion) };
  await rsRow('motion');
  await page.waitForTimeout(150);
  const moOff = await page.evaluate(() => document.getElementById('lucid-reader-host').hasAttribute('data-reduce-motion'));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.motion = 'system'; await chrome.storage.local.set({ settings }); });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  const escPanel = await rsState();
  check(escFly.open && mo.attr && mo.kept === 'reduce' && !moOff && !escPanel.open && !!(await page.$('#lucid-reader-host')), `Reduce motion applies at once and is kept; Esc closes the panel (${JSON.stringify(mo)})`);
  // Only one popup at a time: opening one closes the other.
  {
    const popups = () => page.evaluate(() => ({
      text: !document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-appearance:not(.lucid-reading-settings)').hidden,
      menu: !document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-reading-settings').hidden,
    }));
    const textOpen = await page.evaluate(() => !document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-appearance:not(.lucid-reading-settings)').hidden);
    if (!textOpen) await dockClick('aa');
    await page.waitForTimeout(100);
    const p1 = await popups();
    await dockClick('settings');
    await page.waitForTimeout(100);
    const p2 = await popups();
    await dockClick('aa');
    await page.waitForTimeout(100);
    const p3 = await popups();
    check(p1.text && p2.menu && !p2.text && p3.text && !p3.menu, `one popup at a time: Settings closes Appearance and back (${JSON.stringify([p1, p2, p3])})`);
    await dockClick('aa');
    await page.waitForTimeout(100);
  }
  // Reading view: no dock, a header with every tool (the page's tools in the same order, then Text settings).
  const dockTools = ['listen', 'listen-restart', 'listen-prev', 'listen-toggle', 'listen-next', 'rate', 'listen-more', 'aa', 'ruler', 'print', 'fullscreen', 'settings', 'hide'];
  const railInfo = () => page.evaluate(() => {
    const host = document.getElementById('lucid-dock-host');
    const d = host?.shadowRoot.querySelector('.dock');
    if (!d) return null;
    const r = d.getBoundingClientRect();
    const col = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-article').getBoundingClientRect();
    return {
      rail: d.classList.contains('rail'), faded: d.classList.contains('faded'), w: Math.round(r.width),
      flat: d.classList.contains('h'), ht: Math.round(r.height), top: Math.round(r.top), menuTop: Math.round(host.shadowRoot.querySelector('.menu').getBoundingClientRect().top), bottom: Math.round(r.bottom),
      center: Math.round(r.left + r.width / 2), colCenter: Math.round(col.left + col.width / 2), vw: innerWidth,
      brand: d.querySelector('.brand') && getComputedStyle(d.querySelector('.brand')).display !== 'none' ? d.querySelector('.brand').getAttribute('aria-label') + d.querySelector('.brand').textContent : null,
      bg: getComputedStyle(d, '::before').backgroundColor, readerBg: getComputedStyle(document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller')).backgroundColor,
      buttonBorder: getComputedStyle(d.querySelector('.items [data-dock="ruler"]')).borderTopWidth,
      dotShown: getComputedStyle(d.querySelector('.dot')).display !== 'none',
      closeRight: Math.round(d.querySelector('[data-dock="hide"]').getBoundingClientRect().right),
      line: getComputedStyle(d, '::after').height, brandLeft: Math.round(d.querySelector('.brand').getBoundingClientRect().left),
      st: document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller').scrollTop,
      articleTop: Math.round(document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-title').getBoundingClientRect().top),
      closeLabel: d.querySelector('[data-dock="hide"]').getAttribute('aria-label'),
      labels: [...d.querySelectorAll('.items > button, .items > .tool > button:first-child')].map((b) => b.getAttribute('aria-label')),
      arrows: d.querySelectorAll('[data-more]').length,
      items: [...d.querySelectorAll('.items [data-dock]')].map((b) => b.dataset.dock),
    };
  });
  const rl = await railInfo();
  check(rl?.rail && rl.top === 0 && rl.w === rl.vw && rl.ht === 52 && rl.brand === 'Lucid' && rl.brandLeft === 16 && !rl.dotShown && rl.bg === rl.readerBg && rl.buttonBorder !== '0px'
    && rl.items.join(',') === dockTools.join(',') && rl.closeLabel === 'Close Reader View' && rl.arrows === 0 && rl.labels.join('|') === 'Appearance|Reading guide|Print or save as PDF|Full screen|Reading settings|Close Reader View' && rl.closeRight >= rl.vw - 20 && rl.articleTop > rl.bottom
    && rl.line === '1px',
    `reading view: a compact header with the logo on the left; on the right exactly the player, Appearance, Reading guide, Print, Full screen, Settings and close, no option arrows; a thin line under it (${JSON.stringify(rl)})`);
  await page.screenshot({ path: 'test-results/reader-header.png' });
  // Appearance opens the themes, text and presets panel just under the header; the sun lights up.
  await dockClick('aa');
  await page.waitForTimeout(200);
  const appear = await page.evaluate(() => {
    const p = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-panel');
    const b = document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="aa"]');
    return { open: !p.hidden, top: Math.round(p.getBoundingClientRect().top), on: b.classList.contains('on') };
  });
  await page.screenshot({ path: 'test-results/reader-header-appearance.png' });
  await dockClick('aa');
  await page.waitForTimeout(150);
  // Reading guide: its button turns the guide on and opens its settings under the header.
  await dockClick('ruler');
  await page.waitForTimeout(250);
  const gp = () => page.evaluate(() => {
    const r = document.getElementById('lucid-dock-host').shadowRoot;
    const m = r.querySelector('.menu');
    return { on: r.querySelector('[data-dock="ruler"]').classList.contains('on'), open: !m.hidden && m.classList.contains('guide'), top: Math.round(m.getBoundingClientRect().top),
      title: m.querySelector('.g-head strong')?.textContent, rows: [...m.querySelectorAll('.row:not([hidden]) > span:first-child')].map((x) => x.textContent), styles: [...m.querySelectorAll('.seg label')].map((b) => b.textContent),
      order: [...document.documentElement.children].map((e) => e.id).filter((id) => id && id !== 'lucid-guide-off-host').join(',') };
  });
  const gd1 = await gp();
  const gd2 = await gp();
  await page.screenshot({ path: 'test-results/reader-header-guide.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const gd3 = { ...(await gp()), reader: !!(await page.$('#lucid-reader-host')) };
  const offBtn = () => page.evaluate(() => { const b = document.getElementById('lucid-guide-off-host')?.shadowRoot.querySelector('button'); if (!b) return null; const r = b.getBoundingClientRect(); return { label: b.getAttribute('aria-label'), text: b.textContent, l: Math.round(r.left), t: Math.round(r.top) }; });
  const off1 = await offBtn();
  await dockClick('ruler');
  await page.waitForTimeout(200);
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.menu input[type=checkbox]').click());
  await page.waitForTimeout(200);
  const gd4 = { ...(await gp()), ruler: !!(await page.$('#lucid-ruler-host')), off: await offBtn() };
  await dockClick('ruler');
  await page.waitForTimeout(150);
  // The top-left button turns the guide off without opening anything.
  await dockClick('ruler');
  await page.waitForTimeout(200);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  await page.evaluate(() => document.getElementById('lucid-guide-off-host').shadowRoot.querySelector('button').click());
  await page.waitForTimeout(200);
  const off2 = { ruler: !!(await page.$('#lucid-ruler-host')), btn: await offBtn(), reader: !!(await page.$('#lucid-reader-host')), on: await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="ruler"]').classList.contains('on')) };
  check(off1 && off1.label === 'Turn off guide' && off1.text === 'Turn off guide' && off1.l > 38 && off1.l < 70 && off1.t <= 12 && !gd4.off && off2.reader && !off2.ruler && !off2.btn && !off2.on,
    `while the guide is on, a button by the logo turns it off (${JSON.stringify({ off1, off2 })})`);
  check(appear.open && appear.top >= 52 && appear.on, `Appearance opens under the header and shows as on (${JSON.stringify(appear)})`);
  check(gd1.on && gd1.open && gd1.top >= 52 && gd1.title === 'Reading guide' && gd1.rows.filter((r) => r !== 'Position' && r !== 'Color').join('|').replace(/Tint strength|Dimming/, '*') === 'Show guide|Width|Height|*|Follow cursor' && gd1.styles.join('|') === 'Tinted line|Focus window' && /lucid-ruler-host,lucid-dock-host$/.test(gd1.order),
    `the Reading guide button turns the guide on and opens its settings under the header, above the guide (${JSON.stringify(gd1)})`);
  check(!(await page.evaluate(() => !!document.getElementById('lucid-dock-host').shadowRoot.querySelector('.menu .guide-more, .menu .preview'))), `every option is upfront: no preview, no More options (${gd2.rows.join(', ')})`);
  check(!gd3.open && gd3.reader && /lucid-ruler-host,lucid-dock-host$/.test(gd3.order), `Esc closes the guide's panel, not reading view, and the header stays above the guide (${JSON.stringify(gd3)})`);
  check(gd4.open && !gd4.on && !gd4.ruler, `the switch in the panel turns the guide off (${JSON.stringify(gd4)})`);
  // Keyboard and placement (Zag.js controls, Floating UI): focus goes into the panel,
  // Tab stays inside it, Esc goes back to the button, and the panel stays on its button.
  {
    await dockClick('ruler');
    await page.waitForTimeout(250);
    const kb = () => page.evaluate(() => {
      const r = document.getElementById('lucid-dock-host').shadowRoot;
      const a = r.activeElement, btn = r.querySelector('[data-dock="ruler"]'), m = r.querySelector('.menu');
      return { inMenu: !!a && m.contains(a), role: a?.getAttribute('role') ?? a?.type, name: a?.closest('label')?.querySelector('span')?.textContent ?? a?.getAttribute('aria-label'),
        expanded: btn.getAttribute('aria-expanded'), controls: btn.getAttribute('aria-controls') === m.id, dialog: m.getAttribute('role'), open: !m.hidden };
    });
    const k1 = await kb();
    const stops = [];
    for (let i = 0; i < 9; i++) { await page.keyboard.press('Tab'); stops.push(await kb()); }
    await page.keyboard.press('Home');
    const vp = page.viewportSize();
    await page.setViewportSize({ width: 900, height: vp.height });
    await page.waitForTimeout(400);
    const pos = await page.evaluate(() => {
      const r = document.getElementById('lucid-dock-host').shadowRoot;
      const m = r.querySelector('.menu').getBoundingClientRect(), b = r.querySelector('[data-dock="ruler"]').getBoundingClientRect();
      return { left: Math.round(m.left), right: Math.round(m.right), top: Math.round(m.top), btnMid: Math.round(b.left + b.width / 2), btnBottom: Math.round(b.bottom), vw: innerWidth };
    });
    await page.setViewportSize(vp);
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    const k2 = await page.evaluate(() => { const r = document.getElementById('lucid-dock-host').shadowRoot; return { focus: r.activeElement?.dataset.dock, open: !r.querySelector('.menu').hidden, expanded: r.querySelector('[data-dock="ruler"]').getAttribute('aria-expanded') }; });
    check(k1.open && k1.inMenu && k1.role === 'switch' && k1.name === 'Show guide' && k1.expanded === 'true' && k1.controls && k1.dialog === 'dialog',
      `opening the guide panel puts focus on its first control and tells assistive tech it's open (${JSON.stringify(k1)})`);
    check(stops.every((x) => x.inMenu) && stops.some((x) => x.role === 'slider') && stops.slice(0, 7).filter((x) => x.role === 'radio').length === 1 && stops[6].name === 'Close' && stops[7].name === 'Show guide',
      `Tab moves through the panel's controls and stays inside it; each radio group is one stop (${stops.map((x) => `${x.role}:${x.name}`).join(' > ')})`);
    check(pos.left >= 8 && pos.right <= pos.vw - 8 && pos.left <= pos.btnMid && pos.right >= pos.btnMid && pos.top >= pos.btnBottom,
      `when the window shrinks the panel stays under its button and inside the window (${JSON.stringify(pos)})`);
    check(!k2.open && k2.focus === 'ruler' && k2.expanded === 'false', `Esc closes the panel and puts focus back on the Reading guide button (${JSON.stringify(k2)})`);
    await send({ type: 'lucid:ruler', on: false });
    await page.waitForTimeout(150);
  }
  await page.mouse.click(200, 650);
  await page.mouse.move(800, 400); // over the article (the outline sits on the left)
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(600);
  const railDown = await railInfo();
  await page.mouse.move(820, 420);
  await page.mouse.wheel(0, -120);
  await page.waitForTimeout(400);
  const railUp = await railInfo();
  check(railDown.top === 0 && railDown.bottom === 52 && !railDown.faded && railDown.line === '1px' && railUp.top === 0 && railUp.bottom === 52,
    `the header stays put while you scroll, with its thin line (${JSON.stringify([railDown, railUp].map((x) => x && [x.top, x.bottom, x.line, x.st]))})`);
  await page.screenshot({ path: 'test-results/reader-header-scrolled.png' });
  await page.screenshot({ path: 'test-results/reader-toolbar.png' });
  // A phone-width window (or a big zoom) folds what doesn't fit into a More menu.
  await page.setViewportSize({ width: 340, height: 720 });
  await page.waitForTimeout(400);
  await page.mouse.move(200, 300);
  await page.waitForTimeout(150);
  const fold = await page.evaluate(() => {
    const root = document.getElementById('lucid-dock-host').shadowRoot;
    const d = root.querySelector('.dock');
    const more = root.querySelector('[data-dock="more"]');
    const shown = [...d.querySelectorAll('.items [data-dock]')].map((b) => b.dataset.dock);
    more?.click();
    const m = root.querySelector('.menu');
    const close = d.querySelector('[data-dock="hide"]').getBoundingClientRect();
    return { more: !!more, shown, menu: !m.hidden && m.dataset.kind, inMenu: m.querySelectorAll('button').length, w: Math.round(d.getBoundingClientRect().width), closeIn: close.right <= innerWidth && close.left > 0 };
  });
  await page.screenshot({ path: 'test-results/reader-header-narrow.png' });
  check(fold.more && fold.menu === 'fold' && fold.inMenu > 0 && fold.w <= 340 && fold.closeIn, `narrow window: header tools fold into a More menu (${JSON.stringify(fold)})`);
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="more"]')?.click());
  // 420px wide: all of it fits.
  await page.setViewportSize({ width: 420, height: 720 });
  await page.waitForTimeout(300);
  const fits = await page.evaluate(() => { const root = document.getElementById('lucid-dock-host').shadowRoot; const c = root.querySelector('[data-dock="hide"]').getBoundingClientRect(); return { more: !!root.querySelector('[data-dock="more"]'), closeIn: c.right <= innerWidth }; });
  check(!fits.more && fits.closeIn, `at 420px the whole header still fits (${JSON.stringify(fits)})`);
  await page.screenshot({ path: 'test-results/reader-header-420.png' });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(400);
  // Its × closes reading view; the dock comes back on the page.
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="hide"]').click());
  await page.waitForTimeout(300);
  const afterClose = await page.evaluate(() => ({ reader: !!document.getElementById('lucid-reader-host'), dock: !!document.getElementById('lucid-dock-host'), rail: document.getElementById('lucid-dock-host')?.shadowRoot.querySelector('.dock').classList.contains('rail') }));
  check(!afterClose.reader && afterClose.dock && !afterClose.rail, `the header's × closes reading view, and the dock comes back (${JSON.stringify(afterClose)})`);
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="hide"]').click());
  await page.waitForTimeout(300);
  const tbOff = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.pageToolbar);
  check(tbOff === false && !(await page.$('#lucid-dock-host')), 'the dock\'s × hides the toolbar and turns "Pin tools to page" off');
  await send({ type: 'lucid:dock', on: true });
  await send({ type: 'lucid:open' });
  await page.waitForTimeout(800);
  await page.mouse.move(600, 400);
  await dockClick('ruler');
  await page.waitForTimeout(150);
  d1 = await dockState();
  check(!!(await page.$('#lucid-ruler-host')) && d1.on.includes('ruler'), 'dock turns the ruler on');
  await dockClick('ruler');
  await page.waitForTimeout(150);
  await page.keyboard.press('Escape');
  d1 = await dockState();
  check(!(await page.$('#lucid-reader-host')) && d1 && !d1.on.includes('read'), 'Esc closes reading view (the panel stays docked); the dock stays and updates');
  // Outline and highlights on the original page, from the dock.
  await sw.evaluate(async (url) => {
    await chrome.storage.local.set({ highlights: { [url]: [{ id: 'pg1', quote: 'Reading on the web is full', prefix: '', at: Date.now(), note: 'From reading view', color: 'blue' }] }, pagePanelMode: {} });
  }, page.url().replace(/#.*$/, ''));
  await dockClick('panel');
  await page.waitForTimeout(400);
  const pp = await page.evaluate(() => {
    const root = document.getElementById('lucid-page-panel-host')?.shadowRoot;
    return root && {
      margin: getComputedStyle(document.documentElement).marginLeft,
      left: Math.round(root.querySelector('.panel').getBoundingClientRect().left),
      outline: [...root.querySelectorAll('.outline li')].map((l) => l.textContent),
      tabs: [...root.querySelectorAll('[data-tab]')].map((t) => t.textContent),
      painted: typeof CSS !== 'undefined' && CSS.highlights ? [...CSS.highlights.keys()] : 'n/a',
    };
  });
  check(pp && pp.margin === '300px' && pp.left < 20 && pp.outline.includes('The problem') && pp.tabs.includes('Highlights1'),
    `dock opens outline and highlights on the page itself, pushing it over (${JSON.stringify(pp)})`);
  await page.evaluate(() => document.getElementById('lucid-page-panel-host').shadowRoot.querySelector('[data-tab="highlights"]').click());
  await page.waitForTimeout(150);
  const ppHl = await page.evaluate(() => [...document.getElementById('lucid-page-panel-host').shadowRoot.querySelectorAll('.lucid-hl-list li')].map((l) => l.textContent));
  check(/Reading on the web is full/.test(ppHl[0] ?? '') && /From reading view/.test(ppHl[0] ?? ''), `highlights from reading view show on the page (${JSON.stringify(ppHl)})`);
  await page.evaluate(() => document.getElementById('lucid-page-panel-host').shadowRoot.querySelector('[data-act="mode"]').click());
  await page.waitForTimeout(300);
  const ppFloat = await page.evaluate(() => ({ margin: getComputedStyle(document.documentElement).marginLeft, open: !!document.getElementById('lucid-page-panel-host') }));
  const savedMode = await sw.evaluate(async () => (await chrome.storage.local.get('pagePanelMode')).pagePanelMode);
  check(ppFloat.open && ppFloat.margin === '0px' && Object.values(savedMode ?? {})[0] === 'overlay', `it can float over the page instead, remembered per site (${JSON.stringify(ppFloat)})`);
  await page.evaluate(() => document.getElementById('lucid-page-panel-host').shadowRoot.querySelector('.lucid-hl-list [data-act="remove"]').click());
  await page.waitForTimeout(300);
  const ppLeft = await sw.evaluate(async () => Object.values((await chrome.storage.local.get('highlights')).highlights ?? {}).flat().length);
  await dockClick('panel');
  await page.waitForTimeout(200);
  const ppClosed = !(await page.$('#lucid-page-panel-host'));
  check(ppLeft === 0 && ppClosed, `Remove works on the page; the dock button closes the panel (${ppLeft} left)`);
  await sw.evaluate(() => chrome.storage.local.set({ pagePanelMode: {} }));

  // The selection toolbar works on the page itself too.
  const pageBar = () => page.evaluate(() => {
    const bar = document.getElementById('lucid-page-tools-host')?.shadowRoot.querySelector('.lucid-selbar');
    return bar && { hidden: bar.hidden, mode: bar.dataset.mode, actions: [...bar.querySelectorAll('button')].map((b) => b.dataset.action || b.dataset.color) };
  });
  const selectOnPage = () => page.evaluate(() => {
    const p = [...document.querySelectorAll('p')].find((x) => x.textContent.startsWith('Paragraph 2.'));
    p.scrollIntoView({ block: 'center' });
    const range = document.createRange();
    range.setStart(p.firstChild, 13); range.setEnd(p.firstChild, 39);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
    const r = range.getBoundingClientRect();
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: r.left + 5, clientY: r.top + 5 }));
    return { x: r.left + 5, y: r.top + r.height / 2 };
  });
  await page.waitForTimeout(200);
  const spot = await selectOnPage();
  await page.waitForTimeout(150);
  const pb1 = await pageBar();
  check(pb1 && !pb1.hidden && pb1.mode === 'selection' && pb1.actions.join(',') === 'explain,simplify,ask,listen,highlight,translate',
    `selection toolbar shows on the page itself, with all its actions (${JSON.stringify(pb1)})`);
  await page.screenshot({ path: 'test-results/page-selbar.png' });
  await page.keyboard.press('e');
  await page.waitForTimeout(600);
  const pageCard = await page.evaluate(() => document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-explain-card .lucid-explain-text')?.textContent ?? '');
  check(pageCard.length > 5 && !/Thinking/.test(pageCard), `Explain works on the page (${pageCard.slice(0, 40)})`);
  // Where the card sits: next to the text, moving with it, fully readable, clear of the dock.
  const cardGeo = () => page.evaluate(() => {
    const root = document.getElementById('lucid-page-tools-host').shadowRoot;
    const c = root.querySelector('.lucid-explain-card'); if (!c) return null;
    const sel = root.ownerDocument.getSelection();
    const p = [...document.querySelectorAll('p')].find((x) => x.textContent.startsWith(window.__lucidGeoP ?? 'Paragraph 2.'));
    const cr = c.getBoundingClientRect(), fr = c.querySelector(':scope > .lucid-ask-form').getBoundingClientRect();
    const dock = document.getElementById('lucid-dock-host')?.shadowRoot?.querySelector('.dock')?.getBoundingClientRect();
    const hit = dock && dock.width && cr.left < dock.right && cr.right > dock.left && cr.top < dock.bottom && cr.bottom > dock.top;
    return { top: cr.top, bottom: cr.bottom, left: cr.left, right: cr.right, formBottom: fr.bottom, vh: innerHeight, vw: innerWidth, pTop: p.getBoundingClientRect().top, dockHit: !!hit, scrollable: (() => { const b = c.querySelector('.lucid-card-body'); return !!b && b.scrollHeight > b.clientHeight; })(), width: cr.width, maxH: parseFloat(c.style.maxHeight) };
  });
  const g0 = await cardGeo();
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(300);
  const g1 = await cardGeo();
  const moved = g0 && g1 && Math.abs((g0.top - g1.top) - (g0.pTop - g1.pTop)) < 3 && g0.pTop - g1.pTop > 50;
  check(g0 && g0.top > g0.pTop && g0.bottom <= g0.vh - 10 && g0.left >= 10 && g0.right <= g0.vw - 10 && !g0.dockHit && moved,
    `the card sits below the selected text, inside the window and clear of the dock, and scrolls with the text (${JSON.stringify({ g0, g1 })})`);
  // A long answer: the card stays within the window, the answer scrolls inside, the question box stays visible.
  await page.evaluate(() => {
    const t = document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-explain-card .lucid-thread');
    for (let i = 0; i < 12; i++) t.append(Object.assign(document.createElement('p'), { textContent: 'A longer answer line that keeps going so the card has to scroll inside itself. '.repeat(2) }));
  });
  await page.waitForTimeout(300);
  const g2 = await cardGeo();
  check(g2 && g2.bottom <= g2.vh - 10 && g2.formBottom <= g2.vh - 10 && g2.scrollable, `a long answer scrolls inside the card; the card and its question box stay on screen (${JSON.stringify(g2)})`);
  check(g2 && Math.round(g2.width) === 400 && g2.maxH <= g2.vh * 0.7 + 1, `the card is 400px wide and at most 70% of the window tall (${JSON.stringify(g2 && { width: g2.width, maxH: g2.maxH, vh: g2.vh })})`);
  await page.screenshot({ path: 'test-results/card-page-long.png' });
  // Scrolling the answer moves only the answer: not the card, not the page.
  const inScroll = await page.evaluate(() => { const b = document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-card-body').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, sy: scrollY }; });
  await page.mouse.move(inScroll.x, inScroll.y);
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(300);
  const g2b = await cardGeo();
  const afterIn = await page.evaluate(() => ({ sy: scrollY, bodyTop: document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-card-body').scrollTop }));
  check(g2b && Math.abs(g2b.top - g2.top) < 1 && afterIn.sy === inScroll.sy && afterIn.bodyTop > 0 && g2b.formBottom <= g2b.vh - 10,
    `scrolling inside the card scrolls the answer only; the card, the page and the question box stay put (${JSON.stringify({ before: g2.top, after: g2b?.top, ...afterIn, sy0: inScroll.sy })})`);
  // The page scrolls the selected text out of the window: the card stays, waiting at the window's edge.
  await page.evaluate(() => window.scrollBy(0, innerHeight * 2));
  await page.waitForTimeout(300);
  const gUp = await cardGeo();
  await page.evaluate(() => window.scrollBy(0, -innerHeight * 4));
  await page.waitForTimeout(300);
  const gDown = await cardGeo();
  check(gUp && Math.abs(gUp.top - 12) < 2 && gDown && Math.abs(gDown.vh - gDown.bottom - 12) < 2,
    `scrolling the text away keeps the card, pinned to the top or bottom edge (${JSON.stringify({ up: gUp?.top, down: gDown && gDown.vh - gDown.bottom })})`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(!(await cardGeo()), 'Esc closes the card');
  // Text near the bottom of the window: the card opens above it instead.
  await page.evaluate(() => {
    window.__lucidGeoP = 'Paragraph 4.';
    const p = [...document.querySelectorAll('p')].find((x) => x.textContent.startsWith('Paragraph 4.'));
    window.scrollBy(0, p.getBoundingClientRect().top - (innerHeight - 90));
    const range = document.createRange();
    range.setStart(p.firstChild, 13); range.setEnd(p.firstChild, 39);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
    const r = range.getBoundingClientRect();
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: r.left + 5, clientY: r.top + 5 }));
  });
  await page.waitForTimeout(400);
  await page.keyboard.press('e');
  await page.waitForTimeout(700);
  const g3 = await cardGeo();
  check(g3 && g3.bottom <= g3.pTop + 2 && g3.top >= 10 && g3.formBottom <= g3.vh, `text near the bottom: the card opens above it, fully on screen (${JSON.stringify(g3)})`);
  await page.screenshot({ path: 'test-results/card-page-above.png' });
  // Esc from inside the card (typing a follow-up) closes it, and the page never hears the keys.
  await page.evaluate(() => {
    window.__lucidPageKeys = 0;
    window.__lucidKeyFn = () => { window.__lucidPageKeys++; };
    document.addEventListener('keydown', window.__lucidKeyFn);
    document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-explain-card .lucid-ask-form input, .lucid-explain-card .lucid-ask-form textarea').focus();
  });
  await page.keyboard.type('hi');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const escKeys = await page.evaluate(() => { document.removeEventListener('keydown', window.__lucidKeyFn); return window.__lucidPageKeys; });
  check(!(await cardGeo()) && escKeys === 0, `typing in the card stays in the card; Esc there closes it (page saw ${escKeys} keys)`);
  // A narrow window: the card fits across.
  const vp = page.viewportSize();
  await page.setViewportSize({ width: 380, height: 700 });
  await page.evaluate(() => { window.__lucidGeoP = 'Paragraph 2.'; });
  await selectOnPage();
  await page.waitForTimeout(400);
  await page.keyboard.press('e');
  await page.waitForTimeout(700);
  const g4 = await cardGeo();
  check(g4 && g4.left >= 10 && g4.right <= g4.vw - 10 && g4.bottom <= g4.vh - 10 && !g4.dockHit, `narrow window: the card fits inside, beside the dock (${JSON.stringify(g4)})`);
  await page.screenshot({ path: 'test-results/card-page-narrow.png' });
  // Widening the window: the card follows and stays inside.
  await page.setViewportSize({ width: 900, height: 700 });
  await page.waitForTimeout(300);
  const g5 = await cardGeo();
  check(g5 && g5.left >= 10 && g5.right <= g5.vw - 10 && g5.top > g5.pTop && g5.bottom <= g5.vh - 10, `on resize the card stays next to its text and inside the window (${JSON.stringify(g5)})`);
  // A click away from the card leaves it open (only × or Esc close it).
  await page.mouse.click(g5.right + 40 < 900 ? g5.right + 40 : 20, Math.max(20, g5.pTop - 40));
  await page.waitForTimeout(200);
  check(!!(await cardGeo()), 'a click outside the card leaves it open');
  await page.evaluate(() => document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-explain-card .lucid-x').click());
  await page.waitForTimeout(200);
  check(!(await cardGeo()), 'its × closes it');
  await page.setViewportSize(vp);
  await page.evaluate(() => { delete window.__lucidGeoP; });
  // The toolbar: above the selection's first line, centered on it, inside the window.
  const barGeo = () => page.evaluate(() => {
    const bar = document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-selbar');
    const sel = getSelection(); const range = sel.rangeCount ? sel.getRangeAt(0) : null;
    const lines = range ? [...range.getClientRects()].filter((x) => x.width > 1) : [];
    const b = bar.getBoundingClientRect();
    return { hidden: bar.hidden, top: b.top, bottom: b.bottom, left: b.left, right: b.right, vw: innerWidth, vh: innerHeight,
      first: lines[0] && { top: lines[0].top, mid: lines[0].left + lines[0].width / 2 }, last: lines.at(-1) && { bottom: lines.at(-1).bottom } };
  });
  const inside = (b) => b.left >= 8 && b.right <= b.vw - 8 && b.top >= 8 && b.bottom <= b.vh - 8;
  // Centered on the line, unless that would push it past the window's edge.
  const centered = (b) => Math.abs((b.left + b.right) / 2 - b.first.mid) < 2 || Math.abs(b.left - 8) < 1 || Math.abs(b.right - (b.vw - 8)) < 1;
  await selectOnPage();
  await page.waitForTimeout(150);
  const tb0 = await barGeo();
  check(!tb0.hidden && tb0.bottom <= tb0.first.top && tb0.first.top - tb0.bottom < 16 && centered(tb0) && inside(tb0),
    `the toolbar sits just above the selection, centered on it (${JSON.stringify(tb0)})`);
  // Several lines: it goes above the first line.
  await page.evaluate(() => {
    const ps = [...document.querySelectorAll('p')];
    const a = ps.find((x) => x.textContent.startsWith('Paragraph 2.')), z = ps.find((x) => x.textContent.startsWith('Paragraph 3.'));
    a.scrollIntoView({ block: 'center' });
    const range = document.createRange(); range.setStart(a.firstChild, 13); range.setEnd(z.firstChild, 30);
    getSelection().removeAllRanges(); getSelection().addRange(range);
    z.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.waitForTimeout(150);
  const tb1 = await barGeo();
  check(!tb1.hidden && tb1.bottom <= tb1.first.top && centered(tb1) && inside(tb1), `a selection over several lines: the toolbar sits above its first line (${JSON.stringify(tb1)})`);
  // Scrolling the page dismisses it.
  await page.mouse.move(640, 300);
  await page.mouse.wheel(0, 150);
  await page.waitForTimeout(300);
  check((await barGeo()).hidden, 'scrolling the page dismisses the toolbar');
  // Selections at each corner of the window: the toolbar stays fully inside.
  for (const [name, css] of [['top left', 'top:2px;left:2px'], ['top right', 'top:2px;right:2px'], ['bottom left', 'bottom:2px;left:2px'], ['bottom right', 'bottom:2px;right:2px']]) {
    await page.evaluate((css) => {
      document.getElementById('edge-test')?.remove();
      const s = Object.assign(document.createElement('span'), { id: 'edge-test', textContent: 'Edge words to select' });
      s.style.cssText = `position:fixed;${css};font-size:16px;background:#fff;z-index:1`;
      document.body.append(s);
      const range = document.createRange(); range.selectNodeContents(s);
      getSelection().removeAllRanges(); getSelection().addRange(range);
      s.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    }, css);
    await page.waitForTimeout(150);
    const be = await barGeo();
    const top = name.startsWith('top');
    check(!be.hidden && inside(be) && (top ? be.top >= be.last.bottom : be.bottom <= be.first.top), `selection at the ${name}: the toolbar is ${top ? 'below' : 'above'} it and inside the window (${JSON.stringify(be)})`);
  }
  // The window resizes: the toolbar follows.
  await page.setViewportSize({ width: 700, height: 600 });
  await page.waitForTimeout(300);
  const br = await barGeo();
  check(!br.hidden && inside(br) && br.bottom <= br.first.top, `on resize the toolbar follows its text and stays inside (${JSON.stringify(br)})`);
  await page.setViewportSize(vp);
  await page.evaluate(() => { document.getElementById('edge-test')?.remove(); getSelection().removeAllRanges(); });
  await page.keyboard.press('Escape');
  await selectOnPage();
  await page.waitForTimeout(150);
  await page.evaluate(() => document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-selbar [data-action="highlight"]').click());
  await page.waitForTimeout(300);
  const pageSaved = await sw.evaluate(async () => Object.values((await chrome.storage.local.get('highlights')).highlights ?? {}).flat());
  const pagePainted = await page.evaluate(() => [...CSS.highlights.keys()]);
  check(pageSaved.length === 1 && pageSaved[0].quote === 'Reading on the web is full' && pagePainted.length === 1,
    `Highlight on the page is saved and painted, without changing the page (${JSON.stringify(pageSaved.map((x) => x.quote))}, ${pagePainted}, marks in page: ${await page.evaluate(() => document.querySelectorAll('mark').length)})`);
  // Clicking it offers its actions.
  await page.evaluate(() => getSelection().removeAllRanges());
  await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: x, clientY: y })), spot);
  await page.waitForTimeout(150);
  const pb2 = await pageBar();
  check(pb2 && !pb2.hidden && pb2.mode === 'mark' && pb2.actions.includes('remove-highlight') && pb2.actions.includes('note'), `clicking a highlight on the page offers color, note and Remove (${JSON.stringify(pb2)})`);
  // It's in Outline & notes, and in reading view.
  await dockClick('panel');
  await page.waitForTimeout(300);
  const ppTabs = await page.evaluate(() => [...document.getElementById('lucid-page-panel-host').shadowRoot.querySelectorAll('[data-tab]')].map((t) => t.textContent));
  await dockClick('panel');
  await send({ type: 'lucid:open' });
  await page.waitForTimeout(400);
  const inReader = await shadow(() => [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('mark.lucid-hl')].map((m) => m.textContent).join(''));
  await send({ type: 'lucid:close' });
  await page.waitForTimeout(200);
  check(ppTabs.includes('Highlights1') && inReader.trim() === 'Reading on the web is full', `page highlights show in the side panel and in reading view (${ppTabs}, "${inReader}")`);
  await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: x, clientY: y })), spot);
  await page.waitForTimeout(150);
  await page.evaluate(() => document.getElementById('lucid-page-tools-host').shadowRoot.querySelector('.lucid-selbar [data-action="remove-highlight"]').click());
  await page.waitForTimeout(300);
  const pageLeft = await sw.evaluate(async () => Object.values((await chrome.storage.local.get('highlights')).highlights ?? {}).flat().length);
  check(pageLeft === 0 && (await page.evaluate(() => CSS.highlights.size)) === 0, 'Remove works on the page');
  // Typing in a form field doesn't bring it up.
  await page.evaluate(() => {
    const ta = document.createElement('textarea'); ta.id = 'typing'; ta.value = 'some words typed here'; document.body.append(ta);
    ta.focus(); ta.select(); ta.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.waitForTimeout(400);
  const pb3 = await pageBar();
  check(pb3.hidden, 'selecting text in a form field doesn\'t show it');
  await page.evaluate(() => document.getElementById('typing').remove());
  await page.mouse.move(600, 400);
  await page.waitForTimeout(700);
  d1 = await dockState();
  const dockStayed = d1.expanded;
  await page.mouse.click(d1.dot.x, d1.dot.y);
  await page.waitForTimeout(150);
  d1 = await dockState();
  const savedExpanded = await sw.evaluate(async () => (await chrome.storage.local.get('dockExpanded')).dockExpanded);
  check(dockStayed && !d1.expanded && savedExpanded === false, 'it stays expanded when the mouse leaves; clicking the dot collapses it (remembered)');
  await page.mouse.move(600, 400);

  // Drag anywhere: it stays exactly where it's dropped (no edge snapping) and remembers.
  await page.mouse.move(d1.dot.x, d1.dot.y);
  await page.mouse.down();
  await page.mouse.move(600, 300, { steps: 5 });
  await page.mouse.move(420, 180, { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(900, 600);
  await page.waitForTimeout(700);
  const d2 = await dockState();
  const savedDock = await sw.evaluate(async () => (await chrome.storage.local.get('dock')).dock);
  const offBy = Math.hypot(d2.dot.x - 420, d2.dot.y - 180);
  check(offBy < 3 && !d2.expanded && Math.abs(savedDock?.x - 420) < 3 && Math.abs(savedDock?.y - 180) < 3,
    `dock stays exactly where it's dropped and saves it (${JSON.stringify(savedDock)}, dot ${Math.round(d2.dot.x)},${Math.round(d2.dot.y)})`);
  // Near the bottom it unfolds upward, keeping the dot in place.
  await page.mouse.move(d2.dot.x, d2.dot.y);
  await page.mouse.down();
  await page.mouse.move(500, 500, { steps: 5 });
  await page.mouse.move(640, 680, { steps: 5 });
  await page.mouse.up();
  await page.mouse.click(640, 680);
  await page.waitForTimeout(500);
  const d3 = await dockState();
  const flat3 = await page.evaluate(() => {
    const d = document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dock');
    const r = d.getBoundingClientRect();
    return { h: d.classList.contains('h'), w: Math.round(r.width), ht: Math.round(r.height), right: Math.round(r.right) };
  });
  check(d3.expanded && flat3.h && flat3.w > flat3.ht * 4 && flat3.right <= 1280 && Math.hypot(d3.dot.x - 640, d3.dot.y - 680) < 3,
    `near the bottom edge the dock lies flat and unfolds sideways, dot staying put (${JSON.stringify(flat3)})`);
  await page.screenshot({ path: 'test-results/dock-flat.png', clip: { x: 300, y: 560, width: 980, height: 160 } });
  // In the bottom-right corner it unfolds to the left.
  await page.mouse.move(640, 680);
  await page.mouse.down();
  await page.mouse.move(900, 690, { steps: 5 });
  await page.mouse.move(1200, 690, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const flatLeft = await page.evaluate(() => {
    const d = document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dock');
    const r = d.getBoundingClientRect();
    return { h: d.classList.contains('h'), left: d.classList.contains('left'), x: Math.round(r.left), right: Math.round(r.right), expanded: d.classList.contains('expanded') };
  });
  check(flatLeft.h && flatLeft.left && flatLeft.x >= 0 && flatLeft.right <= 1280, `near a corner it unfolds the way there's room (${JSON.stringify(flatLeft)})`);
  // Its panels open above it.
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-more="ruler"]').click());
  await page.waitForTimeout(200);
  const menuAbove = await page.evaluate(() => {
    const root = document.getElementById('lucid-dock-host').shadowRoot;
    return { menu: Math.round(root.querySelector('.menu').getBoundingClientRect().bottom), dock: Math.round(root.querySelector('.dock').getBoundingClientRect().top) };
  });
  check(menuAbove.menu <= menuAbove.dock, `a flat dock opens its menus above it (${JSON.stringify(menuAbove)})`);
  await page.keyboard.press('Escape');
  await page.mouse.click(300, 300);
  // Near the right edge it stands up again.
  await page.mouse.move(1200, 690);
  await page.mouse.down();
  await page.mouse.move(1240, 500, { steps: 5 });
  await page.mouse.move(1250, 360, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const upright = await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dock').classList.contains('h'));
  check(!upright, 'near the side it stands upright again');
  await page.mouse.move(1250, 360);
  await page.mouse.down();
  await page.mouse.move(800, 600, { steps: 5 });
  await page.mouse.move(640, 680, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  // A smaller window keeps it on screen.
  await page.setViewportSize({ width: 600, height: 500 });
  await page.waitForTimeout(300);
  const d4 = await dockState();
  check(d4.dot.x <= 600 - 12 && d4.dot.y <= 500 - 12, `dock stays on screen when the window shrinks (${Math.round(d4.dot.x)},${Math.round(d4.dot.y)})`);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.mouse.move(900, 300);
  await page.waitForTimeout(700);

  // Settings open in place from the dock, in a frame only Lucid can open.
  await dockClick('settings');
  await page.waitForTimeout(800);
  const frame = page.frames().find((f) => f.url().includes('options.html?embed=1'));
  const embedded = frame && await frame.evaluate(() => ({
    embed: document.documentElement.classList.contains('embed'),
    sections: [...document.querySelectorAll('h2')].map((h) => h.textContent),
    nav: [...document.querySelectorAll('nav.side button')].map((b) => b.textContent),
    visible: [...document.querySelectorAll('.pane')].filter((p) => !p.hidden && p.offsetHeight > 0).length,
    navRows: new Set([...document.querySelectorAll('nav.side button')].map((b) => Math.round(b.getBoundingClientRect().left))).size,
    navLines: [...document.querySelectorAll('nav.side button')].every((b) => b.getBoundingClientRect().height < 40),
    hasKey: !!document.getElementById('key'), hasVoice: !!document.getElementById('voice'),
    navShown: !!document.querySelector('nav.side')?.offsetHeight,
    titles: [...document.querySelectorAll('.pane h2')].map((h) => h.textContent),
  }));
  check(embedded?.embed && embedded.hasKey && embedded.hasVoice && embedded.visible === 8
    && embedded.titles.join('|') === 'AI tools|AI instructions|Voice & audio|Language|Accessibility|Site access|Privacy & data|Shortcuts & about' && !embedded.navShown,
    `Settings opens in the dock as one panel-style page, every section, no side nav (${JSON.stringify(embedded?.titles)}, ${embedded?.visible} shown)`);
  await frame.evaluate(() => document.getElementById('pane-lang').scrollIntoView());
  await frame.selectOption('#lang', 'German');
  await page.waitForTimeout(300);
  const fromFrame = await sw.evaluate(async () => { const x = await chrome.storage.local.get(['translateTo']); return [x.translateTo]; });
  check(fromFrame[0] === 'German' && !!(await frame.$('#pane-a11y')), `changes in dock settings are saved, and All settings has Accessibility (user, 2026-12-18) (${fromFrame.join(', ')})`);
  // Saved text settings are listed under Site access, and each can be removed there.
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.underlineLinks = true;
    settings.defaultTypography = { ...settings.presets[0].typography, font: 'verdana' };
    settings.siteRules['example.com'] = { typography: { ...settings.presets[0].typography }, autoOpen: true };
    settings.pageTypography = { 'https://news.example/story': { ...settings.presets[0].typography } };
    await chrome.storage.local.set({ settings, translateTo: 'English' });
  });
  await page.waitForTimeout(300);
  const textRows = () => frame.$$eval('#s-text li', (li) => li.map((l) => `${l.querySelector('.host').textContent}:${l.querySelector('.what').textContent}`).join('|'));
  const txt0 = await textRows();
  await frame.click('#s-text button[aria-label="Remove example.com"]');
  await frame.click('#s-text button[aria-label="Reset Everywhere"]');
  await page.waitForTimeout(300);
  const txt1 = await textRows();
  const txtAfter = await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); return { def: !!settings.defaultTypography, site: !!settings.siteRules['example.com']?.typography, auto: !!settings.siteRules['example.com']?.autoOpen }; });
  check(txt0 === 'Everywhere:Your default|example.com:Whole site|news.example/story:One page' && txt1 === 'news.example/story:One page' && !txtAfter.def && !txtAfter.site && txtAfter.auto,
    `Site access lists saved text settings and removes them one by one (${txt0} -> ${txt1}, ${JSON.stringify(txtAfter)})`);
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.siteRules = {}; settings.pageTypography = {}; await chrome.storage.local.set({ settings }); });
  await page.screenshot({ path: 'test-results/dock-settings.png' });
  // What a website could read from the open dock: the settings frame's address with its token.
  const leakedSrc = await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.settings iframe')?.src);
  await page.mouse.click(300, 400);
  await page.waitForTimeout(200);
  const settingsClosed = await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.settings').hidden);
  check(settingsClosed, 'clicking outside closes settings');
  // A website framing the settings page itself gets nothing.
  await page.evaluate((src) => { const f = document.createElement('iframe'); f.id = 'evil'; f.src = src; document.body.append(f); }, `chrome-extension://${new URL(sw.url()).host}/options.html?embed=1#forged`);
  await page.waitForTimeout(800);
  const evilFrame = async () => { const f = await (await page.$('#evil')).contentFrame(); const b = await f.evaluate(() => ({ text: document.body.textContent.trim(), key: !!document.getElementById('key') })); await page.evaluate(() => document.getElementById('evil').remove()); return b; };
  const evilBody = await evilFrame();
  check(evilBody && !evilBody.key && /Open Lucid settings from Lucid's floating toolbar/.test(evilBody.text), `settings framed by a site without a token shows nothing (${evilBody?.text})`);
  // Nor without ?embed, nor with a token that was already used.
  await page.evaluate((src) => { const f = document.createElement('iframe'); f.id = 'evil'; f.src = src; document.body.append(f); }, `chrome-extension://${new URL(sw.url()).host}/options.html`);
  await page.waitForTimeout(800);
  const plain = await evilFrame();
  let reused = null;
  if (leakedSrc) {
    await page.evaluate((src) => { const f = document.createElement('iframe'); f.id = 'evil'; f.src = src; document.body.append(f); }, leakedSrc);
    await page.waitForTimeout(800);
    reused = (await evilFrame()).key;
  }
  check(!plain.key && reused === false, `settings framed without ?embed, or with the dock's token reused, shows nothing (plain key=${plain.key}, reused=${reused})`);
  await page.evaluate(() => document.getElementById('evil')?.remove());

  // The dock stays fully visible: not when idle, not while scrolling.
  await page.waitForTimeout(3300);
  const opIdle = await page.evaluate(() => getComputedStyle(document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dock')).opacity);
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(500);
  const opScroll = await page.evaluate(() => getComputedStyle(document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dock')).opacity);
  check(opIdle === '1' && opScroll === '1' && !(await dockState()).faded, `dock stays at full opacity, idle or scrolling (${opIdle}, ${opScroll})`);

  // × hides it for this page; using Lucid again brings it back.
  await dockClick('hide');
  const hidden = !(await page.$('#lucid-dock-host'));
  await send({ type: 'lucid:status' });
  await page.waitForTimeout(100);
  const stillHidden = !(await page.$('#lucid-dock-host'));
  await send({ type: 'lucid:dock', on: true });
  await page.waitForTimeout(100);
  check(hidden && stillHidden && !!(await page.$('#lucid-dock-host')), 'dock can be hidden; just opening the popup leaves it hidden; choosing it brings it back');
  const reExpanded = (await dockState()).expanded;
  check(reExpanded, 'it comes back in the expanded state it was left in');
  await page.screenshot({ path: 'test-results/dock.png' });
  await sw.evaluate(() => chrome.storage.local.remove('dock'));

  // --- Part 6: hostile pages ---
  const page2 = await ctx.newPage();
  const url2 = url + 'hostile.html';
  await page2.goto(url2);
  const sendTo = (pageUrl, msg) => sw.evaluate(async ([pageUrl, msg]) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === pageUrl);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    return chrome.tabs.sendMessage(tab.id, msg);
  }, [pageUrl, msg]);
  await page2.bringToFront();
  const h1 = await sendTo(url2, { type: 'lucid:open', presetId: 'classic' });
  check(h1.ok && h1.open, 'opens on a page with a fixed paywall overlay');
  const styleLeak = await page2.evaluate(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const p = root.querySelector('.lucid-body p:nth-of-type(2)') ?? root.querySelectorAll('.lucid-body p')[1];
    const img = root.querySelector('.lucid-body img');
    const cs = getComputedStyle(p);
    return { color: cs.color, font: cs.fontFamily, size: cs.fontSize, img: img?.getAttribute('src'), imgDisplay: img && getComputedStyle(img).display };
  });
  check(styleLeak.color !== 'rgb(255, 0, 0)' && !/Impact/.test(styleLeak.font) && styleLeak.size === '20px', `page CSS doesn't leak into the reader (${JSON.stringify(styleLeak)})`);
  check(styleLeak.img === '/lazy.png' || /lazy\.png$/.test(styleLeak.img ?? ''), `lazy-loaded image gets its real src (${styleLeak.img})`);
  await page2.mouse.move(640, 400);
  await page2.mouse.wheel(0, 1500);
  await page2.waitForTimeout(500);
  const scrolled = await page2.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller').scrollTop);
  check(scrolled > 500, `wheel scrolls the reader despite the page blocking wheel (${scrolled})`);
  await page2.keyboard.press('a'); await page2.keyboard.press('m');
  const pageKeys = await page2.evaluate(() => window.__pageKeys);
  check(pageKeys.length === 0, `page shortcuts don't see keys typed in the reader (${JSON.stringify(pageKeys)})`);
  await page2.keyboard.press('Escape');
  await page2.close();

  const page3 = await ctx.newPage();
  await page3.goto(url + 'nonarticle.html');
  const na = await sendTo(url + 'nonarticle.html', { type: 'lucid:open' });
  check(!na.ok && /couldn't find an article here/.test(na.error) && !(await page3.$('#lucid-reader-host')), `non-article page gives a clear message (${na.error})`);
  await page3.close();

  // --- Article images and the info line ---
  {
    const iurl = url + 'images.html';
    const p6 = await ctx.newPage();
    await p6.setViewportSize({ width: 1100, height: 800 });
    await p6.goto(iurl);
    await p6.waitForLoadState('load');
    const opened = await sendTo(iurl, { type: 'lucid:open' });
    await p6.waitForTimeout(500);
    const got = await p6.evaluate(() => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      const body = root.querySelector('.lucid-body');
      const order = [...body.querySelectorAll('img, p')].map((el) => el.tagName === 'IMG'
        ? (el.getAttribute('src') ?? '').split('/').pop()
        : (el.textContent.match(/^Paragraph (\d+)/)?.[1] ? 'p' + el.textContent.match(/^Paragraph (\d+)/)[1] : null)).filter(Boolean);
      return {
        order,
        captions: [...body.querySelectorAll('figcaption')].map((f) => f.textContent),
        meta: root.querySelector('.lucid-meta')?.textContent ?? '',
        stats: root.querySelector('.lucid-stats')?.textContent ?? '',
        loaded: [...body.querySelectorAll('img')].every((i) => i.complete),
        lang: root.querySelector('.lucid-article').lang,
      };
    });
    const imgs = got.order.filter((x) => x.endsWith('.svg'));
    const want = ['hero.svg', 'diagram1.svg', 'diagram2.svg', 'lazy-diagram.svg', 'pic.svg'];
    const junk = ['avatar.svg', 'pixel.svg', 'ad.svg', 'icon.svg'];
    check(opened.ok && want.every((w) => imgs.includes(w)), `reading view keeps the article's images, diagrams, lazy and <picture> images (${imgs.join(', ')})`);
    check(got.lang === 'en', `reading view keeps the page language for screen readers and hyphenation (${got.lang})`);
    check(!junk.some((j) => imgs.includes(j)), `ads, avatars, icons and tracking pixels are left out (${imgs.join(', ')})`);
    const at = (x) => got.order.indexOf(x);
    check(at('hero.svg') < at('p1') && at('p2') < at('diagram1.svg') && at('diagram1.svg') < at('diagram2.svg') && at('diagram2.svg') < at('p3') && at('p4') < at('lazy-diagram.svg') && at('lazy-diagram.svg') < at('p5'),
      `images stay where they were in the text (${got.order.join(' ')})`);
    check(got.captions.includes('The lead image caption.'), `figure captions are kept (${got.captions.join(' | ')})`);
    check(/By Jane Writer/.test(got.meta) && /Example Science/.test(got.meta) && /2026/.test(got.meta), `info line shows author, site and date (${got.meta})`);
    check(/^\d+ min read$/.test(got.stats.trim()), `info line shows just the reading time, no word or image count (${got.stats})`);
    await p6.screenshot({ path: 'test-results/reader-images.png' });
    await p6.evaluate(() => {
      const sc = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller');
      sc.scrollTop = (sc.scrollHeight - sc.clientHeight) / 2;
    });
    await p6.waitForTimeout(300);
    const left = await p6.evaluate(() => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      return [root.querySelector('.lucid-time').textContent, root.querySelector('.lucid-map-pct').textContent];
    });
    check(/min left|Finished/.test(left[0]) && /min left/.test(left[1]), `reading time counts down as you read (${left.join(' / ')})`);
    await p6.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-body img[src$="diagram1.svg"]').click());
    const box = await p6.evaluate(() => !!document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-lightbox img'));
    await p6.keyboard.press('Escape');
    await p6.waitForTimeout(300); // fades out
    const after = await p6.evaluate(() => ({ box: !!document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-lightbox'), reader: !!document.getElementById('lucid-reader-host') }));
    check(box && !after.box && after.reader, 'clicking an image shows it full size; Esc closes just that');
    await p6.close();
  }

  // --- Where you paused, on the page itself (outside reading view) ---
  {
    const purl = url + 'article.html';
    const injectInto = (pageUrl) => sw.evaluate(async (pageUrl) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === pageUrl);
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    }, pageUrl);
    const p4 = await ctx.newPage();
    await p4.setViewportSize({ width: 1100, height: 700 });
    await p4.goto(purl);
    await injectInto(purl);
    const target = await p4.evaluate(() => {
      const ps = [...document.querySelectorAll('article p, main p, p')].filter((p) => p.textContent.trim().length > 40);
      const p = ps[Math.floor(ps.length * 0.3)];
      window.scrollTo(0, p.getBoundingClientRect().top + scrollY - 80);
      return p.textContent.replace(/\s+/g, ' ').trim().slice(0, 80);
    });
    await p4.waitForTimeout(1200);
    const saved = await sw.evaluate(async (k) => (await chrome.storage.local.get('positions')).positions?.[k], purl);
    check(saved?.text === target && saved.block === -1 && saved.pct >= 10 && saved.pct <= 90, `scrolling the page itself remembers the paragraph (${saved?.pct}%, "${saved?.text?.slice(0, 30)}")`);
    await p4.close();

    const p5 = await ctx.newPage();
    await p5.setViewportSize({ width: 1100, height: 700 });
    await p5.goto(purl);
    await injectInto(purl);
    await p5.waitForTimeout(1000);
    const prompt = await p5.evaluate(() => {
      const host = document.getElementById('lucid-pause-host');
      const h1 = document.querySelector('h1');
      return {
        text: host?.shadowRoot.textContent.replace(/\s+/g, ' ').replace(/^.*?(Pick)/, '$1') ?? '',
        aboveHeadline: host?.nextElementSibling === h1, position: host ? getComputedStyle(host).position : '',
      };
    });
    check(/^Pick up where you left off\?\s*“.+”\s*Jump to it$/.test(prompt.text) && prompt.aboveHeadline && prompt.position === 'static',
      `coming back shows "Pick up where you left off?" inline above the headline (${JSON.stringify(prompt)})`);
    await p5.screenshot({ path: 'test-results/pause-prompt.png' });
    await p5.evaluate(() => document.getElementById('lucid-pause-host').shadowRoot.querySelector('.lucid-resume-go').click());
    await p5.waitForTimeout(1200);
    const landed = await p5.evaluate((t) => {
      const p = [...document.querySelectorAll('p')].find((x) => x.textContent.replace(/\s+/g, ' ').trim().startsWith(t.slice(0, 40)));
      const r = p.getBoundingClientRect();
      return { top: Math.round(r.top), anim: p.getAnimations().length, prompt: !!document.getElementById('lucid-pause-host') };
    }, target);
    check(landed.top > 0 && landed.top < 250 && landed.anim > 0 && !landed.prompt, `"Jump to it" scrolls to the paragraph and tints it (${JSON.stringify(landed)})`);
    // Reading view offers the same spot, and "Jump to it" lands on it.
    await p5.evaluate(() => window.scrollTo(0, 0));
    const opened = await sendTo(purl, { type: 'lucid:open' });
    await p5.waitForTimeout(600);
    await p5.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-resume-go')?.click());
    await p5.waitForTimeout(400);
    const inReader = await p5.evaluate((t) => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      const m = [...root.querySelectorAll('.lucid-body p')].find((x) => x.textContent.replace(/\s+/g, ' ').trim().startsWith(t.slice(0, 40)));
      return { top: m && Math.round(m.getBoundingClientRect().top) };
    }, target);
    check(opened.ok && inReader.top > -40 && inReader.top < 300, `reading view offers the spot you left on the page, and jumps there (${JSON.stringify(inReader)})`);
    await p5.close();
  }

  // --- The popup, pointed at an article tab (every state: tests/popup-shots.mjs) ---
  {
    const curl = url + 'article.html';
    const pc = await ctx.newPage();
    await pc.goto(curl);
    const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).filter((t) => t.url === u).pop().id, curl);
    await pc.waitForTimeout(300);
    const ccErrors = [];
    const openPopup = async () => {
      const p = await ctx.newPage();
      p.on('pageerror', (e) => ccErrors.push(e.message));
      await p.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html?tab=${tabId}`);
      await p.waitForTimeout(500);
      return p;
    };
    let cc = await openPopup();
    const pv = await cc.evaluate(() => ({ reader: document.getElementById('reader').getAttribute('aria-pressed') === 'true', toolbar: document.getElementById('toolbar').getAttribute('aria-pressed') === 'true', desc: document.getElementById('reader-desc').textContent }));
    check(!pv.reader && pv.toolbar && /A clean, distraction-free reading space/.test(pv.desc), `popup: Reader View card with its description; toolbar on (as this run set it) (${JSON.stringify(pv)})`);
    await cc.click('#reader');
    for (let k = 0; k < 6 && !(await pc.evaluate(() => !!document.getElementById('lucid-reader-host'))); k++) await pc.waitForTimeout(300);
    const on = await pc.evaluate(() => !!document.getElementById('lucid-reader-host'));
    await cc.click('#reader');
    for (let k = 0; k < 6 && (await pc.evaluate(() => !!document.getElementById('lucid-reader-host'))); k++) await pc.waitForTimeout(300);
    const back = await pc.evaluate(() => ({ reader: !!document.getElementById('lucid-reader-host'), dock: !!document.getElementById('lucid-dock-host') }));
    check(on && !back.reader && back.dock, `the switch opens Reader View and closes it, and the toolbar comes back (${JSON.stringify(back)})`);
    await cc.close();

    // Dock settings are gone from Settings: an old saved dock layout no longer hides tools.
    const so = await ctx.newPage();
    so.on('pageerror', (e) => ccErrors.push(e.message));
    await so.goto(`chrome-extension://${new URL(sw.url()).host}/options.html`);
    await so.waitForTimeout(400);
    const noDockUi = await so.evaluate(() => !document.getElementById('tools') && !document.querySelector('[data-pane="dock"]'));
    await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.dock = { order: ['panel', 'read', 'listen', 'ruler'], hidden: ['listen'] }; await chrome.storage.local.set({ settings }); });
    await pc.waitForTimeout(300);
    const dockItems = await pc.evaluate(() => [...document.getElementById('lucid-dock-host').shadowRoot.querySelectorAll('.items [data-dock]')].map((b) => b.dataset.dock).join(','));
    check(noDockUi && dockItems === 'read,listen,ruler,panel,settings,hide', `Settings has no dock section, and the dock shows every tool in order (${dockItems})`);
    await so.close();
    cc = await openPopup();
    check(ccErrors.length === 0, `popup and settings have no errors ${ccErrors.join('; ')}`);

    // Each tool's own settings: the small arrow opens a mini panel.
    const dockEval = (fn, arg) => pc.evaluate(fn, arg);
    await dockEval(() => {
      const r = document.getElementById('lucid-dock-host').shadowRoot;
      r.querySelector('.dot').click(); // expand
    });
    await pc.waitForTimeout(400);
    const rc = await dockEval(() => {
      const r = document.getElementById('lucid-dock-host').shadowRoot;
      const ev = new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true });
      r.querySelector('[data-dock="ruler"]').dispatchEvent(ev);
      const arrows = [...r.querySelectorAll('[data-more]')].map((m) => [m.dataset.more, getComputedStyle(m).opacity]);
      return { browserMenu: !ev.defaultPrevented, mini: !r.querySelector('.menu.mini:not([hidden])'), arrows };
    });
    check(rc.browserMenu && rc.mini && rc.arrows.some(([k]) => k === 'ruler') && !rc.arrows.some(([k]) => k === 'listen') && rc.arrows.every(([, o]) => o === '1'),
      `right-click leaves the browser's menu alone; each tool with settings shows its arrow; Read aloud has none (its player bar has the controls) (${JSON.stringify(rc)})`);
    await pc.bringToFront(); // rows and the guide move in frames, which a tab behind another doesn't draw
    // Old saved settings map onto the two styles: dimming → Focus window, the rest → Tinted line.
    await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.ruler = { style: 'word', mode: 'follow', height: 56, position: 50, dim: true, color: 'none', opacity: 70, wordWidth: 180, wordHeight: 26 }; await chrome.storage.local.set({ settings }); });
    await pc.waitForTimeout(200);
    await dockEval(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-more="ruler"]').click());
    await pc.waitForTimeout(150);
    const miniRows = () => dockEval(() => {
      const m = document.getElementById('lucid-dock-host').shadowRoot.querySelector('.menu');
      return { shown: !m.hidden && m.classList.contains('mini'), title: m.querySelector('#lucid-guide-title, .title')?.textContent, rows: [...m.querySelectorAll('.row:not([hidden]) > span:first-child')].map((x) => x.textContent),
        styles: [...m.querySelectorAll('.seg label')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')), more: m.querySelector('.guide-more')?.textContent };
    });
    const mini1 = await miniRows();
    check(mini1.shown && mini1.title === 'Reading guide' && mini1.rows.join(',') === 'Show guide,Width,Height,Dimming,Follow cursor' && mini1.styles.join(',') === 'Tinted line,Focus window*' && !mini1.more,
      `the Reading guide panel shows every option upfront; an old dimmed word pill becomes the Focus window (its width kept), no color row (${JSON.stringify(mini1)})`);
    const menuEval = (fn, arg) => dockEval(fn, arg);
    // Sliders move with the keyboard, the way a person without a mouse would.
    const slide = (label, v) => menuEval(async ([label, v]) => {
      const t = document.getElementById('lucid-dock-host').shadowRoot.querySelector(`.menu [role=slider][aria-label="${label}"]`);
      t.focus();
      for (let i = 0; i < 400 && Number(t.getAttribute('aria-valuenow')) !== v; i++) {
        t.dispatchEvent(new KeyboardEvent('keydown', { key: Number(t.getAttribute('aria-valuenow')) < v ? 'ArrowRight' : 'ArrowLeft', bubbles: true }));
        await new Promise((r) => setTimeout(r, 0));
      }
    }, [label, v]);
    const toggle = (label) => menuEval((label) => {
      const rows = [...document.getElementById('lucid-dock-host').shadowRoot.querySelectorAll('.menu label.row')];
      const name = label === 'Reading guide on' ? 'Show guide' : label;
      rows.find((r) => r.querySelector('span')?.textContent === name).querySelector('input[role=switch]').click();
    }, label);
    const savedRuler = () => sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.ruler);
    const bandNow = () => pc.evaluate(() => {
      const b = document.getElementById('lucid-ruler-host')?.shadowRoot.querySelector('.band');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { bg: b.style.background, dim: b.classList.contains('dim'), w: Math.round(r.width), h: Math.round(r.height), dimDepth: b.style.getPropertyValue('--dim') };
    });
    await toggle('Reading guide on');
    await pc.waitForTimeout(200);
    const b3 = await bandNow();
    const blend = await pc.evaluate(() => document.getElementById('lucid-ruler-host').style.mixBlendMode);
    check(b3.dim && /255, 255, 255, 0\.06/.test(b3.bg) && Number(b3.dimDepth) >= 0.75 && b3.w === 180 && blend === 'normal',
      `Focus window: a lit area (the old 180px word window), the rest dimmed heavily (${JSON.stringify(b3)})`);
    await toggle('Follow cursor');
    await pc.waitForTimeout(300);
    await slide('Height', 96);
    await pc.waitForTimeout(300);
    const ruler = await savedRuler();
    const posRow = (await miniRows()).rows.includes('Position');
    check(ruler.mode === 'fixed' && ruler.focusHeight === 96 && ruler.lineHeight === 56 && posRow, `follow cursor off adds Position; the Focus window's own height changes (${JSON.stringify(ruler)})`);
    const pickMode = (v) => dockEval((v) => document.getElementById('lucid-dock-host').shadowRoot.querySelector(`.menu .seg input[value="${v}"]`).click(), v);
    await pickMode('ruler');
    await pc.waitForTimeout(400);
    const rulerMore = await miniRows();
    await dockEval(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.menu .swatches input[value="pink"]').click());
    await pc.waitForTimeout(300);
    await slide('Tint strength', 30);
    await pc.waitForTimeout(300);
    const r2 = await savedRuler();
    const b2 = await bandNow();
    check(r2.style === 'ruler' && r2.color === 'pink' && r2.opacity === 30 && /255, 150, 200, 0\.3/.test(b2?.bg ?? '') && !b2.dim && rulerMore.rows.includes('Color') && rulerMore.rows.includes('Tint strength') && !rulerMore.rows.includes('Dimming'),
      `Tinted line: a picked color, and Tint strength (${r2.color}, ${r2.opacity}%, ${b2?.bg})`);
    // Each mode keeps its own width; the widest is Full, edge to edge.
    await slide('Width', 200);
    await pc.waitForTimeout(400);
    const bw = await bandNow();
    await pickMode('focus');
    await pc.waitForTimeout(400);
    const bwd = await bandNow();
    const rw = await savedRuler();
    check(rw.lineWidth === 200 && rw.focusWidth === 180 && bw.w === 200 && !bw.dim && bwd.dim && bwd.w === 180 && bwd.h === 96,
      `each mode remembers its own size (${JSON.stringify({ bw, bwd, line: rw.lineWidth, focus: rw.focusWidth })})`);
    await pickMode('ruler');
    await pc.waitForTimeout(400);
    await slide('Width', 1000);
    await pc.waitForTimeout(300);
    const bl = await bandNow();
    const widest = await dockEval(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.menu [data-ctl="lg-width"]').parentElement.querySelector('output').textContent);
    check(bl.w > 1000 && widest === 'Full', `the widest setting is Full: edge to edge (${bl.w}, ${widest})`);
    // Any color: the rainbow swatch opens a picker; a typed code tints the line and is remembered.
    const anyState = () => dockEval(() => { const r = document.getElementById('lucid-dock-host').shadowRoot; const a = r.querySelector('.menu .cp-any'); return { open: !r.querySelector('.menu .g-pick').hidden, on: a.getAttribute('aria-pressed'), tint: r.querySelector('.menu .swatches input:checked')?.value ?? null }; });
    await dockEval(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.menu .cp-any').click());
    await pc.waitForTimeout(400);
    const any1 = await anyState();
    await dockEval(() => { const c = document.getElementById('lucid-dock-host').shadowRoot.querySelector('.menu .cp-code'); c.value = 'FF8800'; c.dispatchEvent(new Event('input', { bubbles: true })); });
    await pc.waitForTimeout(300);
    const anyBand = await bandNow(), anySaved = await savedRuler();
    await dockEval(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.menu .swatches input[value="green"]').click());
    await pc.waitForTimeout(400);
    const any2 = await anyState(), anySaved2 = await savedRuler();
    check(any1.open && any1.on === 'true' && any1.tint === null && /255, 136, 0/.test(anyBand.bg) && anySaved.color === '#ff8800' && !any2.open && any2.on === 'false' && any2.tint === 'green' && anySaved2.color === 'green' && anySaved2.customColor === '#ff8800',
      `any color: a picker opens, its code tints the line, and a ready-made tint closes it (${JSON.stringify({ any1, any2, bg: anyBand.bg, saved: anySaved2.customColor })})`);
    await pc.screenshot({ path: 'test-results/reading-guide.png' });
    await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.ruler = { ...settings.ruler, style: 'ruler', mode: 'follow', opacity: 55, color: 'yellow' }; await chrome.storage.local.set({ settings }); });
    await dockEval(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="ruler"]').click());
    await pc.waitForTimeout(150);

    // Read aloud works on the page itself, from the dock (no reading view).
    await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.dock.hidden = []; await chrome.storage.local.set({ settings }); });
    await pc.waitForTimeout(300);
    await dockEval(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="listen"]').click());
    await pc.waitForTimeout(600);
    const pageListen = await pc.evaluate(() => ({
      reader: !!document.getElementById('lucid-reader-host'),
      toast: !!document.getElementById('lucid-page-tools-host')?.shadowRoot.querySelector('.lucid-speaking'),
      reading: document.querySelector('[data-lucid-reading]')?.textContent.slice(0, 20) ?? null,
      btn: document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="listen"]').getAttribute('aria-label'),
    }));
    check(!pageListen.reader && pageListen.toast && pageListen.reading && /reading aloud/i.test(pageListen.btn), `Listen reads the article aloud on the page itself (${JSON.stringify(pageListen)})`);
    await pc.keyboard.press('Escape');
    await pc.evaluate(() => document.getElementById('lucid-page-tools-host')?.shadowRoot.querySelector('.lucid-speaking [data-act="stop"], .lucid-speaking .lucid-x')?.click());
    await pc.waitForTimeout(200);

    // The header's sun opens Appearance just below the header; it works on a real page too.
    await dockEval(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="read"]').click());
    await pc.waitForTimeout(700);
    await dockEval(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="aa"]').click());
    await pc.waitForTimeout(250);
    const rp = (fn) => pc.evaluate(fn);
    const fullText = await rp(() => {
      const p = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-appearance');
      const pr = p.getBoundingClientRect();
      const dr = document.getElementById('lucid-dock-host').shadowRoot.querySelector('.dock').getBoundingClientRect();
      return { open: !p.hidden, below: pr.top >= dr.bottom - 2, right: Math.round(innerWidth - pr.right), themes: p.querySelectorAll('[data-theme-choice]').length, noMini: !document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-more="aa"]') };
    });
    check(fullText.open && fullText.below && fullText.themes === 9 && fullText.noMini, `the sun opens Appearance below the header (${JSON.stringify(fullText)})`);
    const size0 = await rp(() => getComputedStyle(document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-body p')).fontSize);
    await rp(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-appearance [data-step="size+"]').click());
    await rp(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-appearance [data-theme-choice="dark"]').click());
    await pc.waitForTimeout(200);
    const after = await rp(() => {
      const root = document.getElementById('lucid-reader-host').shadowRoot;
      const dr = document.getElementById('lucid-dock-host').shadowRoot;
      return { size: getComputedStyle(root.querySelector('.lucid-body p')).fontSize, theme: root.querySelector('.lucid-scroller').dataset.theme, header: getComputedStyle(dr.querySelector('.dock'), '::before').backgroundColor,
        gear: getComputedStyle(dr.querySelector('[data-dock="settings"]')).backgroundColor, gearFg: getComputedStyle(dr.querySelector('[data-dock="settings"]')).color };
    });
    check(parseFloat(after.size) > parseFloat(size0) && after.theme === 'dark' && after.header === 'rgb(31, 33, 37)' && after.gear === 'rgb(255, 255, 255)' && after.gearFg === 'rgb(30, 41, 59)', `size and theme change live; the header bar matches the page but its tools keep their own colors (${size0} -> ${JSON.stringify(after)})`);
    await pc.screenshot({ path: 'test-results/reader-header-night.png' });
    await rp(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-appearance [data-theme-choice="default"]').click());
    await rp(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-appearance [data-k="size-reset"]').click());
    await dockEval(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="aa"]').click());
    await pc.waitForTimeout(150);

    // Read-aloud speed in the header's pill: steps through the speeds, saved for read aloud.
    for (let i = 0; i < 8; i++) {
      const cur = await dockEval(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.player .rate').textContent);
      if (cur === '1.5x') break;
      await dockEval(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.player .rate').click());
      await pc.waitForTimeout(120);
    }
    await pc.waitForTimeout(200);
    const rate = await sw.evaluate(async () => (await chrome.storage.local.get('voice')).voice?.rate);
    const noListenMini = await dockEval(() => !document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-more="listen"]'));
    check(rate === 1.5 && noListenMini, `the header's speed button sets the reading speed (${rate})`);
    await pc.screenshot({ path: 'test-results/dock-mini.png' });
    await cc.screenshot({ path: 'test-results/popup.png', fullPage: true });
    await cc.close();
    await pc.close();
  }
} finally {
  await ctx.close();
  server.close();
}
process.exit(failed ? 1 : 0);
