// The microphone in the AI chat's question box (user, 2026-12-26). What you say appears in the box as you speak, to
// read over and send yourself. It stops by itself when you do.
import { ph } from '../shared/hugeicons';
import { recognizer } from '../shared/speech';
import { h } from './dom';

export interface Mic { button: HTMLButtonElement; note: HTMLElement; cancel(): void }

const WHY: Record<string, string> = {
  'no-speech': "Lucid didn't hear anything. Select the microphone and try again.",
  'audio-capture': "Lucid couldn't find a microphone. Check that one is connected and turned on.",
  'not-allowed': "Your computer or browser is blocking the microphone. Check its microphone settings.",
  network: "Couldn't reach the speech service. Check your connection, or type your question.",
  'service-not-allowed': "Voice input isn't available in this browser. Type your question instead.",
  'language-not-supported': "This language isn't available for voice input. Choose another in Settings → AI tools.",
};

// null where the browser has no speech recognition: no button then. `before`: quiet any reading aloud first.
export function createMic(input: HTMLInputElement, before: () => void): Mic | null {
  if (!recognizer()) return null;
  const button = h('button', { type: 'button', class: 'lucid-mic' }) as HTMLButtonElement;
  const note = h('p', { class: 'lucid-voice-note', role: 'status', hidden: true });
  const placeholder = input.placeholder;
  let port: chrome.runtime.Port | null = null;

  const paint = (on: boolean) => {
    button.innerHTML = ph(on ? 'stop-fill' : 'microphone', on ? 16 : 18); // fixed markup
    button.title = on ? 'Stop listening' : 'Speak your question';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(on));
    input.placeholder = on ? 'Listening…' : placeholder;
  };
  const say = (text: string) => { note.textContent = text; note.hidden = !text; };
  const close = () => { const p = port; port = null; p?.disconnect(); paint(false); };

  const start = () => {
    before();
    say('');
    const typed = input.value.trim();
    const p = port = chrome.runtime.connect({ name: 'lucid-dictate' });
    p.onMessage.addListener((m: { type: string; text?: string; error?: string }) => {
      if (port !== p) return;
      if (m.type === 'setup') say('Finish setting up voice input in the Lucid window.');
      else if (m.type === 'start') { say(''); paint(true); }
      else if (m.type === 'text') { input.value = [typed, m.text].filter(Boolean).join(' '); input.scrollLeft = input.scrollWidth; }
      else if (m.type === 'error') { close(); say(WHY[m.error ?? ''] ?? "Voice input stopped. Try again, or type your question."); }
      else if (m.type === 'end') { close(); say(''); input.focus({ preventScroll: true }); }
    });
    p.onDisconnect.addListener(() => { if (port === p) { port = null; paint(false); say(''); } });
  };
  button.addEventListener('click', () => {
    if (!port) start();
    else if (button.getAttribute('aria-pressed') === 'true') port.postMessage({ type: 'stop' });
    else { close(); say(''); start(); } // still setting up: asks again, which brings the window back
  });
  input.addEventListener('input', () => { if (port) { close(); say(''); } }); // typing takes over
  paint(false);
  return { button, note, cancel: () => { if (port) close(); say(''); } };
}
