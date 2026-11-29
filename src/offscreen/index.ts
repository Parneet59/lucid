// Plays premium read-aloud clips sent by the service worker, one at a time.
let audio: HTMLAudioElement | null = null;
let current: { session: string; id: number } | null = null;

function report(event: 'end' | 'error', error?: string): void {
  if (!current) return;
  const c = current;
  current = null;
  void chrome.runtime.sendMessage({ type: 'lucid:ttsEvent', ...c, event, error }).catch(() => {});
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.target !== 'lucid-offscreen') return;
  if (msg.type === 'play') {
    audio?.pause();
    current = { session: msg.session, id: msg.id };
    audio = new Audio(`data:${msg.mime};base64,${msg.data}`);
    audio.playbackRate = msg.rate || 1;
    audio.onended = () => report('end');
    audio.onerror = () => report('error', "Couldn't play the audio.");
    audio.play().catch((err) => report('error', `Couldn't play the audio (${err.message}).`));
  } else if (msg.type === 'stop' && current?.session === msg.session) {
    audio?.pause();
    audio = null;
    current = null;
  } else if (msg.type === 'rate' && current?.session === msg.session && audio) {
    audio.playbackRate = msg.rate;
  }
});
