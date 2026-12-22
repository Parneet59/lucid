import { getSecret, setSecret } from './secrets';
// Read-aloud voices: the browser's own voices (ranked so the best one is the
// default) plus premium voices through the user's own ElevenLabs or OpenAI key.

export type TtsProvider = 'openai' | 'elevenlabs';

// voice: '' = automatic (best browser voice for the page language),
// 'browser:<voiceURI>', 'openai:<voice>', 'elevenlabs:<voiceId>|<name>'.
// highlight: how the text follows the voice: the word being read (default), its sentence, or off.
// (User, 2026-12-11: only the word, no tint on the paragraph or sentence around it. 'adaptive' is gone.)
export type VoiceHighlight = 'word' | 'sentence' | 'off';
export const HIGHLIGHTS: [VoiceHighlight, string, string][] = [
  ['word', 'Word', ''],
  ['sentence', 'Sentence', ''],
  ['off', 'Off', ''],
];
export interface VoiceSettings { voice: string; rate: number; highlight: VoiceHighlight }
export interface TtsKeys { openai?: string; elevenlabs?: string }

export const DEFAULT_VOICE: VoiceSettings = { voice: '', rate: 1, highlight: 'word' };
export const RATES = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

export const TTS_ORIGINS: Record<TtsProvider, string> = {
  openai: 'https://api.openai.com/*',
  elevenlabs: 'https://api.elevenlabs.io/*',
};

export const TTS_INFO: Record<TtsProvider, { label: string; keyUrl: string; keyHint: string }> = {
  elevenlabs: { label: 'ElevenLabs', keyUrl: 'https://elevenlabs.io/app/settings/api-keys', keyHint: 'sk_…' },
  openai: { label: 'OpenAI', keyUrl: 'https://platform.openai.com/api-keys', keyHint: 'sk-…' },
};

// gpt-4o-mini-tts voices.
export const OPENAI_VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'];
export const OPENAI_TTS_MODEL = 'gpt-4o-mini-tts';
export const ELEVENLABS_MODEL = 'eleven_multilingual_v2';

const VOICE_KEY = 'voice';

export async function loadVoiceSettings(): Promise<VoiceSettings> {
  const v = (await chrome.storage.local.get(VOICE_KEY))[VOICE_KEY] as Partial<VoiceSettings> | undefined;
  const out = { ...DEFAULT_VOICE, ...v };
  if (!HIGHLIGHTS.some(([id]) => id === out.highlight)) out.highlight = 'word'; // incl. the old 'adaptive'
  return out;
}

export async function saveVoiceSettings(patch: Partial<VoiceSettings>): Promise<VoiceSettings> {
  const next = { ...(await loadVoiceSettings()), ...patch };
  await chrome.storage.local.set({ [VOICE_KEY]: next });
  return next;
}

// Voice keys live in shared/secrets.ts: Lucid's background and Settings only.
export async function loadTtsKeys(): Promise<TtsKeys> {
  const [openai, elevenlabs] = await Promise.all([getSecret('tts:openai'), getSecret('tts:elevenlabs')]);
  return { ...(openai ? { openai } : {}), ...(elevenlabs ? { elevenlabs } : {}) };
}

export async function saveTtsKey(provider: TtsProvider, key: string | null): Promise<void> {
  await setSecret(`tts:${provider}`, key);
}

// What a page may know: which voice keys are set, never the keys.
export type TtsKeysSet = Record<TtsProvider, boolean>;
export async function ttsKeysSet(): Promise<TtsKeysSet> {
  try {
    const r = await chrome.runtime.sendMessage({ type: 'lucid:ttsKeysSet' }) as { set?: TtsKeysSet } | undefined;
    return r?.set ?? { openai: false, elevenlabs: false };
  } catch { return { openai: false, elevenlabs: false }; }
}

export interface ParsedVoice { kind: 'auto' | 'browser' | TtsProvider; id: string; name: string }

export function parseVoice(v: string): ParsedVoice {
  if (!v) return { kind: 'auto', id: '', name: 'Automatic' };
  const i = v.indexOf(':');
  const kind = v.slice(0, i) as ParsedVoice['kind'];
  const rest = v.slice(i + 1);
  if (kind === 'elevenlabs') {
    const [id, name] = rest.split('|');
    return { kind, id, name: name || id };
  }
  if (kind === 'openai') return { kind, id: rest, name: rest[0].toUpperCase() + rest.slice(1) };
  return { kind: 'browser', id: rest, name: rest };
}

// ---------- ranking browser voices ----------

type VoiceLike = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'voiceURI' | 'localService' | 'default'>;

// Lower is better. Edge's online "Natural" voices are the best built-in voices
// in any browser; Chrome's "Google" voices come next; then OS premium voices.
export function voiceTier(v: VoiceLike): number {
  if (/natural/i.test(v.name)) return 0;
  if (/^google/i.test(v.name)) return 1;
  if (/premium|enhanced|neural/i.test(v.name)) return 2;
  if (!v.localService) return 3;
  return 4;
}

export const TIER_LABEL = ['Natural', 'Google', 'Enhanced', 'Online', 'Standard'];

function langScore(v: VoiceLike, lang: string): number {
  const a = v.lang.toLowerCase().replace('_', '-');
  const b = lang.toLowerCase();
  if (a === b) return 0;
  if (a.split('-')[0] === b.split('-')[0]) return 1;
  return 2;
}

// All voices, best first: language match, then tier, then the OS default.
export function rankVoices<T extends VoiceLike>(voices: T[], lang: string): T[] {
  return [...voices].sort((x, y) =>
    Math.min(langScore(x, lang), 2) - Math.min(langScore(y, lang), 2)
    || voiceTier(x) - voiceTier(y)
    || langScore(x, lang) - langScore(y, lang)
    || Number(y.default) - Number(x.default)
    || x.name.localeCompare(y.name));
}

export function bestVoice<T extends VoiceLike>(voices: T[], lang: string): T | undefined {
  return rankVoices(voices, lang)[0];
}

// The "best" group for a picker: top-tier voices (tiers 0-2) in the reader's language.
export function bestGroup<T extends VoiceLike>(voices: T[], lang: string, max = 12): T[] {
  return rankVoices(voices, lang).filter((v) => langScore(v, lang) < 2 && voiceTier(v) <= 2).slice(0, max);
}

// Voices load asynchronously in Chrome; wait briefly for them.
export function getBrowserVoices(timeout = 1500): Promise<SpeechSynthesisVoice[]> {
  const now = speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => { speechSynthesis.removeEventListener('voiceschanged', done); resolve(speechSynthesis.getVoices()); };
    speechSynthesis.addEventListener('voiceschanged', done);
    setTimeout(done, timeout);
  });
}

// Where a sentence ends: . ! ? … with any closing quotes and brackets, then the citation markers that
// belong to it: [1][2], [citation needed], a page number after one ([5]: 12), or bare superscript
// numbers (word.12). It must be followed by a space and not by a lowercase word, so "e.g. when" and
// '"Why?" she asked' don't end one, nor does the point in 3.5. Chinese and Japanese need no space.
const CITES = String.raw`(?:\s?\[[^\[\]]{1,40}\](?::\s?\d+(?:[,–-]\s?\d+)*)?)*`;
const SENTENCE_END = new RegExp(
  String.raw`[.!?…]+["'”’»)\]]*(?:(?<=\p{L}[.!?…]["'”’»)\]]*)\d{1,3}(?:[,–-]\d{1,3})*)?${CITES}(?=\s+[^\s\p{Ll}]|\s*$)`
  + String.raw`|[。！？]+["'”’»)\]」』）]*${CITES}`, 'gu');

// The sentence around the character at `pos`, as [start, end) in `text`.
export function sentenceAt(text: string, pos: number): [number, number] {
  let start = 0;
  for (const m of text.matchAll(SENTENCE_END)) {
    const end = m.index! + m[0].length;
    if (end > pos) return [start, end];
    start = end + text.slice(end).search(/\S|$/);
  }
  return [start, Math.max(start + 1, text.trimEnd().length)];
}

// Splits text into sentence-sized pieces. Chrome's online voices stop after
// about 15 seconds of speech, so long paragraphs are spoken in pieces.
export function chunkText(text: string, max = 220): string[] {
  const sentences = text.match(/[^.!?。！？]+[.!?。！？]*["')\]]*\s*/g) ?? [text];
  const out: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + s).length > max && cur) { out.push(cur.trim()); cur = ''; }
    if (s.length > max) {
      // A very long sentence: break at commas or spaces.
      let rest = s;
      while (rest.length > max) {
        let cut = rest.lastIndexOf(', ', max);
        if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
        if (cut <= 0) cut = max;
        out.push(rest.slice(0, cut + 1).trim());
        rest = rest.slice(cut + 1);
      }
      cur = rest;
    } else cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
