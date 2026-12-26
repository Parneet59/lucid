// The Reader View button: "Start reading >" and "< Back to the original page" cross-fade with a short glide.
// Samples frames mid-transition both ways and with reduced motion, and saves a film strip.
// Usage: node tests/cta-motion.mjs <outDir>
import { chromium } from 'playwright';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const out = process.argv[2] ?? 'test-results/cta'; mkdirSync(out, { recursive: true });
const dist = path.resolve('dist');
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) fails++; };
for (const reduce of [false, true]) {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'lucid-')), {
    channel: 'chromium', headless: true, reducedMotion: reduce ? 'reduce' : 'no-preference', colorScheme: process.env.SCHEME === 'dark' ? 'dark' : 'light',
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  });
  const [sw] = ctx.serviceWorkers().length ? ctx.serviceWorkers() : [await ctx.waitForEvent('serviceworker')];
  await sw.evaluate(() => chrome.storage.local.set({ tourSeen: true })); // no first-time tips
  const p = await ctx.newPage();
  await p.setViewportSize({ width: 360, height: 260 });
  await p.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html`);
  await p.waitForTimeout(600);
  // Stand-in for an article page: enable the button so it shows as it does there.
  await p.evaluate(() => { const b = document.getElementById('reader'); b.disabled = false; document.getElementById('reader-card').classList.remove('off'); });
  await p.waitForTimeout(300);
  const box = await p.evaluate(() => { const r = document.getElementById('reader').getBoundingClientRect(); return { x: r.x - 8, y: r.y - 8, width: r.width + 16, height: r.height + 16 }; });
  const state = () => p.evaluate(() => {
    const b = document.getElementById('reader'); const g = b.querySelector('.lbl-go'); const k = b.querySelector('.lbl-back');
    const cs = (el) => ({ o: +getComputedStyle(el).opacity, x: parseFloat(getComputedStyle(el).translate) || 0 });
    return { bg: getComputedStyle(b).backgroundColor, go: cs(g), back: cs(k) };
  });
  const frames = [];
  const s0 = await state();
  for (const on of [true, false]) {
    await p.evaluate((on) => document.getElementById('reader').setAttribute('aria-pressed', String(on)), on);
    for (const t of [60, 130, 400]) {
      // Freeze the transitions at t ms, so the sample doesn't depend on timing.
      if (t < 400) await p.evaluate((t) => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = t; }), t);
      else await p.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
      const st = await state(); frames.push({ on, t, st });
      if (!reduce) await p.screenshot({ path: path.join(out, `cta-${on ? 'open' : 'close'}-${t}.png`), clip: box });
    }
  }
  const first = frames.find((f) => f.on && f.t === 60).st;
  const mid = frames.find((f) => f.on && f.t === 130).st;
  const end = frames.find((f) => f.on && f.t === 400).st;
  const back = frames.find((f) => !f.on && f.t === 400).st;
  const tag = reduce ? 'reduced motion' : 'normal motion';
  check(end.bg === s0.bg, `${tag}: same color in both states (${s0.bg} / ${end.bg})`);
  check(end.go.o === 0 && end.back.o === 1 && back.go.o === 1 && back.back.o === 0, `${tag}: labels swap fully each way`);
  check(first.go.o > 0 && first.go.o < 1, `${tag}: it fades, not snaps (${JSON.stringify(first)})`);
  if (!reduce) check(first.back.o === 0 && mid.back.o > 0, `${tag}: Start reading leaves first, then Back comes in (${JSON.stringify({ first, mid })})`);
  check(reduce ? first.go.x === 0 && mid.back.x === 0 : first.go.x > 0 && mid.back.x < 0, `${tag}: ${reduce ? 'no movement' : 'Start reading glides right, Back glides in from the left'} (${JSON.stringify({ first, mid })})`);
  await ctx.close();
}
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
