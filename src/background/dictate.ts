// Voice input: passes a spoken question from Lucid's hidden page (offscreen/dictate.ts) to the AI chat that asked for it.
import { loadVoiceInput } from '../shared/speech';
import { ensureOffscreen, releaseOffscreen, toOffscreen } from './tts';

const ports = new Map<string, chrome.runtime.Port>();
let next = 1;
let waiting: string | null = null; // the chat that's waiting for the setup window
let setupWindow: number | undefined;

export const isDictating = () => ports.size > 0;

async function start(id: string): Promise<void> {
  const voice = await loadVoiceInput();
  if (!ports.has(id)) return;
  if (!voice) return askSetup(id);
  await ensureOffscreen();
  await toOffscreen({ type: 'dictate', id, voice });
}

async function askSetup(id: string): Promise<void> {
  waiting = id;
  ports.get(id)?.postMessage({ type: 'setup' });
  await openVoiceSetup();
}

// Chrome shows its microphone question for Lucid (and not for the website) only on a page of Lucid's own.
export async function openVoiceSetup(): Promise<void> {
  if (setupWindow !== undefined && await chrome.windows.update(setupWindow, { focused: true }).catch(() => null)) return;
  const w = await chrome.windows.create({ url: chrome.runtime.getURL('voice-setup.html'), type: 'popup', width: 480, height: 520 });
  setupWindow = w?.id;
}

chrome.windows.onRemoved.addListener((id) => {
  if (id !== setupWindow) return;
  setupWindow = undefined;
  if (waiting) ports.get(waiting)?.postMessage({ type: 'end' });
  waiting = null;
});

export function voiceReady(): void {
  const id = waiting;
  waiting = null;
  if (id && ports.has(id)) void start(id);
}

export function handleDictatePort(port: chrome.runtime.Port): void {
  const id = `d${Date.now()}-${next++}`;
  ports.set(id, port);
  port.onMessage.addListener((m: { type: string }) => { if (m.type === 'stop') void toOffscreen({ type: 'dictateStop', id }); });
  port.onDisconnect.addListener(() => {
    ports.delete(id);
    if (waiting === id) waiting = null;
    void toOffscreen({ type: 'dictateCancel', id });
    releaseOffscreen();
  });
  void start(id).catch(() => { if (ports.has(id)) port.postMessage({ type: 'error', error: 'service-not-allowed' }); });
}

export function handleDictateEvent(msg: { id: string; event: string; text?: string; error?: string }): void {
  if (msg.event === 'setup') { if (ports.has(msg.id)) void askSetup(msg.id); return; }
  ports.get(msg.id)?.postMessage({ type: msg.event, text: msg.text, error: msg.error });
}
