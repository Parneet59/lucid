// The "Lucid is active" cue (user, 2026-12-14): a small green dot on the toolbar icon,
// on tabs where Lucid is running (after a click on the icon, or everywhere when
// "Lucid on every site" is on). Drawn into the icon per tab; the L keeps its colours.
const GREEN = '#16a34a';
const SCALE = 0.72; // the L's size while the dot shows
let cache: Record<number, ImageData> | null = null;

async function dotted(): Promise<Record<number, ImageData>> {
  if (cache) return cache;
  const out: Record<number, ImageData> = {};
  for (const size of [16, 32]) {
    // Drawn from the 128px icon so the smaller L stays crisp.
    const blob = await (await fetch(chrome.runtime.getURL('icons/icon-128.png'))).blob();
    const img = await createImageBitmap(blob);
    const c = new OffscreenCanvas(size, size);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    // User: the dot hid half the logo. The L shrinks toward the top-left to make room,
    // and the dot sits in the bottom-right corner, only just touching the L.
    const s = size * SCALE;
    g.drawImage(img, 0, 0, s, s);
    const r = size * 0.23, cx = size - r, cy = size - r;
    // A clear ring around the dot, so it reads on light and dark toolbars alike.
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.arc(cx, cy, r + size * 0.06, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = GREEN;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    out[size] = g.getImageData(0, 0, size, size);
  }
  cache = out;
  return out;
}

export async function markActive(tabId: number, on: boolean): Promise<void> {
  try {
    if (on) await chrome.action.setIcon({ tabId, imageData: await dotted() });
    else await chrome.action.setIcon({ tabId, path: { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png', 48: 'icons/icon-48.png' } });
  } catch { /* the tab went away */ }
}

// After each page load (or same-page navigation), ask the tab whether Lucid is running there.
export function watchActiveTabs(): void {
  chrome.tabs.onUpdated.addListener((tabId, info) => {
    if (info.status !== 'complete') return;
    chrome.tabs.sendMessage(tabId, { type: 'lucid:status' }).then(
      (res) => void markActive(tabId, !!res?.ok),
      () => void markActive(tabId, false),
    );
  });
}
