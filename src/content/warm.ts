// When the selection toolbar appears, ask Lucid's background to get ready (wake up,
// load the AI choice, open the connection to the AI service) before a button is
// pressed. Nothing is sent to the AI service, and no text leaves the page.
let last = 0;
export function warmAi(): void {
  const now = Date.now();
  if (now - last < 20_000) return;
  last = now;
  void chrome.runtime.sendMessage({ type: 'lucid:warm' }).catch(() => {});
}
