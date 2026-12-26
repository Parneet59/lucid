// API keys. Kept where only Lucid's own pages and its background can reach them,
// never in chrome.storage.local (which every content script, and so every open
// website's process, can read and is told about on each change).
//
// - Remembered (default): the extension's own IndexedDB. Content scripts run with
//   the website's origin, so they can't open it, and nothing is broadcast on change.
// - "Forget … when Chrome closes" (one switch for the AI key, one for the voice keys;
//   user, 2026-12-24): chrome.storage.session only, which lives in
//   memory and is restricted to trusted contexts (not content scripts).
//
// Not encrypted at rest: a key to decrypt them would have to sit next to them.

export type SecretName = 'ai' | 'tts:openai' | 'tts:elevenlabs';

const DB = 'lucid-secrets';
const STORE = 'keys';
const SESSION_PREFIX = 'secret:';
export type KeyGroup = 'ai' | 'voice';
const GROUP: Record<KeyGroup, SecretName[]> = { ai: ['ai'], voice: ['tts:openai', 'tts:elevenlabs'] };
const groupOf = (name: SecretName): KeyGroup => (name === 'ai' ? 'ai' : 'voice');
// Plain yes/no values in storage.local, not secrets. The first once covered every key, so the voice
// keys follow it until their own switch is set.
const FORGET_KEY: Record<KeyGroup, string> = { ai: 'forgetKeysOnClose', voice: 'forgetVoiceKeysOnClose' };

function assertTrusted(): void {
  if (globalThis.location?.protocol !== 'chrome-extension:') throw new Error('Keys are only available to Lucid itself.');
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export async function forgetOnClose(group: KeyGroup): Promise<boolean> {
  const s = await chrome.storage.local.get([FORGET_KEY.ai, FORGET_KEY.voice]);
  return (s[FORGET_KEY[group]] ?? s[FORGET_KEY.ai]) === true;
}

export async function getSecret(name: SecretName): Promise<string> {
  assertTrusted();
  await migrated();
  return read(name);
}

async function read(name: SecretName): Promise<string> {
  const s = (await chrome.storage.session.get(SESSION_PREFIX + name))[SESSION_PREFIX + name];
  if (typeof s === 'string' && s) return s;
  if (await forgetOnClose(groupOf(name))) return '';
  const v = await idb<string>('readonly', (st) => st.get(name));
  return typeof v === 'string' ? v : '';
}

export async function setSecret(name: SecretName, value: string | null): Promise<void> {
  assertTrusted();
  await migrated();
  return write(name, value);
}

async function write(name: SecretName, value: string | null): Promise<void> {
  const v = value?.trim() ?? '';
  if (!v) {
    await chrome.storage.session.remove(SESSION_PREFIX + name);
    await idb('readwrite', (st) => { st.delete(name); });
    return;
  }
  if (await forgetOnClose(groupOf(name))) {
    await chrome.storage.session.set({ [SESSION_PREFIX + name]: v });
    await idb('readwrite', (st) => { st.delete(name); });
  } else {
    await idb('readwrite', (st) => { st.put(v, name); });
    await chrome.storage.session.remove(SESSION_PREFIX + name);
  }
}

export async function clearSecrets(): Promise<void> {
  assertTrusted();
  await migrated();
  const all = await chrome.storage.session.get(null);
  await chrome.storage.session.remove(Object.keys(all).filter((k) => k.startsWith(SESSION_PREFIX)));
  await idb('readwrite', (st) => { st.clear(); });
}

// Switch between remembering a group's keys and keeping them only until Chrome closes,
// moving the keys that exist to the other place. The other group keeps its own choice.
export async function setForgetOnClose(group: KeyGroup, on: boolean): Promise<void> {
  assertTrusted();
  const names = GROUP[group];
  await migrated();
  const current = await Promise.all(names.map((n) => read(n)));
  await chrome.storage.local.set({ [FORGET_KEY.voice]: await forgetOnClose('voice'), [FORGET_KEY[group]]: on });
  for (let i = 0; i < names.length; i++) if (current[i]) await write(names[i], current[i]);
}

// "••••1234": enough to recognize a saved key, never the key itself.
export const maskKey = (k: string) => (k ? `••••${k.slice(-4)}` : '');

// Keys saved by earlier versions in chrome.storage.local: move them here. Checked
// (one small read) before any key is read or written, one check at a time.
let migration: Promise<void> = Promise.resolve();
const migrated = () => (migration = migration.catch(() => {}).then(migrateLegacyKeys));
export const ensureMigrated = () => { assertTrusted(); return migrated(); };

async function migrateLegacyKeys(): Promise<void> {
  const { explain, ttsKeys } = await chrome.storage.local.get(['explain', 'ttsKeys']) as {
    explain?: { apiKey?: string } & Record<string, unknown>; ttsKeys?: { openai?: string; elevenlabs?: string };
  };
  if (explain && 'apiKey' in explain) {
    if (explain.apiKey) await write('ai', explain.apiKey);
    const { apiKey: _drop, ...rest } = explain;
    await chrome.storage.local.set({ explain: rest });
  }
  if (ttsKeys) {
    if (ttsKeys.openai) await write('tts:openai', ttsKeys.openai);
    if (ttsKeys.elevenlabs) await write('tts:elevenlabs', ttsKeys.elevenlabs);
    await chrome.storage.local.remove('ttsKeys');
  }
}
