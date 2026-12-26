// Walks every API-key state end to end and saves after shots.
// Usage: node tests/key-walk.mjs <outDir>   (run after `npm run build`)
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const out = process.argv[2] ?? 'test-results/keys';
mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lk-'));
cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json')));
m.host_permissions = ['<all_urls>']; m.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const server = http.createServer((q, r) => { try { r.end(readFileSync('tests/fixtures/' + (q.url === '/' ? 'article.html' : q.url.slice(1)))); } catch { r.writeHead(404); r.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lkp-')), {
  channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
const errors = [];
const seen = []; // every request that carried a key
const sse = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`;
await ctx.route('https://api.anthropic.com/**', async (route) => {
  seen.push({ host: 'anthropic', key: route.request().headers()['x-api-key'] });
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const body = ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } })
    + ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
    + ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'A calm answer from Claude.' } })
    + ev('content_block_stop', { index: 0 })
    + ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } })
    + ev('message_stop', {});
  await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body });
});
// A custom service that fails with its own (untrusted) words.
await ctx.route('https://llm.example.test/**', async (route) => {
  seen.push({ host: 'custom', key: route.request().headers().authorization });
  await route.fulfill({ status: 404, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { message: 'RAW-SERVER-TEXT model zzz does not exist' } }) });
});
await ctx.route('http://localhost:1234/**', async (route) => route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse('Local model answer.') }));

const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
const ext = `chrome-extension://${new URL(sw.url()).host}`;
const idbKey = (name) => sw.evaluate((n) => new Promise((res) => { const r = indexedDB.open('lucid-secrets'); r.onupgradeneeded = () => r.result.createObjectStore('keys'); r.onsuccess = () => { const g = r.result.transaction('keys').objectStore('keys').get(n); g.onsuccess = () => res(g.result ?? null); }; }), name);
const sessionAll = () => sw.evaluate(() => chrome.storage.session.get(null));
const localText = () => sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));

// 1. A key saved by the previous version moves out of storage.local on first use.
await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'anthropic', apiKey: 'sk-ant-legacy-1234', model: 'claude-haiku-5-5' }, ttsKeys: { openai: 'sk-voice-9876' }, aiConfirmed: 'anthropic|claude-haiku-5-5|' }));
const opts = await ctx.newPage();
opts.on('pageerror', (e) => errors.push(String(e)));
await opts.goto(`${ext}/options.html?pane=ai`); await opts.waitForTimeout(1500);
check(!/sk-ant-legacy|sk-voice|apiKey|ttsKeys/.test(await localText()), 'old keys moved out of storage.local');
check(await idbKey('ai') === 'sk-ant-legacy-1234' && await idbKey('tts:openai') === 'sk-voice-9876', 'old keys now in the extension-only store');
const hint = await opts.getAttribute('#key', 'placeholder');
check(await opts.inputValue('#key') === '' && hint === 'Saved key ••••1234', `Settings shows the saved AI key masked (${hint})`);
await opts.locator('#pane-ai').screenshot({ path: path.join(out, '01-settings-ai-saved-key.png') });

// 2. Test connection with the field left empty uses the saved key.
await opts.click('#test'); await opts.waitForTimeout(800);
check(/works/.test(await opts.textContent('#status')), `Test connection works with the saved key (${await opts.textContent('#status')})`);

// 3. Other OpenAI-compatible: http:// refused unless it's this computer.
const pick = (v) => opts.evaluate((v) => { const s = document.getElementById('provider'); s.value = v; s.dispatchEvent(new Event('change')); }, v);
await pick('custom');
await opts.fill('#base-url', 'http://llm.example.test/v1'); await opts.fill('#model-name', 'zzz'); await opts.fill('#key', 'k-custom-5555');
await opts.click('#save'); await opts.waitForTimeout(300);
const httpMsg = await opts.textContent('#status');
check(/https:\/\//.test(httpMsg), `remote http:// refused (${httpMsg})`);
await opts.locator('#pane-ai').screenshot({ path: path.join(out, '02-settings-custom-http-refused.png') });
await opts.fill('#base-url', 'http://localhost:1234/v1'); await opts.fill('#model-name', 'local');
await opts.click('#test'); await opts.waitForTimeout(800);
check(/works/.test(await opts.textContent('#status')), `http://localhost is allowed for a model on this computer (${await opts.textContent('#status')})`);

// 4. A service error: Settings → Test shows its words; pages never do.
await opts.fill('#base-url', 'https://llm.example.test/v1'); await opts.fill('#model-name', 'zzz');
await opts.click('#save'); await opts.waitForTimeout(400);
await opts.click('#test'); await opts.waitForTimeout(800);
const testMsg = await opts.textContent('#status');
check(/Model not found/.test(testMsg) && /RAW-SERVER-TEXT/.test(testMsg), `Settings → Test shows the service's own detail (${testMsg})`);
await opts.locator('#pane-ai').screenshot({ path: path.join(out, '03-settings-test-detail.png') });

const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url);
const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((x) => x.url === u).id, url);
const send = (msg) => sw.evaluate(async ([id, msg]) => chrome.tabs.sendMessage(id, msg), [tabId, msg]);
await sw.evaluate(async (id) => { await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] }); }, tabId);
await send({ type: 'lucid:open' }); await page.waitForTimeout(900);
const explain = async () => {
  if (!(await page.evaluate(() => !!document.getElementById('lucid-reader-host')?.shadowRoot?.querySelector('.lucid-body')))) { await send({ type: 'lucid:open' }); await page.waitForTimeout(900); }
  await page.evaluate(() => { const root = document.getElementById('lucid-reader-host').shadowRoot; const p = root.querySelectorAll('.lucid-body p')[2]; p.scrollIntoView({ block: 'center' });
    const range = document.createRange(); range.setStart(p.firstChild, 0); range.setEnd(p.firstChild, 60); const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });
  await page.waitForTimeout(300); await page.keyboard.press('e');
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(200); if (await page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card .lucid-answer-tools, .lucid-explain-card .lucid-msg'))) break; }
  return page.evaluate(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card')?.textContent ?? '');
};
const cardText = await explain();
check(/Model not found/.test(cardText) && !/RAW-SERVER-TEXT/.test(cardText), `the page shows friendly words only (${cardText.slice(0, 120)})`);
await page.screenshot({ path: path.join(out, '04-page-friendly-error.png') });
await page.keyboard.press('Escape'); await page.waitForTimeout(300);

// 5. Back to Claude with a new key; the answer works through the background.
await pick('anthropic');
await opts.fill('#key', 'sk-ant-new-key-4321');
await opts.click('#save'); await opts.waitForTimeout(400);
check(await opts.getAttribute('#key', 'placeholder') === 'Saved key ••••4321' && await opts.inputValue('#key') === '', 'a newly saved key is masked right away');
const ok1 = await explain();
check(/calm answer from Claude/.test(ok1) && await idbKey('ai') === 'sk-ant-new-key-4321', `Explain answers using the newly saved key (headers from the worker aren't visible to the test, so the store is checked)`);
await page.keyboard.press('Escape'); await page.waitForTimeout(300);

// 6. Voice key masked; pages learn only that it's set.
await opts.click('nav.side [data-pane="voice"]'); await opts.waitForTimeout(300);
await opts.evaluate(() => { const s = document.getElementById('voice-provider'); s.value = 'openai'; s.dispatchEvent(new Event('change')); });
await opts.waitForTimeout(500);
check(await opts.getAttribute('#key-openai', 'placeholder') === 'Saved key ••••9876' && await opts.inputValue('#key-openai') === '', 'the voice key is masked too');
await opts.locator('#pane-voice').screenshot({ path: path.join(out, '05-settings-voice-key.png') });

// 7. Forget keys when Chrome closes: keys move to memory, answers still work, and back.
await opts.click('nav.side [data-pane="ai"]'); await opts.waitForTimeout(300);
check(!(await opts.locator('#pane-privacy #p-forget').count()) && await opts.isVisible('#key-row #p-forget'), 'the forget switch sits in the AI provider card, under the key');
await opts.click('label[for="p-forget"]').catch(() => opts.check('#p-forget'));
await opts.waitForTimeout(500);
const sess = await sessionAll();
check(await idbKey('ai') === null && sess['secret:ai'] === 'sk-ant-new-key-4321' && !sess['secret:tts:openai'] && await idbKey('tts:openai') === 'sk-voice-9876', 'forgetting the AI key keeps it only in session memory, and leaves the voice key saved');
{ // The voice keys have a switch of their own, by their key field (user, 2026-12-24).
  const vis = () => opts.isVisible('#v-forget');
  await opts.click('nav.side [data-pane="voice"]'); await opts.waitForTimeout(300);
  const withKey = await vis();
  await opts.click('#v-forget'); await opts.waitForTimeout(500);
  const on = await sessionAll();
  const text = await opts.innerText('#tts-status');
  await opts.locator('#pane-voice').screenshot({ path: path.join(out, '06c-voice-forget-on.png') });
  check(withKey && on['secret:tts:openai'] === 'sk-voice-9876' && await idbKey('tts:openai') === null && /voice keys will be forgotten/.test(text), `the voice keys' own switch keeps them only in session memory (${text})`);
  await opts.click('#v-forget'); await opts.waitForTimeout(500);
  check(await idbKey('tts:openai') === 'sk-voice-9876' && !(await sessionAll())['secret:tts:openai'] && (await sessionAll())['secret:ai'] === 'sk-ant-new-key-4321', 'turning it off saves the voice key again, and the AI key is still only in memory');
}
await opts.click('nav.side [data-pane="ai"]'); await opts.waitForTimeout(300);
await opts.locator('#pane-ai').screenshot({ path: path.join(out, '06-ai-forget-on.png') });
const ok2 = await explain();
check(/calm answer from Claude/.test(ok2), 'answers still work with keys in memory');
await page.keyboard.press('Escape'); await page.waitForTimeout(300);
await opts.click('label[for="p-forget"]').catch(() => opts.uncheck('#p-forget'));
await opts.waitForTimeout(500);
check(await idbKey('ai') === 'sk-ant-new-key-4321' && !(await sessionAll())['secret:ai'], 'turning it off saves keys on this device again');
{ // Built-in AI takes no key, so the switch goes with the key field.
  const prev = await opts.inputValue('#provider');
  await opts.evaluate(() => { const s = document.getElementById('provider'); s.value = 'chrome'; s.dispatchEvent(new Event('change')); });
  await opts.waitForTimeout(500);
  check(!(await opts.isVisible('#p-forget')), 'the forget switch is hidden for the built-in AI (no key)');
  await opts.locator('#pane-ai').screenshot({ path: path.join(out, '06b-ai-builtin-no-switch.png') });
  await opts.evaluate((v) => { const s = document.getElementById('provider'); s.value = v; s.dispatchEvent(new Event('change')); }, prev);
  await opts.waitForTimeout(200);
}

// 8. Settings in the dock: framed, masked, and the token used up.
await send({ type: 'lucid:close' }); await page.waitForTimeout(600);
await send({ type: 'lucid:dock', on: true }); await page.waitForTimeout(600);
await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="settings"]').click());
await page.waitForTimeout(1500);
const frame = page.frames().find((f) => f.url().includes('options.html?embed=1'));
const inFrame = frame && await frame.evaluate(() => ({ key: document.getElementById('key').value, hint: document.getElementById('key').placeholder, hash: location.hash }));
check(inFrame && inFrame.key === '' && inFrame.hint === 'Saved key ••••4321' && inFrame.hash === '', `dock Settings window: key masked, token removed from its address (${JSON.stringify(inFrame)})`);
await page.screenshot({ path: path.join(out, '07-dock-settings-window.png') });
const leaked = await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('.settings iframe').src);
await page.evaluate((src) => { const f = document.createElement('iframe'); f.id = 'evil'; f.src = src; f.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:300px'; document.body.append(f); }, leaked);
await page.waitForTimeout(900);
const evil = await (await page.$('#evil')).contentFrame();
const evilText = await evil.evaluate(() => ({ key: !!document.getElementById('key'), text: document.body.textContent.trim() }));
check(!evilText.key, `a site reusing the dock's token gets nothing (${evilText.text})`);

// 9. Clear API keys: everything goes, from both places.
await opts.reload(); await opts.waitForTimeout(1200);
await opts.click('nav.side [data-pane="privacy"]'); await opts.waitForTimeout(300);
await opts.evaluate(() => { document.querySelector('#pane-privacy details').open = true; });
await opts.click('[data-clear="keys"]'); await opts.waitForTimeout(600); await opts.click('dialog.confirm .danger');
await opts.waitForTimeout(1500);
check(await idbKey('ai') === null && await idbKey('tts:openai') === null && !Object.keys(await sessionAll()).some((k) => k.startsWith('secret:')), 'Clear API keys removes every key');
await opts.waitForTimeout(500);
await opts.click('nav.side [data-pane="ai"]'); await opts.waitForTimeout(300);
await opts.locator('#pane-ai').screenshot({ path: path.join(out, '08-settings-after-clear.png') });

check(!/sk-|apiKey/.test(await localText()), 'storage.local never holds a key at the end');
check(errors.length === 0, `no page errors (${errors.join('; ')})`);
await ctx.close(); server.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
