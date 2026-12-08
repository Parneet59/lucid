import type { Provider } from './index';
import { conversation, systemFor } from './index';
import { baseUrlOf, originPattern, providerInfo, type ExplainConfig } from '../../shared/explain';

// OpenAI, Gemini (through Google's OpenAI-compatible endpoint) and any other
// OpenAI-compatible service (OpenRouter, Mistral, Groq, Ollama, LM Studio...).

class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

const nameOf = (cfg: ExplainConfig) => {
  if (cfg.provider !== 'custom') return providerInfo(cfg.provider).label.replace(/ \(.*\)$/, '');
  try { return new URL(cfg.baseUrl ?? '').hostname || 'the service'; } catch { return 'the service'; }
};

async function call(cfg: ExplainConfig, body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  const base = baseUrlOf(cfg);
  const origin = originPattern(base);
  if (!origin) throw new ApiError('The base URL looks wrong. It should start with https:// (or http:// for a model on this computer).', 0);
  if (!(await chrome.permissions.contains({ origins: [origin] }))) {
    throw new ApiError(`Lucid needs permission to reach ${nameOf(cfg)}. Save the AI settings again in Lucid Settings.`, 403);
  }
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cfg.apiKey) headers.authorization = `Bearer ${cfg.apiKey}`;
  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, { method: 'POST', headers, body: JSON.stringify({ model: cfg.model, ...body }), signal });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(`Couldn't reach ${nameOf(cfg)}. Check the connection${cfg.provider === 'custom' ? ' and the base URL' : ''}.`, 0);
  }
  if (!res.ok) {
    let detail = '';
    try {
      const j = await res.json();
      const e = Array.isArray(j) ? j[0]?.error : j?.error;
      detail = String(e?.message ?? j?.message ?? j?.detail ?? '').slice(0, 200);
    } catch { /* not JSON */ }
    throw new ApiError(detail, res.status);
  }
  return res;
}

const messages = (system: string, user: string) => [{ role: 'system', content: system }, { role: 'user', content: user }];
const chat = (req: Parameters<typeof conversation>[0]) => [{ role: 'system', content: systemFor(req) }, ...conversation(req)];

export const openAiCompatProvider: Provider = {
  async explain(cfg, req, onText, signal) {
    const res = await call(cfg, { stream: true, messages: chat(req) }, signal);
    if (!res.body) throw new ApiError('Empty response.', 0);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        try {
          const j = JSON.parse(data);
          if (j.error) throw new ApiError(String(j.error.message ?? j.error), 500);
          const t = j.choices?.[0]?.delta?.content;
          if (typeof t === 'string' && t) onText(t);
        } catch (err) {
          if (err instanceof ApiError) throw err; // a partial line: wait for more
        }
      }
    }
  },

  async test(cfg) {
    await call(cfg, { stream: false, messages: messages('Reply with the single word OK.', 'Say OK.') });
  },

  describeError(err) {
    if (err instanceof ApiError) {
      if (err.status === 0) return { error: err.message };
      if (err.status === 401) return { error: `Your API key was rejected. Check it in Lucid Settings.`, needsKey: true };
      if (err.status === 403) return { error: err.message || "Your API key doesn't have access to this model.", needsKey: /permission/i.test(err.message) };
      if (err.status === 404) return { error: `Model not found${err.message ? ` (${err.message})` : ''}. Check the model name in Lucid Settings.` };
      if (err.status === 429) return { error: 'Rate limited or out of credits. Try again in a moment, or check your plan.' };
      if (err.status >= 500) return { error: 'The AI service is busy right now. Try again in a moment.' };
      return { error: `The AI service couldn't answer (error ${err.status}${err.message ? `: ${err.message}` : ''}). Try again.` };
    }
    return { error: String((err as Error)?.message ?? err) };
  },
};
