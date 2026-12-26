// Read aloud with Voice highlighting → Sentence: each sentence is highlighted on its own, also where
// citation markers follow the full stop (Wikipedia's "correct.[1] Automation…"), in Reader View and on the page.
// Usage: node scripts/build.mjs && node tests/sentence-check.mjs
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const EXPECTED = [
  'Automation bias is the propensity for humans to favor suggestions from automated decision-making systems and to ignore contradictory information made without automation, even if it is correct.[1]',
  'Automation bias stems from the social psychology literature that found a bias in human-human interaction that showed that people assign more positive evaluations to decisions made by humans than to a neutral object.[2][note 1]',
  'The same type of positivity bias has been found for human-automation interaction,[3] where the automated decisions are rated more positively than neutral.[4]',
  'The error rate rose by 3.5 points in one study, e.g. when the operators were tired.',
  'Was that expected?',
  '"Yes," the authors wrote.[5]: 12–14',
  'They repeated the study later.[citation needed]',
  'It gave the same result.',
  'Automation is not the same as accuracy.',
  'People still have to check the answer.',
];
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(readFileSync('tests/fixtures/citations.html')); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
await sw.evaluate(() => chrome.storage.local.set({ voice: { voice: '', rate: 1, highlight: 'sentence' } }));
for (const mode of ['reader', 'page']) {
  const page = await ctx.newPage(); await page.goto(url);
  const send = (msg) => sw.evaluate(async ([u, msg]) => { const [tab] = await chrome.tabs.query({ active: true, url: u + '*' }); return chrome.tabs.sendMessage(tab.id, msg); }, [url, msg]);
  // A voice that reports every word, 25 ms apart, stubbed in the content script's world.
  await sw.evaluate(async (u) => {
    const [tab] = await chrome.tabs.query({ active: true, url: u + '*' });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
      speechSynthesis.cancel = () => {};
      speechSynthesis.speak = async (u) => {
        const wait = () => new Promise((r) => setTimeout(r, 25));
        await wait(); u.onstart?.();
        for (const w of u.text.matchAll(/\S+/g)) { u.onboundary?.({ name: 'word', charIndex: w.index, charLength: w[0].length }); await wait(); }
        u.onend?.();
      };
    } });
  }, url);
  await send(mode === 'reader' ? { type: 'lucid:open' } : { type: 'lucid:dock', on: true });
  await page.waitForTimeout(800);
  await page.evaluate((sel) => document.getElementById('lucid-dock-host').shadowRoot.querySelector(sel).click(), mode === 'reader' ? '.player [data-dock="listen-toggle"]' : '[data-dock="listen"]');
  const seen = await page.evaluate(async (last) => {
    const out = []; const end = Date.now() + 15000;
    while (Date.now() < end && out.at(-1) !== last) {
      const s = [...(CSS.highlights.get('lucid-sentence') ?? [])][0]?.toString().replace(/\s+/g, ' ').trim();
      if (s && out.at(-1) !== s) out.push(s);
      await new Promise((r) => setTimeout(r, 8));
    }
    return out;
  }, EXPECTED.at(-1));
  const got = seen.filter((s) => s !== 'Automation bias'); // the title
  const ok = JSON.stringify(got) === JSON.stringify(EXPECTED);
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${mode}: each sentence is highlighted on its own, with its citation markers`);
  if (!ok) { console.log(got.map((s) => `  - ${s}`).join('\n')); process.exitCode = 1; }
  await page.close();
}
await ctx.close(); server.close();
