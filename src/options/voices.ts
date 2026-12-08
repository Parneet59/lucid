import {
  HIGHLIGHTS, RATES, TTS_INFO, TTS_ORIGINS, OPENAI_VOICES, bestGroup, bestVoice, getBrowserVoices, loadTtsKeys, loadVoiceSettings,
  parseVoice, rankVoices, saveTtsKey, saveVoiceSettings, voiceTier, TIER_LABEL, type TtsProvider,
} from '../shared/voices';
import { requestOrigins } from './permissions';
import { setStatus } from './status';

// Options: the voice picker (browser + premium voices), speed, preview, and premium keys.

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const voiceSel = $<HTMLSelectElement>('voice');
const rateSel = $<HTMLSelectElement>('rate');
const voiceStatus = $<HTMLDivElement>('voice-status');
const ttsStatus = $<HTMLDivElement>('tts-status');
const lang = navigator.language;

function status(el: HTMLElement, text: string, ok = true): void {
  setStatus(el, text, ok);
}

function group(label: string, options: [string, string][]): HTMLOptGroupElement {
  const g = document.createElement('optgroup');
  g.label = label;
  for (const [value, text] of options) g.append(new Option(text, value));
  return g;
}

const langName = (code: string) => {
  try { return new Intl.DisplayNames([lang], { type: 'language' }).of(code) ?? code; } catch { return code; }
};

let voicesP: Promise<SpeechSynthesisVoice[]> | null = null;

async function fillVoices(): Promise<void> {
  voicesP ??= getBrowserVoices();
  const [voices, keys, settings] = await Promise.all([voicesP, loadTtsKeys(), loadVoiceSettings()]);
  const best = bestVoice(voices, lang);
  const groups: HTMLElement[] = [new Option(best ? `Automatic (${best.name})` : 'Automatic (best available)', '')];

  const top = bestGroup(voices, lang);
  if (top.length) groups.push(group('Best voices in this browser', top.map((v) => [`browser:${v.voiceURI}`, `${v.name} · ${TIER_LABEL[voiceTier(v)]}`])));

  if (keys.elevenlabs) {
    const res = await chrome.runtime.sendMessage({ type: 'lucid:ttsVoices' });
    if (res?.ok) groups.push(group('ElevenLabs (your key)', res.voices.map((v: { id: string; name: string }) => [`elevenlabs:${v.id}|${v.name}`, v.name])));
    else status(ttsStatus, res?.error ?? "Couldn't load ElevenLabs voices.", false);
  }
  if (keys.openai) groups.push(group('OpenAI (your key)', OPENAI_VOICES.map((v) => [`openai:${v}`, v[0].toUpperCase() + v.slice(1)])));

  // Everything else, grouped by language, the reader's language first.
  const rest = rankVoices(voices, lang).filter((v) => !top.includes(v));
  const byLang = new Map<string, SpeechSynthesisVoice[]>();
  for (const v of rest) {
    const code = v.lang.split(/[-_]/)[0];
    byLang.set(code, [...(byLang.get(code) ?? []), v]);
  }
  for (const [code, list] of byLang) {
    groups.push(group(`All voices · ${langName(code)}`, list.map((v) => [`browser:${v.voiceURI}`, v.name])));
  }
  voiceSel.replaceChildren(...groups);

  // Keep a saved premium voice visible even if its list didn't load.
  if (settings.voice && ![...voiceSel.options].some((o) => o.value === settings.voice)) {
    voiceSel.append(new Option(`${parseVoice(settings.voice).name} (saved)`, settings.voice));
  }
  voiceSel.value = settings.voice;
}

async function preview(): Promise<void> {
  const voice = voiceSel.value;
  const rate = Number(rateSel.value);
  const text = 'This is how Lucid will read your articles aloud.';
  const v = parseVoice(voice);
  speechSynthesis.cancel();
  if (v.kind === 'openai' || v.kind === 'elevenlabs') {
    status(voiceStatus, 'Loading preview…');
    const res = await chrome.runtime.sendMessage({ type: 'lucid:ttsSynth', voice, text });
    if (!res?.ok) return status(voiceStatus, res?.error ?? 'Preview failed.', false);
    const audio = new Audio(`data:${res.mime};base64,${res.data}`);
    audio.playbackRate = rate;
    await audio.play().catch((err) => status(voiceStatus, `Couldn't play (${err.message}).`, false));
    status(voiceStatus, `Playing ${v.name}.`);
    return;
  }
  const voices = await getBrowserVoices();
  const chosen = (v.kind === 'browser' && voices.find((x) => x.voiceURI === v.id)) || bestVoice(voices, lang);
  const u = new SpeechSynthesisUtterance(text);
  if (chosen) { u.voice = chosen; u.lang = chosen.lang; }
  u.rate = rate;
  u.onerror = (e) => status(voiceStatus, `Couldn't play (${e.error}).`, false);
  speechSynthesis.speak(u);
  status(voiceStatus, chosen ? `Playing ${chosen.name}.` : 'Playing the default voice.');
}

export async function initVoices(): Promise<void> {
  const settings = await loadVoiceSettings();
  rateSel.replaceChildren(...RATES.map((r) => new Option(`${r}×`, String(r))));
  rateSel.value = String(RATES.includes(settings.rate) ? settings.rate : 1);
  rateSel.addEventListener('change', () => void saveVoiceSettings({ rate: Number(rateSel.value) }));
  // The same choice as reading view's Reading settings → Voice highlighting.
  const hl = $<HTMLSelectElement>('v-highlight');
  hl.replaceChildren(...HIGHLIGHTS.map(([id, name, hint]) => { const o = new Option(name, id); o.title = hint; return o; }));
  hl.value = settings.highlight;
  hl.addEventListener('change', () => void saveVoiceSettings({ highlight: hl.value as typeof settings.highlight }));
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local' || !c.voice) return;
    void loadVoiceSettings().then((v) => { hl.value = v.highlight; rateSel.value = String(v.rate); if (voiceSel.value !== v.voice && [...voiceSel.options].some((o) => o.value === v.voice)) voiceSel.value = v.voice; });
  });
  voiceSel.addEventListener('change', async () => {
    await saveVoiceSettings({ voice: voiceSel.value });
    status(voiceStatus, 'Voice saved.');
  });
  $('preview').addEventListener('click', () => void preview());
  speechSynthesis.addEventListener('voiceschanged', () => { voicesP = null; void fillVoices(); });

  const keys = await loadTtsKeys();
  if (keys.openai || keys.elevenlabs) (document.getElementById('premium') as HTMLDetailsElement | null)?.setAttribute('open', '');
  for (const box of document.querySelectorAll<HTMLElement>('.tts-key')) {
    const provider = box.dataset.provider as TtsProvider;
    const input = box.querySelector('input')!;
    input.value = keys[provider] ?? '';
    box.querySelector('.tts-save')!.addEventListener('click', async () => {
      const key = input.value.trim();
      if (!key) return status(ttsStatus, 'Enter a key first.', false);
      // Needs a click, so ask for the provider's host permission right here.
      const granted = await requestOrigins([TTS_ORIGINS[provider]]);
      if (granted !== true) {
        return status(ttsStatus, granted === 'unsupported'
          ? `Chrome needs you to allow access to ${TTS_INFO[provider].label} from the full settings page (the open-in-tab button above).`
          : `Permission declined, so Lucid can't reach ${TTS_INFO[provider].label}.`, false);
      }
      await saveTtsKey(provider, key);
      status(ttsStatus, `${TTS_INFO[provider].label} key saved. Its voices are in the list above.`);
      await fillVoices();
    });
    box.querySelector('.tts-remove')!.addEventListener('click', async () => {
      await saveTtsKey(provider, null);
      input.value = '';
      const s = await loadVoiceSettings();
      if (parseVoice(s.voice).kind === provider) await saveVoiceSettings({ voice: '' });
      status(ttsStatus, `${TTS_INFO[provider].label} key removed.`);
      await fillVoices();
    });
  }
  await fillVoices();
}
