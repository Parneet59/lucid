import { isDictating } from './dictate';
import {
  ELEVENLABS_MODEL, OPENAI_TTS_MODEL, TTS_INFO, TTS_ORIGINS, loadTtsKeys, parseVoice, type TtsProvider,
} from '../shared/voices';

// Premium read-aloud: the service worker calls ElevenLabs or OpenAI with the
// user's key, and an offscreen document plays the audio (so page CSP and
// autoplay rules never get in the way). Browser voices are spoken in the page.

export interface SynthAudio { data: string; mime: string } // base64

class TtsError extends Error {
  constructor(message: string, readonly needsKey = false, readonly detail = '') { super(message); }
}

const cache = new Map<string, Promise<SynthAudio>>();
const CACHE_MAX = 12;

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function request(provider: TtsProvider, voiceId: string, text: string, key: string): Promise<Response> {
  if (provider === 'openai') {
    return fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: OPENAI_TTS_MODEL, voice: voiceId, input: text, response_format: 'mp3' }),
    });
  }
  return fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: ELEVENLABS_MODEL }),
  });
}

async function describe(provider: TtsProvider, res: Response): Promise<TtsError> {
  const label = TTS_INFO[provider].label;
  let detail = '';
  try {
    const body = await res.json();
    const d = body?.error?.message ?? body?.detail?.message ?? body?.detail ?? body?.error ?? '';
    detail = (typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 160);
  } catch { /* not JSON */ }
  if (res.status === 401 || res.status === 403) return new TtsError(`${label} rejected the API key. Check it in Lucid Settings.`, true);
  if (res.status === 429) return new TtsError(`${label} says you're over the rate limit or out of credits.`);
  // The service's own words go to Settings' preview only, never into a page.
  return new TtsError(`${label} voice failed (error ${res.status}). Try again.`, false, detail);
}

async function keyFor(provider: TtsProvider): Promise<string> {
  const key = (await loadTtsKeys())[provider];
  const label = TTS_INFO[provider].label;
  if (!key) throw new TtsError(`Add your ${label} key in Lucid Settings to use this voice.`, true);
  if (!(await chrome.permissions.contains({ origins: [TTS_ORIGINS[provider]] }))) {
    throw new TtsError(`Lucid needs permission to reach ${label}. Save the key again in Lucid Settings.`, true);
  }
  return key;
}

export function synth(voice: string, text: string): Promise<SynthAudio> {
  const v = parseVoice(voice);
  if (v.kind !== 'openai' && v.kind !== 'elevenlabs') return Promise.reject(new TtsError('Not a premium voice.'));
  const cacheKey = `${voice}\n${text}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  const p = (async () => {
    const key = await keyFor(v.kind as TtsProvider);
    let res: Response;
    if (!navigator.onLine) throw new TtsError("You're offline. Connect to the internet, or pick a voice on this computer.");
    try { res = await request(v.kind as TtsProvider, v.id, text, key); } catch (err) {
      throw new TtsError(`Couldn't reach ${TTS_INFO[v.kind as TtsProvider].label}. Check your connection.`, false, (err as Error).message);
    }
    if (!res.ok) throw await describe(v.kind as TtsProvider, res);
    return { data: toBase64(await res.arrayBuffer()), mime: res.headers.get('content-type')?.split(';')[0] || 'audio/mpeg' };
  })();
  cache.set(cacheKey, p);
  p.catch(() => cache.delete(cacheKey));
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  return p;
}

export async function elevenLabsVoices(): Promise<{ id: string; name: string; category?: string }[]> {
  const key = await keyFor('elevenlabs');
  const res = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': key } });
  if (!res.ok) throw await describe('elevenlabs', res);
  const body = await res.json() as { voices?: { voice_id: string; name: string; category?: string }[] };
  return (body.voices ?? []).map((v) => ({ id: v.voice_id, name: v.name, category: v.category }));
}

// ---------- offscreen player ----------

let creating: Promise<void> | null = null;
let closing = 0;

// The hidden page: plays premium voices here, and listens for voice input (dictate.ts).
export async function ensureOffscreen(): Promise<void> {
  clearTimeout(closing);
  const contexts = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] });
  if (contexts.length) return;
  creating ??= chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK, chrome.offscreen.Reason.USER_MEDIA],
    justification: 'Plays read-aloud audio from premium voices, and turns a spoken question into text.',
  }).finally(() => { creating = null; });
  await creating;
}

// Nothing playing or listening: the hidden page goes, so nothing of Lucid's is left able to use the microphone.
export function releaseOffscreen(): void {
  clearTimeout(closing);
  closing = setTimeout(() => {
    if (!sessions.size && !isDictating()) void chrome.offscreen.closeDocument().catch(() => {}); // (already gone)
  }, 2000) as unknown as number;
}

export const toOffscreen = (msg: Record<string, unknown>) => chrome.runtime.sendMessage({ target: 'lucid-offscreen', ...msg }).catch(() => {});

// Ports from the reader: one per read-aloud session.
type Listener = (e: { id: number; event: 'end' | 'error' | 'progress'; error?: string; t?: number }) => void;
const sessions = new Map<string, Listener>();
let nextSession = 1;

export function handleTtsPort(port: chrome.runtime.Port): void {
  const session = `s${nextSession++}`;
  let closed = false;
  const post = (m: unknown) => { if (!closed) port.postMessage(m); };
  sessions.set(session, (e) => post({ type: e.event, id: e.id, error: e.error, t: e.t }));
  port.onDisconnect.addListener(() => {
    closed = true;
    sessions.delete(session);
    void toOffscreen({ type: 'stop', session });
    releaseOffscreen();
  });
  port.onMessage.addListener(async (m: { type: string; id: number; voice: string; text: string; next?: string; rate: number }) => {
    if (m.type === 'stop') { void toOffscreen({ type: 'stop', session }); return; }
    if (m.type === 'rate') { void toOffscreen({ type: 'rate', session, rate: m.rate }); return; }
    if (m.type !== 'speak') return;
    try {
      const audio = await synth(m.voice, m.text);
      if (m.next) synth(m.voice, m.next).catch(() => {}); // fetch the next paragraph while this one plays
      if (closed) return;
      await ensureOffscreen();
      await toOffscreen({ type: 'play', session, id: m.id, rate: m.rate, ...audio });
    } catch (err) {
      post({ type: 'error', id: m.id, error: (err as Error).message, needsKey: err instanceof TtsError && err.needsKey });
    }
  });
}

// Offscreen document reports when a clip ends or fails.
export function handleOffscreenEvent(msg: { session: string; id: number; event: 'end' | 'error' | 'progress'; error?: string; t?: number }): void {
  sessions.get(msg.session)?.(msg);
}
