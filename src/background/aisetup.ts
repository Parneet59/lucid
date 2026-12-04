// First-use AI setup, asked for from the AI card in a page: is an AI set up,
// can the browser's built-in model be used, and connecting a key inline.
import { loadExplainConfig, originPattern, baseUrlOf, providerInfo, saveExplainConfig, type ExplainConfig } from '../shared/explain';
import { getProvider } from './providers';

export type BuiltInState = 'available' | 'downloadable' | 'downloading' | 'unavailable';

export type SetupRequest =
  | { type: 'status' }
  | { type: 'useBuiltIn' }
  | { type: 'connect'; provider: 'anthropic' | 'openai' | 'gemini' | 'custom'; apiKey: string; baseUrl?: string; model?: string };

export type SetupEvent =
  | { type: 'status'; ready: boolean; builtIn: BuiltInState }
  | { type: 'progress'; pct: number }
  | { type: 'connected'; label: string }
  | { type: 'error'; error: string; gesture?: boolean; permission?: boolean };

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
      // Built-in AI already on this computer: just use it, no setup screen.
      const builtIn = await builtInState();
      let ready = !!(await loadExplainConfig());
      if (!ready && builtIn === 'available') { await saveExplainConfig(BUILT_IN); ready = true; }
      send({ type: 'status', ready, builtIn });
      return;
    }
    if (req.type === 'useBuiltIn') {
      const api = lm();
      if (!api || (await builtInState()) === 'unavailable') {
        send({ type: 'error', error: "This browser can't run built-in AI. Use your own AI service instead." });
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
        send({ type: 'error', error: "Couldn't start the built-in AI. Try again, or use your own AI service instead." });
      }
      return;
    }
    if (req.type === 'connect') {
      const custom = req.provider === 'custom';
      const info = providerInfo(req.provider);
      const apiKey = String(req.apiKey ?? '').trim();
      const cfg: ExplainConfig = { provider: req.provider, apiKey, model: custom ? String(req.model ?? '').trim() : info.defaultModel };
      if (custom) {
        cfg.baseUrl = String(req.baseUrl ?? '').trim();
        if (!originPattern(cfg.baseUrl)) { send({ type: 'error', error: 'Enter the server address, starting with https:// or http://.' }); return; }
        if (!cfg.model) { send({ type: 'error', error: 'Enter the model name your service uses.' }); return; }
      } else if (!apiKey) { send({ type: 'error', error: 'Paste your key first.' }); return; }
      // A service Lucid doesn't know yet needs Chrome's OK, which only Settings can ask for.
      if (custom) {
        const origin = originPattern(baseUrlOf(cfg))!;
        if (!(await chrome.permissions.contains({ origins: [origin] }))) {
          await chrome.storage.session.set({ aiDraft: cfg }).catch(() => {});
          send({ type: 'error', permission: true, error: 'Chrome needs your OK before Lucid can reach this address.' });
          return;
        }
      }
      const provider = getProvider(cfg.provider);
      try {
        await provider.test(cfg);
        await saveExplainConfig(cfg);
        send({ type: 'connected', label: custom ? new URL(cfg.baseUrl!).hostname : info.label.replace(/ \(.*\)$/, '') });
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
