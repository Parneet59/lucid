// Site access: Add a site, a site that lost Chrome's permission, and home pages left alone (user, 2026-12-24).
// Chrome's own permission prompt can't be clicked here, so chrome.permissions is stood in for on the Settings page.
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/site-access'; mkdirSync(out, { recursive: true });
let failed = 0;
const check = (c, t) => { console.log(`${c ? 'PASS' : 'FAIL'} ${t}`); if (!c) failed++; };
const js = (await build({ entryPoints: ['src/shared/autoopen.ts'], bundle: true, format: 'esm', write: false })).outputFiles[0].text;
globalThis.chrome = { storage: { onChanged: { addListener() {} } } };
const iife = (await build({ entryPoints: ['src/shared/autoopen.ts'], bundle: true, format: 'iife', globalName: 'Lucid', write: false })).outputFiles[0].text;
const { autoOpenRule, isHomePage, siteHosts } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const home = (u) => isHomePage(new URL(u, 'https://x.com'));
const homes = ['/', '/index.html', '/en', '/en-us/', '/en/index.php', '/?utm_source=a'], arts = ['/wiki/Bridge', '/2026/12/story', '/?p=12', '/about', '/en/story', '/news'];
check(homes.every(home) && !arts.some(home), `home pages told from articles (${homes.filter((u) => !home(u))}|${arts.filter(home)})`);
check(['nytimes.com', 'www.nytimes.com', 'bbc.co.uk', 'en.wikipedia.org', 'localhost', '127.0.0.1'].map((h) => siteHosts(h).length).join() === '2,2,2,1,1,1', 'a site and its www. count as one, other subdomains on their own');
const rule = (host, ...listed) => autoOpenRule(Object.fromEntries(listed.map((h) => [h, { autoOpen: true }])), host) ?? '-';
check([rule('a.substack.com', '*.substack.com'), rule('substack.com', '*.substack.com'), rule('www.bbc.com', 'bbc.com'), rule('notsubstack.com', '*.substack.com'), rule('de.wikipedia.org', 'en.wikipedia.org')].join() === '*.substack.com,*.substack.com,bbc.com,-,-', '"All of Substack" takes in every blog there, and nothing else');
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1100, height: 800 }, args: [`--disable-extensions-except=${path.resolve('dist')}`, `--load-extension=${path.resolve('dist')}`] });
ctx.setDefaultTimeout(5000);
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const o = await ctx.newPage(); const errors = []; o.on('pageerror', (e) => errors.push(String(e)));
  await o.addInitScript(() => {
    window.granted = new Set(JSON.parse(localStorage.granted ?? '[]')); window.answer = true; window.asked = [];
    const P = chrome.permissions;
    P.contains = async ({ origins }) => origins.every((x) => granted.has(x));
    P.request = async ({ origins }) => { asked.push(origins); if (answer === 'throw') throw new Error('no prompt here'); if (answer) origins.forEach((x) => granted.add(x)); return answer; };
  });
  await o.goto(`${sw.url().replace('background.js', 'options.html')}?pane=sites`); await o.waitForTimeout(1200);
  await o.screenshot({ path: `${out}/empty.png` });
  const rows = () => o.locator('#s-auto li').evaluateAll((l) => l.map((x) => x.textContent));
  const msg = () => o.textContent('#s-status');
  const add = async (t) => { if (await o.isVisible('#s-add')) await o.click('#s-add'); await o.fill('#s-add-host', t); await o.keyboard.press('Enter'); await o.waitForTimeout(250); };
  await o.click('#s-add'); check(await o.evaluate(() => document.activeElement.id) === 's-add-host', 'Add a site opens a field with the cursor in it');
  await o.screenshot({ path: `${out}/adding.png` });
  await o.keyboard.press('Escape'); check(await o.isVisible('#s-add') && await o.evaluate(() => document.activeElement.id) === 's-add', 'Esc puts it away');
  const bad = []; for (const t of ['', 'hello', 'two words.com', 'chrome://settings', 'file:///a.b']) { await add(t); bad.push(/Enter a site/.test(await msg()) && await o.getAttribute('#s-add-host', 'aria-invalid') === 'true'); }
  await add('chromewebstore.google.com'); bad.push(/doesn't let/.test(await msg()));
  check(bad.every(Boolean) && (await o.evaluate(() => asked.length)) === 0, `what isn't a site is refused, without asking Chrome (${bad})`);
  await add('https://www.NYTimes.com/2026/12/24/world/story.html?x=1');
  check((await rows()).join().startsWith('www.nytimes.com') && (await o.evaluate(() => asked[0].join())) === '*://www.nytimes.com/*,*://nytimes.com/*' && /will open/.test(await msg()) && await o.isVisible('#s-add'), `a pasted address adds its site (${await rows()}; ${await msg()})`);
  await add('nytimes.com'); check(/already/.test(await msg()) && (await rows()).length === 1, 'nytimes.com is the same site');
  await o.click('#s-add-cancel');
  await o.evaluate(() => { answer = false; }); await add('bbc.co.uk'); const no = await msg();
  check((await rows()).length === 1 && /didn't give permission/.test(no) && await o.inputValue('#s-add-host') === 'bbc.co.uk', `declined: nothing is added and the text stays (${no})`);
  await o.evaluate(() => { answer = 'throw'; }); const [t] = await Promise.all([ctx.waitForEvent('page'), add('bbc.co.uk')]); await t.waitForTimeout(1200);
  check(/pane=sites&add=bbc\.co\.uk/.test(t.url()) && await t.inputValue('#s-add-host') === 'bbc.co.uk', "where Chrome can't ask, a full tab opens with the site filled in"); await t.close();
  await o.evaluate(() => { answer = true; }); await add('bbc.co.uk'); await add('en.wikipedia.org');
  // Wikipedia, Substack, Medium and WordPress.com give each language or blog its own address
  await add('wikipedia.org');
  check((await rows()).join('|').includes('wikipedia.orgEvery language') && !(await rows()).join().includes('en.wikipedia') && (await o.evaluate(() => asked.at(-1).join())) === '*://*.wikipedia.org/*', `wikipedia.org means every language, and takes over from the narrower one (${(await rows()).join('|')})`);
  await add('de.wikipedia.org'); check(/already/.test(await msg()), 'one of them is already covered'); await o.keyboard.press('Escape');
  check(!/Suggest/i.test(await o.textContent('#pane-sites')), 'no suggestions (user, 2026-12-24)');
  // Which pages open by themselves, in the page's own words
  const w = await ctx.newPage(); await w.evaluate(`globalThis.chrome ??= {}; chrome.storage ??= { onChanged: { addListener() {} } }; ${iife}; globalThis.Lucid = Lucid`);
  const list = (path, body, head = '') => w.evaluate(([p, b, h]) => { const d = new DOMParser().parseFromString(`<head>${h}</head>${b}`, 'text/html'); const u = new URL(p, 'https://x.com'); return Lucid.isListPage(d, u); }, [path, body, head]);
  const art = '<meta property="og:type" content="article">', site = '<meta property="og:type" content="website">', wiki = (c) => `<body class="mediawiki ${c}"><a class="mw-logo" href="https://x.com/wiki/Main_Page">`;
  const lists = [['/news', '', site], ['/international', ''], ['/tag/writing', '', site], ['/news/world', '', site], ['/@name', '', '<meta property="og:type" content="profile">'], ['/wiki/Talk:Bridge', wiki('ns-1 action-view')], ['/wiki/Main_Page', wiki('ns-0 action-view')], ['/wiki/Bridge', wiki('ns-0 action-edit')]];
  const pages = [['/news', '', art], ['/wiki/Bridge', wiki('ns-0 action-view'), site], ['/entries/consciousness/', ''], ['/much-better-awful-can-be-better', ''], ['/news/articles/c123', '', site], ['/essay.html', '']];
  const wrong = []; for (const x of lists) if (!(await list(...x))) wrong.push(x[0]); for (const x of pages) if (await list(...x)) wrong.push(`!${x[0]}`);
  check(!wrong.length, `section, tag, profile, talk and main pages are skipped; articles aren't (${wrong})`); await w.close();
  // Permission taken away in Chrome
  await o.evaluate(() => { granted.delete('*://www.nytimes.com/*'); granted.delete('*://nytimes.com/*'); localStorage.granted = JSON.stringify([...granted]); }); await o.reload(); await o.waitForTimeout(1200);
  const lost = await o.locator('#s-auto .lost').count();
  await o.screenshot({ path: `${out}/lost.png` });
  await o.emulateMedia({ colorScheme: 'dark' }); await o.screenshot({ path: `${out}/lost-dark.png` }); await o.emulateMedia({ colorScheme: 'light' });
  await o.click('[aria-label="Allow www.nytimes.com"]'); await o.waitForTimeout(300);
  check(lost === 1 && await o.locator('#s-auto .lost').count() === 0 && /again/.test(await msg()), `a site without permission says so, and Allow brings it back (${lost})`);
  await o.setViewportSize({ width: 390, height: 760 }); await o.click('#s-add'); await o.waitForTimeout(200); await o.screenshot({ path: `${out}/narrow.png` });
  check(await o.evaluate(() => { const p = document.getElementById('pane-sites'); return p.scrollWidth <= p.clientWidth; }), 'fits a narrow window'); await o.keyboard.press('Escape');
  await o.click('[aria-label="Remove www.nytimes.com"]'); await o.waitForTimeout(300);
  const rules = await sw.evaluate(async () => Object.keys((await chrome.storage.local.get('settings')).settings.siteRules).sort().join());
  check(rules === '*.wikipedia.org,bbc.co.uk' && (await rows()).length === 2, `Remove takes it off the list (${rules})`);
  check(errors.length === 0, `no errors (${errors.join(' | ')})`);
} catch (e) { check(false, String(e)); }
await ctx.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
