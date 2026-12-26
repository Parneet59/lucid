// Finding 13 and its edge cases: every error says what happened and the next step, and stays
// until it's read. No article (page notice and popup, with Try again), an AI answer that stops
// partway (what came stays), offline, read aloud failing (stays, Try again or Open voice
// settings), a voice key or AI key that doesn't work in Settings (marks the field), and a saved
// highlight whose words are gone from the page (kept, with a note).
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/errors-next-step'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lucid-ext-'));
cpSync('dist', dist, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['<all_urls>']; manifest.permissions.push('tabs');
writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(manifest));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(readFileSync(path.join('tests/fixtures', q.url.includes('shop') ? 'nonarticle.html' : 'article.html'))); }).listen(0);
const base = `http://localhost:${server.address().port}`;
const url = `${base}/article`, shop = `${base}/shop`;
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`] });
ctx.setDefaultTimeout(6000);
let failed = 0;
const check = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) failed++; };
try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const id = new URL(sw.url()).host;
  const tabOf = (u) => sw.evaluate(async (x) => (await chrome.tabs.query({})).find((t) => t.url === x)?.id, u);
  const send = (u, msg) => sw.evaluate(async ([x, m]) => { const t = (await chrome.tabs.query({})).find((y) => y.url === x); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, m); }, [u, msg]);

  // --- No article: a notice on the page that stays, with Try again; and the popup says the same
  const sp = await ctx.newPage(); await sp.goto(shop);
  const na = await send(shop, { type: 'lucid:toggle' });
  await sp.waitForTimeout(300);
  const notice = () => sp.evaluate(() => { const r = document.getElementById('lucid-undo-host')?.shadowRoot; return r ? { text: r.querySelector('.text')?.textContent, buttons: [...r.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || b.textContent), role: r.querySelector('.text')?.getAttribute('role') } : null; });
  const n1 = await notice();
  check(!na.ok && /couldn't find an article here\. Open the article itself/.test(n1?.text ?? '') && n1.buttons.join('|') === 'Try again|Close' && n1.role === 'alert',
    `no article (the shortcut): a notice says so and what to do, with Try again and Close (${JSON.stringify(n1)})`);
  await sp.screenshot({ path: path.join(out, 'no-article.png'), clip: { x: 240, y: 640, width: 800, height: 160 } });
  await sp.waitForTimeout(11000);
  check(!!(await notice()), 'it stays on screen past 10 seconds, until closed');
  await sp.evaluate(() => document.getElementById('lucid-undo-host').shadowRoot.querySelector('button').click());
  await sp.waitForTimeout(300);
  check(!!(await notice()), 'Try again looks again (still no article here, so it says so again)');
  await sp.evaluate(() => document.getElementById('lucid-undo-host').shadowRoot.querySelector('button.x').click());
  check(!(await notice()), 'Close puts it away');
  const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${id}/popup.html?tab=${await tabOf(shop)}`); await pop.waitForTimeout(800);
  const pv = await pop.evaluate(() => ({ desc: document.getElementById('reader-desc').textContent, retry: !document.getElementById('reader-retry').hidden, start: document.getElementById('reader').disabled }));
  check(/couldn't find an article here/.test(pv.desc) && pv.retry && pv.start, `the popup says the same, with Try again (${JSON.stringify(pv)})`);
  await pop.locator('#reader-card').screenshot({ path: path.join(out, 'popup-no-article.png') });
  await pop.close(); await sp.close();

  // --- Settings: a key that doesn't work marks the key field
  await ctx.route('https://api.openai.com/v1/chat/completions', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Incorrect API key' } }) }));
  const o = await ctx.newPage(); await o.goto(`chrome-extension://${id}/options.html`); await o.waitForTimeout(800);
  await o.selectOption('#provider', 'openai', { force: true }); await o.fill('#key', 'sk-bad'); await o.click('#test'); await o.waitForTimeout(1500);
  const t = await o.evaluate(() => { const i = document.getElementById('key'); return { inv: i.getAttribute('aria-invalid'), focus: document.activeElement === i, msg: document.getElementById('status').textContent }; });
  check(t.inv === 'true' && t.focus && /rejected/.test(t.msg) && /Check the key and save again\./.test(t.msg), `Test with a wrong key: the reason, the next step, and the cursor in the key field (${JSON.stringify(t)})`);
  await ctx.unroute('https://api.openai.com/v1/chat/completions');
  // Voice preview with a voice key the service refuses: the message sits by that key's field.
  await ctx.route('https://api.openai.com/v1/audio/speech', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":{"message":"bad key"}}' }));
  await o.selectOption('#voice-provider', 'openai', { force: true }); await o.waitForTimeout(300);
  await o.fill('#key-openai', 'sk-bad-voice'); await o.click('.tts-key[data-provider=openai] .tts-save'); await o.waitForTimeout(800);
  const vv = await o.evaluate(() => [...document.getElementById('voice').options].map((x) => x.value).find((x) => x.startsWith('openai:')));
  if (vv) await o.selectOption('#voice', vv, { force: true });
  await o.waitForTimeout(300);
  await o.evaluate(() => document.getElementById('key-openai').blur());
  await o.click('#preview'); await o.waitForTimeout(1200);
  const prev = await o.evaluate(() => { const k = document.getElementById('key-openai'); return { voice: document.getElementById('voice').value, tts: document.getElementById('tts-status').textContent, inv: k.getAttribute('aria-invalid'), focus: document.activeElement === k }; });
  check(/rejected the API key/.test(prev.tts) && /Check the key and save again\./.test(prev.tts) && !/Lucid Settings/.test(prev.tts) && prev.inv === 'true' && prev.focus, `Play sample with a refused voice key: the message by the key field, which gets the cursor (${JSON.stringify(prev)})`);
  await o.locator('#pane-voice .card').screenshot({ path: path.join(out, 'voice-key.png') });
  await ctx.unroute('https://api.openai.com/v1/audio/speech');
  await sw.evaluate(async () => { const { voice } = await chrome.storage.local.get('voice'); await chrome.storage.local.set({ voice: { ...voice, voice: '' } }); });
  await o.close();

  // --- Reader View on an article
  const page = await ctx.newPage(); await page.goto(url);
  await send(url, { type: 'lucid:open' }); await page.waitForTimeout(600);
  const S = (fn, a) => page.evaluate(([f, x]) => new Function('r', 'x', `return (${f})(r, x)`)(document.getElementById('lucid-reader-host').shadowRoot, x), [fn.toString(), a]);

  // Read aloud with the voice key missing: Open voice settings, and the bar stays.
  await sw.evaluate(async () => { const { voice } = await chrome.storage.local.get('voice'); await chrome.storage.local.set({ voice: { ...voice, voice: 'elevenlabs:abc|Rachel' } }); });
  await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((y) => y.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => { window.__spoke = 0; } }); }, url);
  await send(url, { type: 'lucid:listen' }); await page.waitForTimeout(1500);
  const player = () => S((r) => { const p = r.querySelector('.lucid-player') ?? document.querySelector('#lucid-reader-host'); const pl = r.querySelector('.lucid-player'); const l = pl?.querySelector('.lucid-ptext'); return pl ? { err: pl.dataset.error ?? null, text: l?.hidden ? '' : l?.textContent, buttons: [...(l?.querySelectorAll('button') ?? [])].map((b) => b.textContent), role: l?.getAttribute('role') } : null; });
  const k1 = await player();
  check(k1?.err === '1' && /ElevenLabs key/.test(k1.text) && k1.buttons.join() === 'Open voice settings' && k1.role === 'alert', `read aloud without the voice key: says so, with Open voice settings (${JSON.stringify(k1)})`);
  await page.waitForTimeout(7000);
  check(!!(await player())?.err, 'the message stays (it used to close itself after 6 seconds)');
  await page.screenshot({ path: path.join(out, 'read-aloud-key.png'), clip: { x: 200, y: 640, width: 880, height: 160 } });
  await S((r) => r.querySelector('.lucid-player [data-act=stop]').click());

  // Read aloud failing with a browser voice: Try again starts it again.
  await sw.evaluate(async () => { const { voice } = await chrome.storage.local.get('voice'); await chrome.storage.local.set({ voice: { ...voice, voice: '' } }); });
  await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((y) => y.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => {
    window.__fail = true;
    speechSynthesis.speak = (u2) => { setTimeout(() => window.__fail ? u2.onerror?.({ error: 'synthesis-failed' }) : u2.onstart?.(), 40); if (!window.__fail) setTimeout(() => u2.onend?.(), 60000); };
  } }); }, url);
  await page.waitForTimeout(300);
  await send(url, { type: 'lucid:listen' }); await page.waitForTimeout(1200);
  const f1 = await player();
  check(f1?.err === '1' && /Couldn't read aloud/.test(f1.text) && f1.buttons.join() === 'Try again', `a voice that fails: says why, with Try again (${JSON.stringify(f1)})`);
  await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((y) => y.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => { window.__fail = false; } }); }, url);
  await S((r) => [...r.querySelectorAll('.lucid-player .lucid-ptext button')].find((b) => b.textContent === 'Try again').click());
  await page.waitForTimeout(600);
  const f2 = await player();
  check(f2 && !f2.err && !f2.text, `Try again reads again, and the message goes (${JSON.stringify(f2)})`);
  await S((r) => r.querySelector('.lucid-player [data-act=stop]').click());

  // --- An AI answer that stops partway keeps what came
  const sse = (r) => {
    if (r.request().method() === 'HEAD') return r.fulfill({ status: 200, body: '' });
    const chunk = (x) => `data: ${JSON.stringify({ choices: [{ delta: { content: x } }] })}\n\n`;
    return r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: chunk('The first half ') + chunk('of an answer.') + `data: ${JSON.stringify({ error: { message: 'overloaded' } })}\n\n` });
  };
  await ctx.route('https://llm.example.test/**', sse);
  await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'custom', baseUrl: 'https://llm.example.test/v1/', apiKey: 'k', model: 'm' }, aiConfirmed: true }));
  const explain = async () => {
    await S((r) => { r.querySelector('.lucid-toast')?.remove(); const p = r.querySelectorAll('.lucid-body p')[1]; p.scrollIntoView(); const g = document.createRange(); g.setStart(p.firstChild, 13); g.setEnd(p.firstChild, 40); const s = r.getSelection(); s.removeAllRanges(); s.addRange(g); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });
    await page.waitForTimeout(150);
    await page.keyboard.press('e'); await page.waitForTimeout(1500);
    // the one-time "Using …" line may ask first
    await S((r) => [...r.querySelectorAll('.lucid-explain-card button')].find((b) => /^(Continue|Use it|OK)$/i.test(b.textContent.trim()))?.click());
    await page.waitForTimeout(1200);
    return S((r) => { const c = r.querySelector('.lucid-explain-card'); return c && { text: c.textContent, err: c.querySelector('.lucid-error')?.textContent, retry: c.querySelector('.lucid-error button')?.textContent }; });
  };
  const half = await explain();
  check(/The first half of an answer\./.test(half?.text ?? '') && /stopped partway/.test(half?.err ?? '') && half.retry === 'Try again', `an answer that stops partway keeps what came, says so, and offers Try again (${JSON.stringify(half)})`);
  await page.screenshot({ path: path.join(out, 'answer-partway.png') });
  await page.keyboard.press('Escape');
  // Offline: says so instead of a vague failure.
  await ctx.setOffline(true);
  await ctx.unroute('https://llm.example.test/**');
  await ctx.route('https://llm.example.test/**', (r) => r.abort('internetdisconnected'));
  const off = await explain();
  check(/You're offline\./.test(off?.err ?? ''), `offline: "You're offline" with Try again (${JSON.stringify(off?.err)})`);
  await ctx.setOffline(false);
  await page.keyboard.press('Escape');

  // --- A saved highlight whose words are gone from the page stays in the list, with its note
  await sw.evaluate(async (u) => { const { highlights } = await chrome.storage.local.get('highlights'); await chrome.storage.local.set({ highlights: { ...(highlights ?? {}), [u]: [{ id: 'gone1', quote: 'These words were edited out of the article later', prefix: '', at: Date.now(), note: 'my note' }] } }); }, url);
  await send(url, { type: 'lucid:close' }); await page.waitForTimeout(300);
  await send(url, { type: 'lucid:open' }); await page.waitForTimeout(700);
  await send(url, { type: 'lucid:panel', tab: 'highlights' }); await page.waitForTimeout(600);
  const lost = await S((r) => { const li = r.querySelector('[data-hl-item=gone1]'); return li && { lost: li.querySelector('.lucid-hl-lost')?.textContent, note: li.querySelector('.lucid-hl-note-text')?.textContent, dis: li.querySelector('.lucid-hl-jump').getAttribute('aria-disabled') }; });
  check(lost?.lost === "Couldn't find this on the page" && lost.note === 'my note' && lost.dis === 'true', `a highlight that can't be placed stays, with its note and a short note why (${JSON.stringify(lost)})`);
  // The same on the original page's panel.
  await send(url, { type: 'lucid:close' }); await page.waitForTimeout(300);
  await send(url, { type: 'lucid:panel', tab: 'highlights' }); await page.waitForTimeout(700);
  const lost2 = await page.evaluate(() => { const hosts = [...document.querySelectorAll('[id^=lucid-]')].map((x) => x.shadowRoot).filter(Boolean); for (const r of hosts) { const li = r.querySelector('[data-hl-item=gone1]'); if (li) return li.querySelector('.lucid-hl-lost')?.textContent; } return null; });
  check(lost2 === "Couldn't find this on the page", `and on the original page (${lost2})`);

  // --- Lucid may use all the storage it needs
  check(JSON.parse(readFileSync('dist/manifest.json', 'utf8')).permissions.includes('unlimitedStorage'), 'highlights and themes are never refused for lack of storage room');
} catch (e) { console.error(e); failed++; }
await ctx.close(); server.close();
console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
