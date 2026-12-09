import { bestVoice, chunkText, getBrowserVoices, loadVoiceSettings, parseVoice, type VoiceSettings } from '../shared/voices';

// One interface for every voice, so read aloud can go paragraph by paragraph
// (and tint the paragraph) whichever voice is chosen.
export interface Speaker {
  label: string;
  rate: number;
  // Resolves when done or stopped. onWord: the word being spoken now (its
  // start and length in `text`), so it can be highlighted as it's read.
  speak(text: string, next?: string, onWord?: OnWord): Promise<void>;
  setRate(rate: number): void;
  stop(): void;
}

export type OnWord = (start: number, length: number) => void;

export class SpeakError extends Error {
  constructor(message: string, readonly needsKey = false) { super(message); }
}

// override: try another voice without saving it (the voice picker's preview).
export async function createSpeaker(lang: string, override?: Partial<VoiceSettings>): Promise<Speaker> {
  const settings = { ...(await loadVoiceSettings()), ...override };
  const v = parseVoice(settings.voice);
  if (v.kind === 'openai' || v.kind === 'elevenlabs') return premiumSpeaker(settings, v.name);
  return browserSpeaker(settings, lang);
}

// Rough speaking pace at speed 1 (about 165 words a minute), for voices that don't report words.
const CHARS_PER_SEC = 14.5;

async function browserSpeaker(settings: VoiceSettings, lang: string): Promise<Speaker> {
  const voices = await getBrowserVoices();
  const wanted = parseVoice(settings.voice);
  const voice = (wanted.kind === 'browser' && voices.find((x) => x.voiceURI === wanted.id)) || bestVoice(voices, lang);
  let stopped = false;
  let boundaries = false; // this voice reports words itself
  const sp: Speaker = {
    label: voice ? shortName(voice.name) : 'Browser voice',
    rate: settings.rate,
    async speak(text, _next, onWord) {
      let cursor = 0;
      for (const piece of chunkText(text)) {
        if (stopped) return;
        const found = text.indexOf(piece, cursor);
        const base = found >= 0 ? found : cursor;
        cursor = base + piece.length;
        await new Promise<void>((resolve, reject) => {
          const u = new SpeechSynthesisUtterance(piece);
          // The voice says which word it's on (most voices do; some never fire this).
          // Many voices (Chrome's online Google voices among them) never fire word
          // boundaries. Until one does, follow the words with a clock estimated from
          // the text's length and the speed; a real boundary takes over for good.
          let timer = 0;
          const stopClock = () => { if (timer) clearInterval(timer); timer = 0; };
          u.onstart = () => {
            if (!onWord || boundaries) return;
            const clock = wordClock(piece, (start, len) => onWord(base + start, len));
            const t0 = performance.now();
            const ms = (piece.length / (CHARS_PER_SEC * sp.rate)) * 1000;
            clock(0);
            timer = window.setInterval(() => { if (boundaries || stopped) return stopClock(); clock((performance.now() - t0) / ms); }, 60);
          };
          u.onboundary = (ev) => {
            if (ev.name !== 'word' || !onWord) return;
            boundaries = true; stopClock();
            const len = ev.charLength || (piece.slice(ev.charIndex).match(/^\S+/)?.[0].length ?? 0);
            if (len) onWord(base + ev.charIndex, len);
          };
          if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = lang;
          u.rate = sp.rate;
          u.onend = () => { stopClock(); resolve(); };
          u.onerror = (ev) => (stopClock(), ev.error === 'canceled' || ev.error === 'interrupted' ? resolve() : reject(new SpeakError(`Couldn't read aloud (${ev.error}).`)));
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
  const waiting = new Map<number, { resolve: () => void; reject: (e: Error) => void; words?: (f: number) => void }>();
  let nextId = 1;
  let stopped = false;
  port.onMessage.addListener((m: { type: string; id: number; error?: string; needsKey?: boolean; t?: number }) => {
    const w = waiting.get(m.id);
    if (!w) return;
    if (m.type === 'progress') { w.words?.(m.t ?? 0); return; }
    waiting.delete(m.id);
    if (m.type === 'end') w.resolve(); else w.reject(new SpeakError(m.error ?? "Couldn't read aloud.", !!m.needsKey));
  });
  port.onDisconnect.addListener(() => { for (const w of waiting.values()) w.resolve(); waiting.clear(); });
  const sp: Speaker = {
    label: name,
    rate: settings.rate,
    speak(text, next, onWord) {
      if (stopped) return Promise.resolve();
      const id = nextId++;
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject, words: onWord && wordClock(text, onWord) });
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

// Audio clips don't say which word is playing, only how far along they are.
// Spread the words over the clip by length (with a little extra for the pause
// after punctuation) and report the word at that point.
export function wordClock(text: string, onWord: OnWord): (fraction: number) => void {
  const words: { start: number; len: number; at: number }[] = [];
  let total = 0;
  for (const m of text.matchAll(/\S+/g)) {
    words.push({ start: m.index!, len: m[0].length, at: total });
    total += m[0].length + 1 + (/[.!?;:]["')\]]*$/.test(m[0]) ? 6 : /,["')\]]*$/.test(m[0]) ? 3 : 0);
  }
  let last = -1;
  return (fraction) => {
    if (!words.length) return;
    const pos = Math.max(0, Math.min(1, fraction)) * total;
    let i = last < 0 ? 0 : last;
    if (words[i].at > pos) i = 0;
    while (i + 1 < words.length && words[i + 1].at <= pos) i++;
    if (i === last) return;
    last = i;
    onWord(words[i].start, words[i].len);
  };
}

// "Microsoft Aria Online (Natural) - English (United States)" -> "Aria (Natural)"
export function shortName(name: string): string {
  const m = name.match(/^Microsoft (\w+) Online \(Natural\)/);
  if (m) return `${m[1]} (Natural)`;
  return name.replace(/ - .*$/, '');
}
