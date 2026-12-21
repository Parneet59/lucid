// Renders the Lucid mark (static/icons/mark.svg) to the toolbar/extension icon PNGs on a transparent
// canvas (no halo from a page background). Usage: node scripts/icons.mjs
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
const svg = readFileSync('static/icons/mark.svg', 'utf8');
const b = await chromium.launch({ channel: 'chromium' });
const p = await b.newPage();
for (const n of [16, 32, 48, 128]) {
  const data = await p.evaluate(async ([svg, n]) => {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,' + btoa(svg);
    await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, n, n);
    return c.toDataURL('image/png').split(',')[1];
  }, [svg, n]);
  writeFileSync(`static/icons/icon-${n}.png`, Buffer.from(data, 'base64'));
}
await b.close();
