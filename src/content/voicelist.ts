import {
  OPENAI_VOICES, bestGroup, bestVoice, getBrowserVoices, loadTtsKeys, parseVoice, TIER_LABEL, voiceTier,
} from '../shared/voices';
import { shortName } from './speaker';

export interface VoiceChoice { value: string; name: string; note: string }

// Every voice Lucid can read with on this page: Automatic, the browser's voices for the
// page's language, then OpenAI / ElevenLabs when their keys are set. Used by Reading
// settings → Voice and the read-aloud player's voice dropdown.
export async function voiceChoices(lang: string, saved: string): Promise<VoiceChoice[]> {
  const [list, keys] = await Promise.all([getBrowserVoices(), loadTtsKeys()]);
  const best = bestVoice(list, lang);
  const out: VoiceChoice[] = [{ value: '', name: 'Automatic', note: best ? `Best for this page · ${shortName(best.name)}` : 'Best voice for this page' }];
  for (const v of bestGroup(list, lang)) out.push({ value: `browser:${v.voiceURI}`, name: shortName(v.name), note: TIER_LABEL[voiceTier(v)] });
  if (keys.openai) for (const v of OPENAI_VOICES) out.push({ value: `openai:${v}`, name: v[0].toUpperCase() + v.slice(1), note: 'OpenAI' });
  if (keys.elevenlabs) {
    const res = await chrome.runtime.sendMessage({ type: 'lucid:ttsVoices' }).catch(() => null);
    if (res?.ok) for (const v of res.voices as { id: string; name: string }[]) out.push({ value: `elevenlabs:${v.id}|${v.name}`, name: v.name, note: 'ElevenLabs' });
  }
  // A saved voice that isn't in the lists (another language, a key removed) stays visible.
  if (saved && !out.some((v) => v.value === saved)) out.push({ value: saved, name: parseVoice(saved).name, note: 'Saved' });
  return out;
}
