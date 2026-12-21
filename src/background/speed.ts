// Faster answers: remembered answers for repeat questions, and getting ready while
// the reader looks at the selection toolbar.
import { baseUrlOf, type ExplainConfig, type ExplainRequest } from '../shared/explain';
import { activeConfig } from './aisetup';

// ---------- remembered answers ----------
// Kept in session storage (memory only, gone when Chrome closes, out of reach of
// web pages), so they survive the background worker going to sleep between questions.

const CACHE_MAX = 40;
const CACHE_TTL = 30 * 60_000;
const SKEY = 'answerCache';
type Entry = [key: string, text: string, at: number];

export function cacheKey(cfg: ExplainConfig, req: ExplainRequest): string {
  return JSON.stringify([cfg.provider, cfg.model, cfg.baseUrl ?? '', req.action, req.selection, req.context, req.section ?? '',
    req.question ?? '', req.language ?? '', req.prefs ?? {}, req.turns ?? [], req.title]);
}

async function entries(): Promise<Entry[]> {
  const list = ((await chrome.storage.session.get(SKEY))[SKEY] as Entry[] | undefined) ?? [];
  const now = Date.now();
  return list.filter((e) => now - e[2] < CACHE_TTL);
}

let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(f: () => Promise<T>): Promise<T> => { const r = queue.then(f, f); queue = r.catch(() => {}); return r; };

export async function cachedAnswer(key: string): Promise<string | null> {
  return (await entries()).find((e) => e[0] === key)?.[1] ?? null;
}

export function rememberAnswer(key: string, text: string): Promise<void> {
  if (!text.trim()) return Promise.resolve();
  return serial(async () => {
    const list = (await entries()).filter((e) => e[0] !== key);
    list.push([key, text, Date.now()]);
    await chrome.storage.session.set({ [SKEY]: list.slice(-CACHE_MAX) });
  });
}

export function forgetAnswers(): Promise<void> {
  return serial(() => chrome.storage.session.remove(SKEY));
}

// ---------- warm-up ----------

const ORIGIN: Record<string, string> = { anthropic: 'https://api.anthropic.com' };
const warmedAt = new Map<string, number>();

// Opens the connection (DNS, TLS) to the AI service so the real request skips that.
// No key and no text are sent; the reply is ignored.
function preconnect(cfg: ExplainConfig): void {
  let origin = ORIGIN[cfg.provider];
  if (!origin) { try { origin = new URL(baseUrlOf(cfg)).origin; } catch { return; } }
  const now = Date.now();
  if (now - (warmedAt.get(origin) ?? 0) < 45_000) return;
  warmedAt.set(origin, now);
  void fetch(origin + '/', { method: 'HEAD', credentials: 'omit', cache: 'no-store' }).catch(() => {});
}

// The browser's built-in model: loading it into memory is most of its first-answer
// wait, so hold a session open for a short while once the toolbar shows.
interface LmSession { destroy(): void }
let warmSession: LmSession | null = null;
let warmTimer = 0;
async function warmBuiltIn(): Promise<void> {
  const lm = (globalThis as unknown as { LanguageModel?: { availability(): Promise<string>; create(o?: object): Promise<LmSession> } }).LanguageModel;
  if (!lm || (await lm.availability()) !== 'available') return;
  clearTimeout(warmTimer);
  if (!warmSession) warmSession = await lm.create({}).catch(() => null);
  warmTimer = setTimeout(() => { warmSession?.destroy(); warmSession = null; }, 90_000) as unknown as number;
}

export async function warmUp(): Promise<void> {
  const cfg = await activeConfig();
  if (!cfg) return;
  if (cfg.provider === 'chrome') await warmBuiltIn();
  else preconnect(cfg);
}
