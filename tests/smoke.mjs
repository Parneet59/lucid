// Smoke test: loads the built extension in Chromium, opens a fixture article,
// toggles the reader from the service worker (same path as the shortcut),
// and checks the overlay rendered the article without the page chrome.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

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
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(data);
}).listen(0);
const url = `http://localhost:${server.address().port}/`;

const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
let failed = false;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed = true; };

try {
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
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

  const a1 = await send({ type: 'lucid:applyPreset', presetId: 'night' });
  let v = await readerVars();
  check(a1.ok && a1.open && a1.presetId === 'night' && v?.theme === 'dark', 'one-click preset opens reader with Night (dark)');
  await send({ type: 'lucid:applyPreset', presetId: 'large' });
  v = await readerVars();
  check(v?.style.includes('--lucid-size: 26px') && v.theme === 'sepia', 'switching preset restyles live');

  // Open the Aa panel, change size, save as a new preset.
  await shadow(() => {
    document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="aa"]').click();
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const r = root.querySelector('input[data-key="fontSize"]');
    r.value = '31'; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change'));
  });
  v = await readerVars();
  const label = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-panel-head strong').textContent);
  check(v.style.includes('--lucid-size: 31px') && label.includes('(modified)'), `slider changes size and marks preset modified (${label})`);
  await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    root.querySelector('.lucid-name').value = 'Test preset';
    [...root.querySelectorAll('button')].find((b) => b.textContent === 'Save as new').click();
  });
  await page.waitForTimeout(200);
  const stored = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
  const mine = stored?.presets.find((p) => p.name === 'Test preset');
  check(mine?.typography.fontSize === 31, 'Save as new stores the preset');

  // Site rule: tick "Always use on this site", reopen and expect it.
  await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    root.querySelector('.lucid-site-rule').click();
  });
  await page.waitForTimeout(200);
  await send({ type: 'lucid:close' });
  const reopened = await send({ type: 'lucid:open' });
  check(reopened.presetId === mine.id, 'per-site rule picks the saved preset on reopen');
  await send({ type: 'lucid:close' });

  // Default preset applies on sites without a rule.
  await sw.evaluate(async (id) => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.siteRules = {}; settings.defaultPresetId = 'compact';
    await chrome.storage.local.set({ settings });
  });
  const def = await send({ type: 'lucid:open' });
  check(def.presetId === 'compact', 'default preset used when no site rule');
  await send({ type: 'lucid:close' });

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

  const setAid = (key, on) => shadow(([key, on]) => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const panel = root.querySelector('.lucid-panel');
    if (panel.hidden) document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="aa"]').click();
    const box = root.querySelector(`input[data-key="${key}"]`);
    if (box.checked !== on) box.click();
  }, [key, on]);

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

  await setAid('focus', true);
  await page.waitForTimeout(400); // let the dimming transition finish
  const focusState = () => shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const blocks = [...root.querySelectorAll('.lucid-block')];
    const f = root.querySelector('.lucid-focused');
    return { blocks: blocks.length, focused: blocks.indexOf(f), dim: getComputedStyle(blocks.find((b) => b !== f)).opacity, on: getComputedStyle(f).opacity };
  });
  const f1 = await focusState();
  // close the panel so j/k reach the reader
  await dockClick('aa');
  await page.keyboard.press('j'); await page.keyboard.press('j'); await page.keyboard.press('j');
  await page.waitForTimeout(700);
  const f2 = await focusState();
  check(f1.blocks > 12 && f1.focused >= 0 && Number(f1.dim) < 0.5 && f1.on === '1', `paragraph focus dims others (${JSON.stringify(f1)})`);
  check(f2.focused > f1.focused, `j steps focus forward (${f1.focused} -> ${f2.focused})`);
  await page.screenshot({ path: 'test-results/reader-aids.png' });

  // --- Part 4: article map + resume ---
  await send({ type: 'lucid:close' });
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.siteRules = {}; settings.defaultPresetId = 'classic';
    await chrome.storage.local.set({ settings, positions: {} });
  });
  await send({ type: 'lucid:open' });
  await page.keyboard.press('m');
  const mapInfo = await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    const nav = root.querySelector('.lucid-map');
    return { open: !root.querySelector('.lucid-side').hidden && nav.isConnected, items: [...nav.querySelectorAll('li')].map((l) => l.textContent) };
  });
  check(mapInfo.open && mapInfo.items.includes('The problem') && mapInfo.items.includes('The fix'), `m opens the side panel with the article map (${mapInfo.items.join(' | ')})`);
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
  const after = await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    return { top: root.querySelector('.lucid-scroller').scrollTop, toast: root.querySelector('.lucid-toast')?.textContent ?? '' };
  });
  check(Math.abs(after.top - before) < 80 && /Resumed/.test(after.toast), `reopening resumes position (${Math.round(before)} -> ${Math.round(after.top)}, "${after.toast}")`);
  await shadow(() => [...document.getElementById('lucid-reader-host').shadowRoot.querySelectorAll('.lucid-toast button')].find((b) => /top/.test(b.textContent)).click());
  await page.waitForTimeout(300);
  await send({ type: 'lucid:close' });
  await send({ type: 'lucid:open' });
  await page.waitForTimeout(400);
  const fresh = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-scroller').scrollTop);
  check(fresh < 5, `"Start from the top" forgets the position (${fresh})`);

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
      const main = [...bar.querySelectorAll(':scope > button, :scope > .lucid-more-wrap > button')].map((b) => b.textContent).join('|');
      const more = [...bar.querySelectorAll('.lucid-more-menu button')].map((b) => b.textContent).join('|');
      return !bar.hidden && main === 'Explain|Simplify|Ask|Translate|Highlight|Read aloud|More ▾' && more === 'Summarize|Copy as quote';
    });
    await page.keyboard.press('e');
    await page.waitForTimeout(800);
    return { btnVisible, card: await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-explain-card')?.textContent ?? null) };
  };

  const noKey = await selectAndExplain();
  check(noKey.btnVisible, 'selecting text shows the toolbar (Explain, Simplify, Ask, Translate, Highlight, Read aloud, More: Summarize, Copy as quote)');
  check(/Add your API key/.test(noKey.card ?? '') && /Open options/.test(noKey.card), `no key: explains how to add one (${noKey.card})`);
  await page.keyboard.press('Escape');
  const stillOpen = await page.$('#lucid-reader-host');
  check(!!stillOpen, 'Esc closes the explain card before the reader');

  let apiRequest = null;
  await ctx.route('https://api.anthropic.com/**', async (route) => {
    apiRequest = { url: route.request().url(), headers: await route.request().allHeaders(), body: route.request().postDataJSON() };
    const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
    const body = [
      ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 0 } } }),
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'It means the web ' } }),
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'is noisy.' } }),
      ev('content_block_stop', { index: 0 }),
      ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 6 } }),
      ev('message_stop', {}),
    ].join('');
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body });
  });
  await sw.evaluate(() => chrome.storage.local.set({ explain: { provider: 'anthropic', apiKey: 'sk-ant-test', model: 'claude-opus-5-5' } }));
  const withKey = await selectAndExplain();
  check(/It means the web is noisy\./.test(withKey.card ?? ''), `streams the explanation into the card (${withKey.card})`);
  check((apiRequest?.headers['x-api-key'] === 'sk-ant-test' || apiRequest?.headers.authorization === 'Bearer sk-ant-test') && apiRequest.body.model === 'claude-opus-5-5', 'calls Anthropic with the saved key and model');
  check(/web is full of distractions/.test(apiRequest?.body.messages[0].content ?? '') && /<selection>/.test(apiRequest.body.messages[0].content), 'sends the selection with its paragraph as context');
  await page.screenshot({ path: 'test-results/reader-explain.png' });
  await page.keyboard.press('Escape');

  // Each action uses its own prompt.
  const selectP = (i, from, to) => shadow(([i, from, to]) => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    root.querySelector('.lucid-toast')?.remove();
    const p = root.querySelectorAll('.lucid-body p')[i];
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
  check(/name, place, event/.test(apiRequest.body.system) && /in this article's context/.test(apiRequest.body.system), 'Explain adapts to words, names and passages');
  const simp = await runAction('s');
  check(simp?.action === 'simplify' && /plain, easy words/.test(apiRequest.body.system) && simp.text.length > 0, `s simplifies the selection (${simp?.title})`);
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

  // More menu: Summarize, Copy as quote.
  await selectP(2, 0, 60);
  await page.waitForTimeout(100);
  await shadow(() => {
    const bar = document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar');
    bar.querySelector('[data-action="more"]').click();
  });
  await page.screenshot({ path: 'test-results/selbar-more.png' });
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar [data-action="summarize"]').click());
  await page.waitForTimeout(800);
  const sum = await cardState();
  check(sum?.action === 'summarize' && /bullet points/.test(apiRequest.body.system) && sum.text.length > 0, `More > Summarize gives key points (${sum?.title})`);
  await page.keyboard.press('Escape');
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
  await selectP(2, 0, 30);
  await page.waitForTimeout(100);
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-selbar [data-action="copy-as-quote"]').click());
  await page.waitForTimeout(300);
  const copied = await page.evaluate(() => navigator.clipboard.readText().catch((e) => 'ERR ' + e.message));
  const copyToast = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-toast-msg')?.textContent);
  check(/^“.+”\n— .+, http/.test(copied) && copyToast === 'Copied as quote', `Copy as quote adds the title and link (${JSON.stringify(copied)})`);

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
    m.scrollIntoView();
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
  await page.keyboard.press('m');
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-side [data-tab="highlights"]').click());
  const sideHl = await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    return { tab: root.querySelector('.lucid-side [data-tab="highlights"]').textContent, items: [...root.querySelectorAll('.lucid-hl-list li')].map((li) => li.textContent) };
  });
  check(sideHl.tab === 'Highlights (1)' && /Reading on the web is full/.test(sideHl.items[0] ?? '') && /Key claim/.test(sideHl.items[0] ?? ''), `side panel lists highlights with notes (${JSON.stringify(sideHl)})`);
  await page.keyboard.press('m');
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
    return { queue: Number(t?.dataset.queue), marked: p.classList.contains('lucid-reading') };
  });
  check(reading.marked && reading.queue > 1, `read aloud starts at the selection's paragraph and continues through the article (${JSON.stringify(reading)})`);
  await page.keyboard.press('Escape');
  const speak2 = await shadow(() => !!document.getElementById('lucid-reader-host')?.shadowRoot.querySelector('.lucid-speaking'));
  const readerStill = !!(await page.$('#lucid-reader-host'));
  check(speak1 && !speak2 && readerStill, `r reads aloud with a Stop control; Esc stops it first (${speak1}, ${speak2})`);

  // Options page loads.
  const opts = await ctx.newPage();
  const optErrors = [];
  opts.on('pageerror', (e) => optErrors.push(e.message));
  await opts.goto(`chrome-extension://${new URL(sw.url()).host}/options.html`);
  await opts.waitForTimeout(300);
  const optKey = await opts.inputValue('#key');
  check(optErrors.length === 0 && optKey === 'sk-ant-test', `options page shows the saved key (${optErrors.join('; ')})`);
  await opts.close();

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

  // --- Reading ruler ---
  await send({ type: 'lucid:close' });
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.ruler = { mode: 'follow', height: 56, position: 40, dim: false };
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
    settings.ruler = { mode: 'fixed', height: 100, position: 50, dim: true };
    await chrome.storage.local.set({ settings });
  });
  await page.waitForTimeout(200);
  await page.mouse.move(400, 100);
  await page.waitForTimeout(150);
  const b2 = await band();
  check(b2 && Math.abs(b2.top - 310) <= 2 && b2.height === 100 && b2.dim, `fixed ruler stays put at its position, with new height and dimming (${JSON.stringify(b2)})`);
  await send({ type: 'lucid:open' });
  const order = await page.evaluate(() => [...document.documentElement.children].map((e) => e.id).filter(Boolean).join(','));
  check(/lucid-reader-host,lucid-dock-host,lucid-ruler-host$/.test(order), `dock sits above reading view, ruler above both (${order})`);
  const panelRuler = await shadow(() => {
    const root = document.getElementById('lucid-reader-host').shadowRoot;
    if (root.querySelector('.lucid-panel').hidden) document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="aa"]').click();
    return { on: root.querySelector('.lucid-ruler-toggle').checked, pos: !!root.querySelector('input[data-ruler="position"]') };
  });
  check(panelRuler.on && panelRuler.pos, 'Aa panel shows the ruler and its options');
  await page.screenshot({ path: 'test-results/ruler.png' });
  await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-ruler-toggle').click());
  await page.waitForTimeout(150);
  check(!(await page.$('#lucid-ruler-host')), 'ruler turns off from the Aa panel');
  await send({ type: 'lucid:close' });

  // --- Dock ---
  await send({ type: 'lucid:close' });
  await sw.evaluate(() => chrome.storage.local.remove('dock'));
  const dockState = () => page.evaluate(() => {
    const root = document.getElementById('lucid-dock-host')?.shadowRoot;
    const d = root?.querySelector('.dock');
    if (!d) return null;
    const r = d.getBoundingClientRect();
    const dot = root.querySelector('.dot').getBoundingClientRect();
    return {
      expanded: d.classList.contains('expanded'), faded: d.classList.contains('faded'), vertical: d.classList.contains('vertical'),
      left: Math.round(r.left), right: Math.round(innerWidth - r.right), top: Math.round(r.top),
      dot: { x: dot.left + dot.width / 2, y: dot.top + dot.height / 2 },
      items: [...root.querySelectorAll('.items [data-dock]')].map((b) => b.dataset.dock),
      on: [...root.querySelectorAll('.items button.on')].map((b) => b.dataset.dock),
    };
  });
  await page.mouse.move(300, 300);
  let d0 = await dockState();
  check(d0 && !d0.expanded && d0.right <= 12 && d0.vertical, `dock sits collapsed at the right edge (${JSON.stringify(d0 && { right: d0.right, expanded: d0.expanded })})`);
  await page.mouse.move(d0.dot.x, d0.dot.y);
  await page.waitForTimeout(100);
  let d1 = await dockState();
  check(d1.expanded && d1.items.join(',') === 'read,preset,ruler,aa,panel,hide', `hovering expands the dock (${d1.items.join(',')})`);
  await page.evaluate(() => document.getElementById('lucid-dock-host').shadowRoot.querySelector('[data-dock="read"]').click());
  await page.waitForTimeout(300);
  d1 = await dockState();
  check(!!(await page.$('#lucid-reader-host')) && d1.on.includes('read'), `dock turns reading view on (${d1.on.join(',')})`);
  await dockClick('panel');
  const sideOpen = await shadow(() => !document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-side').hidden);
  d1 = await dockState();
  check(sideOpen && d1.on.includes('panel'), 'dock opens the side panel');
  await dockClick('ruler');
  await page.waitForTimeout(150);
  d1 = await dockState();
  check(!!(await page.$('#lucid-ruler-host')) && d1.on.includes('ruler'), 'dock turns the ruler on');
  await dockClick('ruler');
  await page.waitForTimeout(150);
  await page.keyboard.press('Escape');
  const sideAfterEsc = await shadow(() => document.getElementById('lucid-reader-host').shadowRoot.querySelector('.lucid-side').hidden);
  await page.keyboard.press('Escape');
  d1 = await dockState();
  check(sideAfterEsc && !(await page.$('#lucid-reader-host')) && d1 && !d1.on.includes('read'), 'Esc closes the panel, then reading view; the dock stays and updates');
  await page.mouse.move(600, 400);
  await page.waitForTimeout(700);
  d1 = await dockState();
  check(!d1.expanded, 'dock collapses when the mouse leaves');

  // Drag to the left edge: snaps there and remembers.
  await page.mouse.move(d1.dot.x, d1.dot.y);
  await page.mouse.down();
  await page.mouse.move(400, 250, { steps: 5 });
  await page.mouse.move(20, 200, { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(600, 400);
  await page.waitForTimeout(700);
  const d2 = await dockState();
  const savedDock = await sw.evaluate(async () => (await chrome.storage.local.get('dock')).dock);
  check(d2.left <= 12 && !d2.expanded && savedDock?.edge === 'left', `dragging snaps the dock to the nearest edge and saves it (${JSON.stringify(savedDock)}, left ${d2.left})`);
  // Bottom edge lays it out horizontally.
  await page.mouse.move(d2.dot.x, d2.dot.y);
  await page.mouse.down();
  await page.mouse.move(400, 500, { steps: 5 });
  await page.mouse.move(500, 705, { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(600, 300);
  await page.waitForTimeout(700);
  const d3 = await dockState();
  check(!d3.vertical && d3.top > 650, `dock on the bottom edge is horizontal (${JSON.stringify({ top: d3.top, vertical: d3.vertical })})`);

  // Fades when idle or reading, comes back on mouse move.
  await page.waitForTimeout(3300);
  const fadedIdle = (await dockState()).faded;
  await page.mouse.move(620, 320);
  const back = !(await dockState()).faded;
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(50);
  const fadedScroll = (await dockState()).faded;
  check(fadedIdle && back && fadedScroll, `dock fades while reading and returns on mouse move (${fadedIdle}, ${back}, ${fadedScroll})`);

  // × hides it for this page; using Lucid again brings it back.
  await dockClick('hide');
  const hidden = !(await page.$('#lucid-dock-host'));
  await send({ type: 'lucid:status' });
  await page.waitForTimeout(100);
  check(hidden && !!(await page.$('#lucid-dock-host')), 'dock can be hidden and comes back when Lucid is used again');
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
  check(!na.ok && /Couldn't find an article/.test(na.error) && !(await page3.$('#lucid-reader-host')), `non-article page gives a clear message (${na.error})`);
  await page3.close();

  // Popup renders without errors.
  const popup = await ctx.newPage();
  const errors = [];
  popup.on('pageerror', (e) => errors.push(e.message));
  await popup.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html`);
  await popup.waitForTimeout(300);
  const items = await popup.$$eval('#default-preset option', (els) => els.length);
  const settingsUi = await popup.$$eval('#ruler-mode, #dock-everywhere, #auto-open, #site-preset', (els) => els.length);
  check(settingsUi === 4, 'popup holds settings: site rules, ruler options, dock');
  check(errors.length === 0 && items >= 8, `popup lists presets (${items}) with no errors ${errors.join('; ')}`);
} finally {
  await ctx.close();
  server.close();
}
process.exit(failed ? 1 : 0);
