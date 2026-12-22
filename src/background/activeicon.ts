// The "Lucid is active" cue (user, 2026-12-14): a small green dot on the toolbar icon,
// on tabs where Lucid is running (after a click on the icon, or everywhere when
// "Lucid on every site" is on). Drawn into the icon per tab; the L keeps its colors.
const GREEN = '#15803d'; // a darker green (user, 2026-12-22); the popup's Reader View dot uses the same
let cache: Record<number, ImageData> | null = null;

async function dotted(): Promise<Record<number, ImageData>> {
  if (cache) return cache;
  const out: Record<number, ImageData> = {};
  for (const size of [16, 32]) {
    const blob = await (await fetch(chrome.runtime.getURL(`icons/icon-${size}.png`))).blob();
    const img = await createImageBitmap(blob);
    const c = new OffscreenCanvas(size, size);
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0, size, size);
    const r = size * 0.18, cx = size - r, cy = size - r; // tucked into the bottom-right corner; the L is never scaled or moved (user)
    // A clear ring around the dot, so it reads on light and dark toolbars alike.
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.arc(cx, cy, r + size * 0.08, 0, Math.PI * 2); g.fill();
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
