// AI answer speed: what Lucid itself adds, and what it sends.
// Usage: node tests/speed-bench.mjs [label]   (after `npm run build`)
// The AI service is simulated (it answers instantly), so the numbers are Lucid's own
// part of the wait: selection to request sent, request to first word on screen, the
// size of what is sent, and a repeat of the same question.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const label = process.argv[2] ?? 'run';
const dist = mkdtempSync(path.join(tmpdir(), 'lb-'));
cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json')));
m.host_permissions = ['<all_urls>']; m.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lbp-')), {
  channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
const reqs = [];
await ctx.route('https://api.anthropic.com/**', async (route) => {
  if (route.request().method() !== 'POST') return route.fulfill({ status: 200, body: '' });
  const body = JSON.parse(route.request().postData() ?? '{}');
  reqs.push({ at: Date.now(), body });
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body:
    ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } })
    + ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
    + ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'Answer word one.' } })
    + ev('content_block_stop', { index: 0 }) + ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }) + ev('message_stop', {}) });
});
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'anthropic', apiKey: 'sk-ant-bench', model: 'claude-haiku-5-5' }, aiConfirmed: 'anthropic|claude-haiku-5-5|' }));
const page = await ctx.newPage();
await page.goto(url);
const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((x) => x.url === u).id, url);
await sw.evaluate(async (id) => { await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] }); await chrome.tabs.sendMessage(id, { type: 'lucid:open' }); }, tabId);
await page.waitForTimeout(1200);

async function once(para, key, len) {
  await page.evaluate(([para, len]) => { const root = document.getElementById('lucid-reader-host').shadowRoot; const p = root.querySelectorAll('.lucid-body p')[para]; p.scrollIntoView({ block: 'center' });
    const range = document.createRange(); range.setStart(p.firstChild, 0); range.setEnd(p.firstChild, len); const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); }, [para, len]);
  await page.waitForTimeout(400); // the reader reads the toolbar, then presses
  const n = reqs.length;
  const t0 = Date.now();
  await page.keyboard.press(key);
  let tReq = null; let tWord = null;
  for (let i = 0; i < 400; i++) {
    if (tReq === null && reqs.length > n) tReq = reqs[n].at - t0;
    if (await page.evaluate(() => /Answer word one/.test(document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card .lucid-explain-text')?.textContent ?? ''))) { tWord = Date.now() - t0; break; }
    await page.waitForTimeout(5);
  }
  const b = reqs[n]?.body;
  const sent = b ? JSON.stringify({ system: b.system, messages: b.messages }).length : 0;
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  return { tReq, tWord, sentChars: sent, maxTokens: b?.max_tokens, thinking: b?.thinking?.type ?? 'adaptive', effort: b?.output_config?.effort };
}

const rows = [];
for (let i = 0; i < 5; i++) rows.push(await once(2 + i, 'e', 60));
const repeat = await once(2, 'e', 60);
const med = (k) => rows.map((r) => r[k]).filter((x) => x !== null).sort((a, b) => a - b)[2];
console.log(JSON.stringify({ label, keyToRequestMs: med('tReq'), keyToFirstWordMs: med('tWord'), sentChars: med('sentChars'), maxTokens: rows[0].maxTokens, thinking: rows[0].thinking, effort: rows[0].effort,
  repeat: { keyToFirstWordMs: repeat.tWord, newRequest: repeat.tReq !== null } }, null, 1));
await ctx.close(); server.close();
