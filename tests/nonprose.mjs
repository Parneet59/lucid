// Reader View makes code, tables, line breaks and tabs ready to read (src/content/blocks.ts).
// Usage: node tests/nonprose.mjs [folder for a screenshot]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { const d = readFileSync('tests/fixtures/nonprose.html'); r.writeHead(200, { 'content-type': 'text/html' }); r.end(d); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1100, height: 900 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const page = await ctx.newPage(); await page.goto(url);
  const before = await page.evaluate(() => document.querySelector('main').innerHTML);
  await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); await chrome.tabs.sendMessage(t.id, { type: 'lucid:open' }); }, url);
  await page.waitForTimeout(900);
  const r = await page.evaluate(() => {
    const body = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-body');
    const align = (sel) => getComputedStyle(body.querySelector(sel)).textAlign;
    return {
      pres: [...body.querySelectorAll('pre')].map((p) => p.textContent),
      align: Object.fromEntries(['#f-code pre', '#f-code figcaption', '#f-table td', '#f-table td + td', '#f-table th', '#f-quote p', '#f-list li'].map((s) => [s, align(s)])),
      tabs: [...body.querySelectorAll('[data-lucid-tab]')].map((p) => p.textContent),
      note: [...body.querySelectorAll('[data-lucid-tab-note]')].map((p) => p.textContent).join('|'),
      opacity: body.querySelector('#ap1')?.getBoundingClientRect().height ?? 0,
      poem: body.querySelector('#poem').querySelectorAll('br').length,
      maths: body.querySelectorAll('math').length,
      tables: body.querySelectorAll('table').length,
    };
  });
  const has = (t) => r.pres.includes(t);
  check(['start', 'left'].includes(r.align['#f-code pre']), `captioned code isn't centered (${r.align['#f-code pre']})`);
  check(r.pres[0].includes('\n  <body') && r.pres[0].includes('\n      {children}'), 'captioned code keeps its indentation');
  check(['#f-code figcaption', '#f-table td', '#f-table th + th', '#f-quote p', '#f-list li'].filter((s) => r.align[s]).every((s) => r.align[s] === 'start'), 'captions, cells, quotes and lists in a figure start at the edge');
  check(r.align['#f-table td + td'] === 'end', 'number columns keep their right alignment');
  check(has('first = 1\n  second = 2\nthird = 3'), 'lines made by CSS get real line breaks (spans)');
  check(has('alpha = 1\n  beta = 2\ngamma = 3'), 'lines made by CSS get real line breaks (blocks)');
  check(has('const a = 1;\nif (a) {\n  run(a);\n}'), 'code that already had line breaks is unchanged');
  check(has('def hello():\n    print("hi")\n    return True') && r.tables === 1, 'line-number table becomes one code block; the real table stays a table');
  check(has('one()\n\n  three(3)'), 'line numbers inside lines are dropped and empty lines kept');
  check(has('npm install lucid'), 'the Copy button is left out');
  check(has('let x = {\n    deep: true,\n};'), 'a code block without <pre> becomes one');
  check(r.tabs.join('|') === 'No Animation|Opacity|All|npm|Bash|PowerShell|Python|Ruby', `every tab in the page is shown under its name (${r.tabs.join('|')})`);
  check(r.opacity > 20, "a hidden tab's content is visible");
  check(/^Not shown here: pnpm, yarn\./.test(r.note) && !r.note.includes('|'), 'tabs that load on click are named, once');
  check(r.poem === 1, 'line breaks kept by CSS stay');
  check(r.maths === 2, 'formulas stay');
  check(await page.evaluate((b) => document.querySelector('main').innerHTML === b, before), 'the original page is unchanged');
  if (process.argv[2]) { await page.setViewportSize({ width: 1100, height: 4800 }); await page.waitForTimeout(400); await page.screenshot({ path: path.join(process.argv[2], 'nonprose.png') }); }
} finally { await ctx.close(); server.close(); }
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
