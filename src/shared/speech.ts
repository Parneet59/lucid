// Voice input (user, 2026-12-26): a spoken question becomes text in the AI chat's box. Speech is recognized on this
// computer wherever the browser can. Its online service, which gets the sound, is used only after the reader agrees to it.
// Chrome 139+ recognizes speech on the device (Windows, Mac, Linux) in the languages below; the pack is a one-time download.
import { browserName } from './explain';

export interface VoiceInput { lang: string; where: 'device' | 'online' }
type Quality = 'command' | 'dictation';
type Availability = 'available' | 'downloadable' | 'downloading' | 'unavailable';
interface LocalOptions { langs: string[]; processLocally: true; quality?: Quality }
export interface Recognizer extends EventTarget {
  lang: string; continuous: boolean; interimResults: boolean; processLocally?: boolean; quality?: Quality;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
interface RecognizerClass { new(): Recognizer; available?(o: LocalOptions): Promise<Availability>; install?(o: LocalOptions): Promise<boolean> }

export const recognizer = (): RecognizerClass | undefined => {
  const g = globalThis as unknown as { SpeechRecognition?: RecognizerClass; webkitSpeechRecognition?: RecognizerClass };
  return g.SpeechRecognition ?? g.webkitSpeechRecognition;
};

const KEY = 'voiceInput';
export async function loadVoiceInput(): Promise<VoiceInput | null> {
  const v = (await chrome.storage.local.get(KEY))[KEY] as VoiceInput | undefined;
  return v && typeof v.lang === 'string' && (v.where === 'device' || v.where === 'online') ? v : null;
}
export const saveVoiceInput = (v: VoiceInput) => chrome.storage.local.set({ [KEY]: v });

export const DEVICE_LANGS = ['en-US', 'zh-CN', 'zh-TW', 'fr-FR', 'de-DE', 'hi-IN', 'id-ID', 'it-IT', 'ja-JP', 'ko-KR', 'pl-PL', 'pt-BR', 'ru-RU', 'es-ES', 'th-TH', 'tr-TR', 'vi-VN'];
// The browser's own language, or the one the device can recognize that's closest to it (en-IN → en-US).
export function defaultLang(ui = navigator.language): string {
  return DEVICE_LANGS.find((l) => l === ui) ?? DEVICE_LANGS.find((l) => l.split('-')[0] === ui.split('-')[0]) ?? ui;
}
export function langLabel(lang: string): string {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(lang) ?? lang; } catch { return lang; }
}

// Can this computer recognize this language, and how well? Whole sentences if it can, else short phrases.
export async function localSpeech(lang: string): Promise<{ state: Availability; quality: Quality }> {
  const R = recognizer();
  for (const quality of ['dictation', 'command'] as const) {
    const state = await R?.available?.({ langs: [lang], processLocally: true, quality }).catch(() => 'unavailable' as const) ?? 'unavailable';
    if (state !== 'unavailable') return { state, quality };
  }
  return { state: 'unavailable', quality: 'dictation' };
}

// Who gets the sound when it isn't recognized on this computer.
export const onlineService = () => (browserName() === 'Edge' ? 'Microsoft' : 'Google');
