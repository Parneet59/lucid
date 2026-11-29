import { bestVoice, chunkText, getBrowserVoices, loadVoiceSettings, parseVoice, type VoiceSettings } from '../shared/voices';

// One interface for every voice, so read aloud can go paragraph by paragraph
// (and tint the paragraph) whichever voice is chosen.
export interface Speaker {
  label: string;
  rate: number;
  speak(text: string, next?: string): Promise<void>; // resolves when done or stopped
  setRate(rate: number): void;
  stop(): void;
}

export class SpeakError extends Error {
  constructor(message: string, readonly needsKey = false) { super(message); }
}

export async function createSpeaker(lang: string): Promise<Speaker> {
  const settings = await loadVoiceSettings();
  const v = parseVoice(settings.voice);
  if (v.kind === 'openai' || v.kind === 'elevenlabs') return premiumSpeaker(settings, v.name);
  return browserSpeaker(settings, lang);
}

async function browserSpeaker(settings: VoiceSettings, lang: string): Promise<Speaker> {
  const voices = await getBrowserVoices();
  const wanted = parseVoice(settings.voice);
  const voice = (wanted.kind === 'browser' && voices.find((x) => x.voiceURI === wanted.id)) || bestVoice(voices, lang);
  let stopped = false;
  const sp: Speaker = {
    label: voice ? shortName(voice.name) : 'Browser voice',
    rate: settings.rate,
    async speak(text) {
      for (const piece of chunkText(text)) {
        if (stopped) return;
        await new Promise<void>((resolve, reject) => {
          const u = new SpeechSynthesisUtterance(piece);
          if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = lang;
          u.rate = sp.rate;
          u.onend = () => resolve();
          u.onerror = (ev) => (ev.error === 'canceled' || ev.error === 'interrupted' ? resolve() : reject(new SpeakError(`Couldn't read aloud (${ev.error}).`)));
          speechSynthesis.speak(u);
        });
      }
    },
    setRate(r) { sp.rate = r; }, // takes effect from the next sentence
    stop() { stopped = true; speechSynthesis.cancel(); },
  };
  speechSynthesis.cancel();
  return sp;
}

function premiumSpeaker(settings: VoiceSettings, name: string): Speaker {
  const port = chrome.runtime.connect({ name: 'lucid-tts' });
  const waiting = new Map<number, { resolve: () => void; reject: (e: Error) => void }>();
  let nextId = 1;
  let stopped = false;
  port.onMessage.addListener((m: { type: string; id: number; error?: string; needsKey?: boolean }) => {
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.type === 'end') w.resolve(); else w.reject(new SpeakError(m.error ?? "Couldn't read aloud.", !!m.needsKey));
  });
  port.onDisconnect.addListener(() => { for (const w of waiting.values()) w.resolve(); waiting.clear(); });
  const sp: Speaker = {
    label: name,
    rate: settings.rate,
    speak(text, next) {
      if (stopped) return Promise.resolve();
      const id = nextId++;
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        port.postMessage({ type: 'speak', id, voice: settings.voice, text, next, rate: sp.rate });
      });
    },
    setRate(r) { sp.rate = r; port.postMessage({ type: 'rate', rate: r }); },
    stop() {
      if (stopped) return;
      stopped = true;
      port.postMessage({ type: 'stop' });
      for (const w of waiting.values()) w.resolve();
      waiting.clear();
      port.disconnect();
    },
  };
  return sp;
}

// "Microsoft Aria Online (Natural) - English (United States)" -> "Aria (Natural)"
export function shortName(name: string): string {
  const m = name.match(/^Microsoft (\w+) Online \(Natural\)/);
  if (m) return `${m[1]} (Natural)`;
  return name.replace(/ - .*$/, '');
}
