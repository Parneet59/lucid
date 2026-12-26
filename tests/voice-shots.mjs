// Settings window, Voice & audio: Browser voices, OpenAI with no key, OpenAI with a key.
// Usage: node tests/voice-shots.mjs <outDir> [distDir]
import { chromium } from 'playwright';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const out = process.argv[2] ?? 'test-results/voice';
const dist = path.resolve(process.argv[3] ?? 'dist');
mkdirSync(out, { recursive: true });
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), {
  channel: 'chromium', headless: true, viewport: { width: 420, height: 900 },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
const ext = `chrome-extension://${new URL(sw.url()).host}`;
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(String(e)));
const open = async () => {
  await sw.evaluate(() => chrome.storage.session.set({ settingsTokens: ['shot'] }));
  await p.goto('about:blank'); await p.goto(`${ext}/options.html?embed=1#shot`); await p.waitForTimeout(1800);
  await p.evaluate(() => document.getElementById('pane-voice').scrollIntoView());
};
const shot = (n) => p.screenshot({ path: path.join(out, `${n}.png`) });
await open(); await shot('1-browser-voices');
// The provider list: open with the keyboard, move, Esc closes the list only (not the window).
await p.focus('#pane-voice .lb-button'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); await shot('1b-provider-list-open');
const lb = await p.evaluate(() => ({ open: !document.querySelector('#pane-voice .lb-list').hidden, tags: [...document.querySelectorAll('#pane-voice .lb-option')].map((o) => o.textContent) }));
await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
const picked = await p.evaluate(() => document.getElementById('voice-provider').value);
await p.focus('#pane-voice .lb-button'); await p.keyboard.press('Enter'); await p.waitForTimeout(200); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
const escd = await p.evaluate(() => ({ listOpen: !document.querySelector('#pane-voice .lb-list').hidden, focus: document.activeElement?.className }));
await p.click('#pane-voice .lb-button'); await p.waitForTimeout(200); await p.mouse.click(400, 880); await p.waitForTimeout(200);
const outsideClosed = await p.evaluate(() => document.querySelector('#pane-voice .lb-list').hidden);
console.log(JSON.stringify({ lb, picked, escd, outsideClosed }));
await p.evaluate(() => { const s = document.getElementById('voice-provider'); s.value = 'browser'; s.dispatchEvent(new Event('change')); }); await p.waitForTimeout(300);
await p.evaluate(() => document.getElementById('pane-ai').scrollIntoView()); await p.click('.lb:has(#provider) .lb-button'); await p.waitForTimeout(300); await shot('5-ai-provider-list-open'); await p.keyboard.press('Escape');
await p.evaluate(() => document.getElementById('pane-voice').scrollIntoView());
await p.selectOption('#voice-provider', 'openai'); await p.waitForTimeout(300); await shot('2-openai-no-key');
await sw.evaluate(() => chrome.storage.local.set({ ttsKeys: { openai: 'sk-test' } }));
await open(); await p.selectOption('#voice-provider', 'openai'); await p.waitForTimeout(500); await shot('3-openai-with-key');
await p.selectOption('#voice-provider', 'browser'); await p.waitForTimeout(400); await shot('4-back-to-browser');
console.log(errors.length ? errors.join('\n') : 'no page errors');
await ctx.close();
