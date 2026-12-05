// First-use AI setup, asked for from the AI card in a page: is an AI set up,
// can the browser's built-in model be used, and starting its one-time download.
import { builtInAiName, loadExplainConfig, providerInfo, type ExplainConfig } from '../shared/explain';
import { getProvider } from './providers';

// What the browser's own AI can do right now. 'missing': this browser has no built-in AI.
// 'error': it has one, but checking it failed.
export type BuiltInState = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'missing' | 'error';

export type SetupRequest =
  | { type: 'status' }
  | { type: 'watchDownload' };

export type SetupEvent =
  | { type: 'status'; ready: boolean; builtIn: BuiltInState; using?: string; onDevice?: boolean; aiKey?: string }
  | { type: 'progress'; pct: number }
  | { type: 'connected'; label: string }
  | { type: 'error'; error: string; gesture?: boolean };

interface Lm {
  availability(): Promise<BuiltInState>;
  create(o?: { monitor?: (m: EventTarget) => void }): Promise<{ destroy(): void }>;
}
const lm = () => (globalThis as unknown as { LanguageModel?: Lm }).LanguageModel;

export async function builtInState(): Promise<BuiltInState> {
  const api = lm();
  if (!api) return 'missing';
  try { return await api.availability(); } catch { return 'error'; }
}

const BUILT_IN: ExplainConfig = { provider: 'chrome', apiKey: '', model: 'gemini-nano' };

// The AI that answers: the one chosen in Settings, or Chrome's built-in AI when it's ready.
export async function activeConfig(state?: BuiltInState): Promise<ExplainConfig | null> {
  const cfg = await loadExplainConfig();
  if (cfg) return cfg;
  return (state ?? await builtInState()) === 'available' ? BUILT_IN : null;
}

// A short, plain name for the line under an answer.
export function aiName(cfg: ExplainConfig): string {
  if (cfg.provider === 'custom') { try { return new URL(cfg.baseUrl ?? '').hostname; } catch { return 'your AI service'; } }
  return ({ chrome: builtInAiName(), anthropic: 'Claude', openai: 'OpenAI', gemini: 'Gemini' } as Record<string, string>)[cfg.provider] ?? providerInfo(cfg.provider).label;
}

export function handleSetupPort(port: chrome.runtime.Port): void {
  let closed = false;
  port.onDisconnect.addListener(() => { closed = true; });
  const send = (e: SetupEvent) => { if (!closed) port.postMessage(e); };

  port.onMessage.addListener(async (req: SetupRequest) => {
    if (req.type === 'status') {
      // Nothing chosen yet and Chrome's built-in AI is ready: that's the default, no setup.
      const builtIn = await builtInState();
      let cfg = await activeConfig(builtIn);
      // Built-in AI chosen in Settings but not ready yet: show its state, don't try to answer.
      if (cfg?.provider === 'chrome' && builtIn !== 'available') cfg = null;
      send({ type: 'status', ready: !!cfg, builtIn, using: cfg ? aiName(cfg) : undefined, onDevice: cfg?.provider === 'chrome', aiKey: cfg ? [cfg.provider, cfg.model, cfg.baseUrl ?? ''].join('|') : undefined });
      return;
    }
    // Chrome is already downloading its AI: report progress, and say when it's ready.
    // (Starting a download is left to Settings, where the reader chooses it.)
    if (req.type === 'watchDownload') {
      const api = lm();
      if (!api || (await builtInState()) !== 'downloading') { send({ type: 'error', error: 'not downloading' }); return; }
      try {
        const s = await api.create({
          monitor: (m) => m.addEventListener('downloadprogress', (e) => send({ type: 'progress', pct: Math.round(((e as unknown as { loaded: number }).loaded ?? 0) * 100) })),
        });
        s.destroy();
        send({ type: 'connected', label: builtInAiName() });
      } catch {
        send({ type: 'error', error: 'download failed' });
      }
    }
  });
}
