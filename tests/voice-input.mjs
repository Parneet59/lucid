// Voice input in the AI chat (user, 2026-12-26): the one-time setup window (which says where the sound goes), a question
// spoken into the box, stopping, and never falling back to the online service unasked. The website never gets the
// microphone, and a page that blocks it doesn't matter. Speech recognition itself is a stand-in: this browser has none.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = 'test-results/voice-input'; mkdirSync(out, { recursive: true });
const dist = mkdtempSync(path.join(tmpdir(), 'lx-')); cpSync('dist', dist, { recursive: true });
const m = JSON.parse(readFileSync(path.join(dist, 'manifest.json'))); m.host_permissions = ['<all_urls>']; m.permissions.push('tabs'); writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(m));
const fake = `{ const L = localStorage; class SR extends EventTarget {
  static async available(o) { const l = o.langs[0]; return l === 'nl-NL' ? 'unavailable' : L['pack-' + l] ? 'available' : 'downloadable'; }
  static async install(o) { if (!navigator.userActivation.isActive) throw new DOMException('', 'NotAllowedError'); if (L.noPack) return false; L['pack-' + o.langs[0]] = 1; return true; }
  start() { L.last = JSON.stringify({ lang: this.lang, local: !!this.processLocally }); if (L.fail) { setTimeout(() => { this.onerror({ error: L.fail }); this.onend(); }, 50); return; }
    const say = (t) => this.onresult?.({ results: [[{ transcript: t }]] });
    this.t = [setTimeout(() => say('why does'), 300), ...(L.hang ? [] : [setTimeout(() => { say('why does calm reading matter'); this.onend(); }, 1200)])]; }
  stop() { this.t.forEach(clearTimeout); this.onend?.(); } abort() { L.aborted = 1; this.t?.forEach(clearTimeout); this.onerror?.({ error: 'aborted' }); this.onend?.(); } }
  Object.defineProperty(globalThis, 'SpeechRecognition', { value: SR, configurable: true }); }\n`;
for (const f of ['offscreen.js', 'voice-setup.js']) writeFileSync(path.join(dist, f), fake + readFileSync(path.join(dist, f), 'utf8'));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html', 'permissions-policy': 'microphone=()' }); r.end(readFileSync('tests/fixtures/article.html')); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
let fails = 0; const check = (ok, t) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${t}`); if (!ok) fails++; };
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lp-')), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--use-fake-device-for-media-stream'] });
ctx.setDefaultTimeout(6000);
try {
  const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker'); const ext = `chrome-extension://${new URL(sw.url()).host}`;
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  await ctx.route('https://llm.example.test/**', (r) => r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: `data: ${JSON.stringify({ choices: [{ delta: { content: 'An answer.' } }] })}\n\ndata: [DONE]\n\n` }));
  await sw.evaluate(() => chrome.storage.local.set({ aiConfirmed: true, explain: { provider: 'custom', baseUrl: 'https://llm.example.test/v1/', apiKey: 'k', model: 'm' } }));
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e))); await page.goto(url);
  const cdp = await ctx.newCDPSession(page);
  const mic = (setting) => cdp.send('Browser.setPermission', { permission: { name: 'microphone' }, setting, origin: ext });
  const send = (msg) => sw.evaluate(async ([u, msg]) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }); return chrome.tabs.sendMessage(t.id, msg); }, [url, msg]);
  const voice = () => sw.evaluate(async () => (await chrome.storage.local.get('voiceInput')).voiceInput ?? null);
  const wait = (ms) => page.waitForTimeout(ms);
  // A page of Lucid's, to read and set the stand-in's switches.
  const own = await ctx.newPage(); await own.goto(`${ext}/licenses.txt`).catch(() => {}); await own.goto(`${ext}/options.html`);
  const flag = (k, v) => own.evaluate(([k, v]) => { if (v === undefined) return localStorage[k]; if (v === null) delete localStorage[k]; else localStorage[k] = v; }, [k, v]);
  await page.bringToFront();
  await send({ type: 'lucid:open' }); await wait(900);
  const R = page.locator('#lucid-reader-host');
  const ask = async () => {
    await page.evaluate(() => { const r = document.getElementById('lucid-reader-host').shadowRoot; const p = r.querySelectorAll('.lucid-body p')[1]; const g = document.createRange(); g.setStart(p.firstChild, 13); g.setEnd(p.firstChild, 40); const s = r.getSelection(); s.removeAllRanges(); s.addRange(g); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });
    await wait(200); await page.keyboard.press('e'); await wait(1200);
  };
  await ask();
  const button = R.locator('.lucid-mic'), box = R.locator('.lucid-ask-input'), note = R.locator('.lucid-voice-note');
  check(await button.getAttribute('aria-label') === 'Speak your question', 'the question box has a microphone');
  await R.locator('.lucid-explain-card').screenshot({ path: path.join(out, 'chat.png') });
  // One box with the text, a plain microphone and Send inside it (user, 2026-12-26).
  const layout = await page.evaluate(() => {
    const r = document.getElementById('lucid-reader-host').shadowRoot, q = (s) => r.querySelector(s).getBoundingClientRect();
    const f = q('.lucid-ask-form'), i = q('.lucid-ask-input'), b = q('.lucid-mic'), v = q('.lucid-mic svg'), s = q('.lucid-send');
    const m = getComputedStyle(r.querySelector('.lucid-mic'));
    return { inside: [i, b, s].every((x) => x.left >= f.left && x.right <= f.right && x.top >= f.top && x.bottom <= f.bottom), order: i.right <= b.left && b.right <= s.left,
      off: [v.left + v.width / 2 - b.left - b.width / 2, v.top + v.height / 2 - b.top - b.height / 2].map(Math.abs), border: m.borderTopWidth, input: getComputedStyle(r.querySelector('.lucid-ask-input')).borderTopWidth };
  });
  check(layout.inside && layout.order && layout.border === '0px' && layout.input === '0px', `text, microphone and Send share one box, and the microphone has no border (${JSON.stringify(layout)})`);
  check(Math.max(...layout.off) < 0.6, 'the microphone icon is in the middle of its button');

  // The suggestions' text sits in the middle of their buttons (user, 2026-12-26: it was too low).
  const chips = await R.locator('.lucid-chip').evaluateAll((all) => all.map((b) => { const g = document.createRange(); g.selectNodeContents(b); const t = g.getBoundingClientRect(), o = b.getBoundingClientRect(); return Math.abs((t.top + t.bottom - o.top - o.bottom) / 2); }));
  check(chips.length === 3 && Math.max(...chips) < 0.6, `the suggestions' text is centered (${chips.map((n) => n.toFixed(2))})`);

  // First time: the setup window.
  const open = async (click) => { const [w] = await Promise.all([ctx.waitForEvent('page'), click()]); await w.waitForFunction(() => document.getElementById('go').textContent && !document.getElementById('go').disabled); return w; };
  let w = await open(() => button.click());
  const text = () => w.locator('main').innerText();
  check(/on this computer\. The sound isn't sent anywhere/.test(await text()) && await w.locator('#go').innerText() === 'Allow microphone', 'setup says the sound stays on this computer');
  await w.screenshot({ path: path.join(out, 'setup-device.png') });
  check(/Finish setting up/.test(await note.innerText()), 'the chat says to finish in that window');
  await w.selectOption('#lang', 'en-US');
  await w.click('#go'); await w.waitForTimeout(500);
  check(/wasn't allowed/.test(await text()) && await w.locator('#fix').isVisible() && !(await voice()), 'refused microphone: says so, nothing is turned on');
  await w.locator('#no').click(); await wait(500);
  check(await note.isHidden(), 'closing the window puts the chat back as it was');
  await mic('granted');
  w = await open(() => button.click());
  const closed = w.waitForEvent('close'); await w.click('#go'); await closed; await wait(900);
  check(JSON.stringify(await voice()) === '{"lang":"en-US","where":"device"}' && !!(await flag('pack-en-US')), 'allowed: the language is downloaded, and it is remembered');
  check(await button.getAttribute('aria-pressed') === 'true' && await box.inputValue() === 'why does', `it goes straight on to listening, with words as they come (${await box.inputValue()})`);
  await R.locator('.lucid-explain-card').screenshot({ path: path.join(out, 'listening.png') });
  await wait(1300);
  check(await box.inputValue() === 'why does calm reading matter' && await button.getAttribute('aria-pressed') === 'false', 'it stops when you do, and the question waits in the box');
  check(JSON.parse(await flag('last')).local === true, 'recognized on this computer');
  check(await page.evaluate(async () => (await navigator.permissions.query({ name: 'microphone' })).state) === 'denied', 'on a site that blocks the microphone, which still has none');

  await page.keyboard.press('Enter'); await wait(900);
  check(await R.locator('.lucid-ask-q').last().innerText() === 'why does calm reading matter' && await box.inputValue() === '', 'Enter sends it');
  // Again: adds to what is typed; Stop keeps what was heard; typing takes over; closing the chat stops it.
  await flag('hang', '1');
  await box.fill('In short,'); await button.click(); await wait(900);
  check(await box.inputValue() === 'In short, why does', 'it adds to what you typed, with no setup this time');
  await button.click(); await wait(300);
  check(await button.getAttribute('aria-pressed') === 'false' && await box.inputValue() === 'In short, why does', 'Stop keeps what was heard');
  await flag('aborted', null); await button.click(); await wait(600); await box.press('End'); await box.pressSequentially('x'); await wait(300);
  check(!!(await flag('aborted')) && await button.getAttribute('aria-pressed') === 'false', 'typing takes over');
  await flag('aborted', null); await button.click(); await wait(600); await page.keyboard.press('Escape'); await wait(500);
  check(!!(await flag('aborted')) && !(await R.locator('.lucid-explain-card').count()), 'closing the chat stops listening');
  await wait(2500);
  check(!(await sw.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length)), 'and nothing is left open that could use the microphone');
  await flag('hang', null);
  // Problems are said plainly.
  await ask();
  for (const [code, re] of [['no-speech', /didn't hear anything/], ['audio-capture', /couldn't find a microphone/], ['network', /Couldn't reach/]]) { await flag('fail', code); await button.click(); await wait(700); check(re.test(await note.innerText()) && await button.getAttribute('aria-pressed') === 'false', `${code}: ${await note.innerText()}`); }
  await flag('fail', null);
  // The pack is gone: asks again, never the online service.
  await flag('pack-en-US', null); await flag('last', null);
  w = await open(() => button.click());
  check(!(await flag('last')), 'language pack gone: it asks to set up again and never goes online by itself');
  // The download fails: the online service only after agreeing, said plainly.
  await flag('noPack', '1'); await w.click('#go'); await w.waitForTimeout(400);
  check(/sent to Google/.test(await text()) && await w.locator('#go').innerText() === 'Agree and allow microphone' && (await voice()).where === 'device', 'download failed: offers the online service, says Google gets the sound, and changes nothing yet');
  await w.selectOption('#lang', 'nl-NL').catch(() => {});
  await w.screenshot({ path: path.join(out, 'setup-online.png') });
  const closed2 = w.waitForEvent('close'); await w.click('#go'); await closed2; await wait(1800);
  check((await voice()).where === 'online' && JSON.parse(await flag('last')).local === false, 'agreed: uses the online service');
  // Settings says which.
  await own.reload(); await own.waitForTimeout(900);
  check(/turned into text by Google's online service/.test(await own.locator('#vi-state').innerText()) && await own.locator('#vi-setup').innerText() === 'Change', `Settings: ${await own.locator('#vi-state').innerText()}`);
  await own.locator('#voice-input').scrollIntoViewIfNeeded(); await own.screenshot({ path: path.join(out, 'settings.png') });
  w = await open(() => own.click('#vi-setup')); check(/Set up voice input/.test(await text()), 'Change opens the setup window'); await w.close();
  check(!errs.length, `no page errors ${errs.join()}`);
} catch (e) { console.error(e); fails++; }
await ctx.close(); server.close();
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
