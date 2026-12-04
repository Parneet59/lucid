// First-use AI setup, asked for from the AI card in a page: is an AI set up,
// can the browser's built-in model be used, and starting its one-time download.
import { browserName, builtInAiName, loadExplainConfig, providerInfo, saveExplainConfig, type ExplainConfig } from '../shared/explain';
import { getProvider } from './providers';

export type BuiltInState = 'available' | 'downloadable' | 'downloading' | 'unavailable';

export type SetupRequest =
  | { type: 'status' }
  | { type: 'useBuiltIn' };

export type SetupEvent =
  | { type: 'status'; ready: boolean; builtIn: BuiltInState; using?: string; onDevice?: boolean }
  | { type: 'progress'; pct: number }
  | { type: 'connected'; label: string }
  | { type: 'error'; error: string; gesture?: boolean };

interface Lm {
  availability(): Promise<BuiltInState>;
  create(o?: { monitor?: (m: EventTarget) => void }): Promise<{ destroy(): void }>;
}
const lm = () => (globalThis as unknown as { LanguageModel?: Lm }).LanguageModel;

export async function builtInState(): Promise<BuiltInState> {
  try { return (await lm()?.availability()) ?? 'unavailable'; } catch { return 'unavailable'; }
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
      const cfg = await activeConfig(builtIn);
      send({ type: 'status', ready: !!cfg, builtIn, using: cfg ? aiName(cfg) : undefined, onDevice: cfg?.provider === 'chrome' });
      return;
    }
    if (req.type === 'useBuiltIn') {
      const api = lm();
      if (!api || (await builtInState()) === 'unavailable') {
        send({ type: 'error', error: `${browserName()}'s built-in AI isn't available on this device. Choose another AI in Settings.` });
        return;
      }
      try {
        // Downloads the model the first time; reports progress as it goes.
        const s = await api.create({
          monitor: (m) => m.addEventListener('downloadprogress', (e) => send({ type: 'progress', pct: Math.round(((e as unknown as { loaded: number }).loaded ?? 0) * 100) })),
        });
        s.destroy();
        await saveExplainConfig(BUILT_IN);
        send({ type: 'connected', label: builtInAiName() });
      } catch (err) {
        // Chrome wants the download started from a click in the page; the page side does that.
        if ((err as Error)?.name === 'NotAllowedError') { send({ type: 'error', error: 'gesture', gesture: true }); return; }
        send({ type: 'error', error: "Couldn't start the built-in AI. Try again, or choose another AI in Settings." });
      }
      return;
    }
  });
}

// Built-in AI was started from the page (it needed the click): save the choice.
export async function saveBuiltIn(): Promise<void> {
  await saveExplainConfig(BUILT_IN);
}
