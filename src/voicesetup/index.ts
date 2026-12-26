// Set up voice input: says where the sound goes, then asks for the microphone (and, once, the language pack).
// A page of Lucid's own, so Chrome's question names Lucid and the website gets nothing.
import { browserName } from '../shared/explain';
import { ph } from '../shared/hugeicons';
import { DEVICE_LANGS, defaultLang, langLabel, loadVoiceInput, localSpeech, onlineService, recognizer, saveVoiceInput, type VoiceInput } from '../shared/speech';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const where = $('where'), langSel = $<HTMLSelectElement>('lang'), go = $<HTMLButtonElement>('go'), statusEl = $('status'), fix = $('fix');
let mode: VoiceInput['where'] = 'device';
let quality: 'command' | 'dictation' = 'dictation';
let state = 'unavailable';
let forceOnline = false; // the language pack couldn't be downloaded

function say(text: string, err = false): void { statusEl.textContent = text; statusEl.className = err ? 'err' : ''; }

async function show(): Promise<void> {
  const lang = langSel.value;
  const local = await localSpeech(lang);
  if (lang !== langSel.value) return; // changed meanwhile
  ({ state, quality } = local);
  mode = state === 'unavailable' || forceOnline ? 'online' : 'device';
  where.textContent = mode === 'device'
    ? `${browserName()} turns your speech into text on this computer. The sound isn't sent anywhere.${state === 'available' ? '' : ' It may first download a language pack, once.'}`
    : `${browserName()} can't recognize ${langLabel(lang)} on this computer, so it would use its online service: the sound of what you say is sent to ${onlineService()} to be turned into text. Lucid doesn't keep it.`;
  go.textContent = mode === 'device' ? 'Allow microphone' : `Agree and allow microphone`;
  go.disabled = false;
}

go.addEventListener('click', async () => {
  const lang = langSel.value;
  go.disabled = langSel.disabled = true;
  fix.hidden = true;
  // Both need this click: the download starts first, and Chrome's microphone question shows over it.
  const pack = mode === 'online' || state === 'available' ? Promise.resolve(true)
    : recognizer()!.install!({ langs: [lang], processLocally: true, quality }).catch(() => false);
  try {
    say(`Choose Allow when ${browserName()} asks to use your microphone.`);
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const t of mic.getTracks()) t.stop(); // only the permission was needed
    say(mode === 'device' && state !== 'available' ? 'Getting the language ready. This can take a minute…' : '');
    if (!(await pack)) {
      forceOnline = true;
      await show();
      say("The language pack couldn't be downloaded. You can try again later, or use the online service.", true);
      return;
    }
    await saveVoiceInput({ lang, where: mode });
    await chrome.runtime.sendMessage({ type: 'lucid:voiceReady' }).catch(() => {});
    window.close();
  } catch (err) {
    say((err as Error).name === 'NotFoundError' ? "Lucid couldn't find a microphone. Connect one and try again."
      : "The microphone wasn't allowed. Try again, or allow it for Lucid in your browser's settings.", true);
    fix.hidden = (err as Error).name === 'NotFoundError';
  } finally {
    go.disabled = langSel.disabled = false;
  }
});
// Chrome stops asking once it was told Block: only its own settings can undo that.
fix.addEventListener('click', () => void chrome.tabs.create({ url: `chrome://settings/content/siteDetails?site=${encodeURIComponent(location.origin)}` }));
$('no').addEventListener('click', () => window.close());
langSel.addEventListener('change', () => { forceOnline = false; go.disabled = true; say(''); void show(); });

void (async () => {
  $('ico').innerHTML = ph('microphone', 24); // fixed markup
  const cur = (await loadVoiceInput())?.lang ?? defaultLang();
  const langs = [...new Set([cur, defaultLang(), navigator.language, ...DEVICE_LANGS])];
  langSel.replaceChildren(...langs.map((l) => new Option(langLabel(l), l)).sort((a, b) => a.text.localeCompare(b.text)));
  langSel.value = cur;
  await show();
  go.focus();
})();
