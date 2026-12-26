// Listens for one spoken question. It runs in Lucid's own hidden page, so the microphone is allowed for Lucid only:
// the website never gets it, and a site that blocks the microphone doesn't stop it.
import { localSpeech, recognizer, type Recognizer, type VoiceInput } from '../shared/speech';

let rec: Recognizer | null = null;
let id = '';

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.target !== 'lucid-offscreen') return;
  if (msg.type === 'dictate') void listen(msg.id, msg.voice);
  else if (msg.type === 'dictateStop' && msg.id === id) rec?.stop(); // what was heard so far still arrives
  else if (msg.type === 'dictateCancel' && msg.id === id) { id = ''; rec?.abort(); rec = null; }
});

async function listen(session: string, voice: VoiceInput): Promise<void> {
  id = '';
  rec?.abort();
  id = session;
  const send = (event: string, more = {}) => { if (id === session) void chrome.runtime.sendMessage({ type: 'lucid:dictateEvent', id: session, event, ...more }).catch(() => {}); };
  const R = recognizer();
  if (!R) return send('error', { error: 'service-not-allowed' });
  const allowed = (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state === 'granted';
  const local = voice.where === 'device' ? await localSpeech(voice.lang) : null;
  if (id !== session) return;
  // Not allowed (any more), or the language pack is gone: set it up again. Never the online service instead.
  if (!allowed || (local && local.state !== 'available')) return send('setup');
  const r = rec = new R();
  r.lang = voice.lang;
  r.interimResults = true;
  if (local) { r.processLocally = true; r.quality = local.quality; }
  r.onresult = (e) => send('text', { text: Array.from(e.results, (x) => x[0].transcript).join('').trim() });
  r.onerror = (e) => { if (e.error !== 'aborted') send('error', { error: e.error }); };
  r.onend = () => { if (rec === r) rec = null; send('end'); };
  try { r.start(); send('start'); } catch { send('error', { error: 'audio-capture' }); }
}
