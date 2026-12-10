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
await p.selectOption('#voice-provider', 'openai'); await p.waitForTimeout(300); await shot('2-openai-no-key');
await sw.evaluate(() => chrome.storage.local.set({ ttsKeys: { openai: 'sk-test' } }));
await open(); await p.selectOption('#voice-provider', 'openai'); await p.waitForTimeout(500); await shot('3-openai-with-key');
await p.selectOption('#voice-provider', 'browser'); await p.waitForTimeout(400); await shot('4-back-to-browser');
console.log(errors.length ? errors.join('\n') : 'no page errors');
await ctx.close();
