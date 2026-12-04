// First-use AI setup, asked for from the AI card in a page: is an AI set up,
// can the browser's built-in model be used, and connecting a key inline.
import { loadExplainConfig, providerInfo, saveExplainConfig, type ExplainConfig } from '../shared/explain';
import { getProvider } from './providers';

export type BuiltInState = 'available' | 'downloadable' | 'downloading' | 'unavailable';

export type SetupRequest =
  | { type: 'status' }
  | { type: 'useBuiltIn' }
  | { type: 'connect'; provider: 'anthropic' | 'openai' | 'gemini'; apiKey: string };

export type SetupEvent =
  | { type: 'status'; ready: boolean; builtIn: BuiltInState }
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

export function handleSetupPort(port: chrome.runtime.Port): void {
  let closed = false;
  port.onDisconnect.addListener(() => { closed = true; });
  const send = (e: SetupEvent) => { if (!closed) port.postMessage(e); };

  port.onMessage.addListener(async (req: SetupRequest) => {
    if (req.type === 'status') {
      send({ type: 'status', ready: !!(await loadExplainConfig()), builtIn: await builtInState() });
      return;
    }
    if (req.type === 'useBuiltIn') {
      const api = lm();
      if (!api || (await builtInState()) === 'unavailable') {
        send({ type: 'error', error: "This browser can't run built-in AI. Connect your own key instead." });
        return;
      }
      try {
        // Downloads the model the first time; reports progress as it goes.
        const s = await api.create({
          monitor: (m) => m.addEventListener('downloadprogress', (e) => send({ type: 'progress', pct: Math.round(((e as unknown as { loaded: number }).loaded ?? 0) * 100) })),
        });
        s.destroy();
        await saveExplainConfig(BUILT_IN);
        send({ type: 'connected', label: "your browser's built-in AI" });
      } catch (err) {
        // Chrome wants the download started from a click in the page; the page side does that.
        if ((err as Error)?.name === 'NotAllowedError') { send({ type: 'error', error: 'gesture', gesture: true }); return; }
        send({ type: 'error', error: "Couldn't start the built-in AI. Try again, or connect your own key instead." });
      }
      return;
    }
    if (req.type === 'connect') {
      const info = providerInfo(req.provider);
      const apiKey = String(req.apiKey ?? '').trim();
      if (!apiKey) { send({ type: 'error', error: 'Paste your key first.' }); return; }
      const cfg: ExplainConfig = { provider: req.provider, apiKey, model: info.defaultModel };
      const provider = getProvider(cfg.provider);
      try {
        await provider.test(cfg);
        await saveExplainConfig(cfg);
        send({ type: 'connected', label: info.label.replace(/ \(.*\)$/, '') });
      } catch (err) {
        const d = provider.describeError(err);
        send({ type: 'error', error: d.needsKey ? "That key didn't work. Check that you copied all of it, then try again." : d.error });
      }
    }
  });
}

// Built-in AI was started from the page (it needed the click): save the choice.
export async function saveBuiltIn(): Promise<void> {
  await saveExplainConfig(BUILT_IN);
}
