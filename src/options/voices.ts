import { reveal } from './reveal';
import { maskKey } from '../shared/secrets';
import {
  HIGHLIGHTS, RATES, TTS_INFO, TTS_ORIGINS, OPENAI_VOICES, bestGroup, bestVoice, getBrowserVoices, loadTtsKeys, loadVoiceSettings,
  parseVoice, rankVoices, saveTtsKey, saveVoiceSettings, voiceTier, TIER_LABEL, type TtsProvider,
} from '../shared/voices';
import { requestOrigins } from './permissions';
import { setStatus, setStatusUndo } from './status';

// Options: voice provider (browser voices, or OpenAI / ElevenLabs with the reader's key),
// the voice list for that provider, speed, highlighting and a sample.

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const voiceSel = $<HTMLSelectElement>('voice');
const rateSel = $<HTMLSelectElement>('rate');
const voiceStatus = $<HTMLDivElement>('voice-status');
const ttsStatus = $<HTMLDivElement>('tts-status');
const lang = navigator.language;
const providerSel = $<HTMLSelectElement>('voice-provider');
type Provider = 'browser' | TtsProvider;
// The provider shown: the saved voice's, until the reader picks another.
let provider: Provider = 'browser';
const providerOf = (voice: string): Provider => { const k = parseVoice(voice).kind; return k === 'openai' || k === 'elevenlabs' ? k : 'browser'; };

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

// The voices for one provider. Paid ones need a key first; until then the Voice row is hidden.
async function premiumVoices(p: TtsProvider): Promise<[string, string][] | null> {
  if (p === 'openai') return OPENAI_VOICES.map((v) => [`openai:${v}`, v[0].toUpperCase() + v.slice(1)]);
  const res = await chrome.runtime.sendMessage({ type: 'lucid:ttsVoices' });
  if (res?.ok) return res.voices.map((v: { id: string; name: string }) => [`elevenlabs:${v.id}|${v.name}`, v.name]);
  status(ttsStatus, res?.error ?? "Couldn't load ElevenLabs voices.", false);
  return null;
}

async function fillVoices(): Promise<void> {
  voicesP ??= getBrowserVoices();
  const [voices, keys, settings] = await Promise.all([voicesP, loadTtsKeys(), loadVoiceSettings()]);
  providerSel.value = provider;
  for (const box of document.querySelectorAll<HTMLElement>('.tts-key')) {
    reveal(box, box.dataset.provider === provider);
    // Remove only once there's a saved key to remove.
    (box.querySelector('.tts-remove') as HTMLElement).hidden = !keys[box.dataset.provider as TtsProvider];
  }
  // One switch for both voice keys: there while a key can be entered, or one is saved.
  reveal($('voice-forget'), provider !== 'browser' || !!keys.openai || !!keys.elevenlabs);
  const row = $('voice-row');

  if (provider !== 'browser') {
    const list = keys[provider] ? await premiumVoices(provider) : null;
    reveal(row, !!list);
    reveal($('preview').closest('.setting') as HTMLElement, !!list); // nothing to sample until there's a key
    if (!list) { voiceSel.replaceChildren(); return; }
    voiceSel.replaceChildren(...list.map(([value, text]) => new Option(text, value)));
    if (providerOf(settings.voice) === provider && list.some(([v]) => v === settings.voice)) voiceSel.value = settings.voice;
    else {
      // First time on this provider: use its first voice.
      voiceSel.selectedIndex = 0;
      await saveVoiceSettings({ voice: voiceSel.value });
    }
    return;
  }

  reveal(row, true);
  reveal($('preview').closest('.setting') as HTMLElement, true);
  const best = bestVoice(voices, lang);
  const groups: HTMLElement[] = [new Option(best ? `Automatic (${best.name})` : 'Automatic (best available)', '')];
  const top = bestGroup(voices, lang);
  if (top.length) groups.push(group('Best voices in this browser', top.map((v) => [`browser:${v.voiceURI}`, `${v.name} · ${TIER_LABEL[voiceTier(v)]}`])));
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
  if (providerOf(settings.voice) !== 'browser') {
    // Back to browser voices: Automatic.
    await saveVoiceSettings({ voice: '' });
    voiceSel.value = '';
  } else voiceSel.value = [...voiceSel.options].some((o) => o.value === settings.voice) ? settings.voice : '';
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
    if (!res?.ok) {
      // A voice key that doesn't work: the message sits by that key's field, which gets the cursor.
      const field = res?.needsKey ? document.getElementById(`key-${v.kind}`) : null;
      if (!field) return status(voiceStatus, res?.error ?? "Couldn't play the preview. Try again.", false);
      // Here, "in Lucid Settings" is where they already are.
      const why = String(res.error);
      status(ttsStatus, /^Add your/.test(why) ? why.replace(' in Lucid Settings', ' here') : `${why.replace(/ (Check it|Save the key again) in Lucid Settings\./, '')} Check the key and save again.`, false);
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', `${field.getAttribute('aria-describedby') ?? ''} tts-status`.trim());
      field.addEventListener('input', () => field.removeAttribute('aria-invalid'), { once: true });
      status(voiceStatus, '');
      field.focus();
      return;
    }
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
  // Never an empty list while the browser's voices load.
  voiceSel.replaceChildren(new Option('Automatic (best available)', ''));
  const settings = await loadVoiceSettings();
  rateSel.replaceChildren(...RATES.map((r) => new Option(`${r}×`, String(r))));
  rateSel.value = String(RATES.includes(settings.rate) ? settings.rate : 1);
  rateSel.addEventListener('change', () => void saveVoiceSettings({ rate: Number(rateSel.value) }));
  // The same choice as in the read-aloud player's ⋯ menu.
  const hl = $<HTMLSelectElement>('v-highlight');
  hl.replaceChildren(...HIGHLIGHTS.map(([id, name, hint]) => { const o = new Option(name, id); o.title = hint; return o; }));
  hl.value = settings.highlight;
  hl.addEventListener('change', () => void saveVoiceSettings({ highlight: hl.value as typeof settings.highlight }));
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local' || !c.voice) return;
    void loadVoiceSettings().then((v) => {
      hl.value = v.highlight; rateSel.value = String(v.rate);
      // A voice picked elsewhere (the player's ⋯ menu) brings its provider along.
      if (providerOf(v.voice) !== provider && (v.voice || provider !== 'browser') && voiceSel.value !== v.voice) { provider = providerOf(v.voice); void fillVoices(); return; }
      if (voiceSel.value !== v.voice && [...voiceSel.options].some((o) => o.value === v.voice)) voiceSel.value = v.voice;
    });
  });
  voiceSel.addEventListener('change', async () => {
    await saveVoiceSettings({ voice: voiceSel.value });
    status(voiceStatus, 'Voice saved.');
  });
  $('preview').addEventListener('click', () => void preview());
  speechSynthesis.addEventListener('voiceschanged', () => { voicesP = null; void fillVoices(); });

  const keys = await loadTtsKeys();
  provider = providerOf(settings.voice);
  providerSel.addEventListener('change', async () => {
    provider = providerSel.value as Provider;
    ttsStatus.replaceChildren();
    voiceStatus.replaceChildren();
    await fillVoices();
  });
  for (const box of document.querySelectorAll<HTMLElement>('.tts-key')) {
    const p = box.dataset.provider as TtsProvider;
    const input = box.querySelector('input')!;
    // A saved key is never put back in the field: only its last four characters show.
    const hint = input.placeholder;
    const showSaved = (k?: string) => { input.value = ''; input.placeholder = k ? `Saved key ${maskKey(k)}` : hint; };
    showSaved(keys[p]);
    box.querySelector('.tts-save')!.addEventListener('click', async () => {
      const key = input.value.trim();
      if (!key) return status(ttsStatus, 'Enter a key first.', false);
      // Needs a click, so ask for the provider's host permission right here.
      const granted = await requestOrigins([TTS_ORIGINS[p]]);
      if (granted !== true) {
        if (granted === 'unsupported') void chrome.tabs.create({ url: chrome.runtime.getURL('options.html?pane=voice') });
        return status(ttsStatus, granted === 'unsupported'
          ? 'Chrome asks for this permission only in a full tab, so Lucid opened Settings there. Save the key there.'
          : `Permission declined, so Lucid can't reach ${TTS_INFO[p].label}.`, false);
      }
      await saveTtsKey(p, key);
      showSaved(key);
      status(ttsStatus, `${TTS_INFO[p].label} key saved.`);
      await fillVoices();
    });
    box.querySelector('.tts-remove')!.addEventListener('click', async () => {
      const remove = box.querySelector<HTMLElement>('.tts-remove')!;
      const byKey = remove.matches(':focus-visible');
      const key = (await loadTtsKeys())[p];
      const s = await loadVoiceSettings();
      await saveTtsKey(p, null);
      showSaved();
      if (parseVoice(s.voice).kind === p) await saveVoiceSettings({ voice: '' });
      provider = 'browser'; // no key: back to the free voices
      await fillVoices();
      const done = `${TTS_INFO[p].label} key removed. Using browser voices.`;
      if (!key) return status(ttsStatus, done);
      setStatusUndo(ttsStatus, done, async () => {
        await saveTtsKey(p, key);
        await saveVoiceSettings({ voice: s.voice });
        showSaved(key);
        provider = p;
        status(ttsStatus, `${TTS_INFO[p].label} key restored.`);
        await fillVoices();
        if (byKey) remove.focus();
      }, byKey);
    });
  }
  await fillVoices();
}
