import type { Provider } from './index';
import { conversation, maxTokensFor, systemFor } from './index';
import { baseUrlOf, insecureUrl, originPattern, providerInfo, type ExplainConfig } from '../../shared/explain';

// OpenAI, Gemini (through Google's OpenAI-compatible endpoint) and any other
// OpenAI-compatible service (OpenRouter, Mistral, Groq, Ollama, LM Studio...).

// message: Lucid's own words (shown as is) when own is true; otherwise the
// service's text, which is kept out of pages and shown only by Settings → Test.
class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly own = false) { super(message); }
}

const nameOf = (cfg: ExplainConfig) => {
  if (cfg.provider !== 'custom') return providerInfo(cfg.provider).label.replace(/ \(.*\)$/, '');
  try { return new URL(cfg.baseUrl ?? '').hostname || 'the service'; } catch { return 'the service'; }
};

async function call(cfg: ExplainConfig, body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  const base = baseUrlOf(cfg);
  if (insecureUrl(base)) throw new ApiError('This address needs https://. Plain http:// only works for a model on this computer (localhost). Change it in Lucid Settings.', 0, true);
  const origin = originPattern(base);
  if (!origin) throw new ApiError('The server address looks wrong. It should start with https:// (or http://localhost for a model on this computer).', 0, true);
  if (!(await chrome.permissions.contains({ origins: [origin] }))) {
    throw new ApiError(`Lucid needs permission to reach ${nameOf(cfg)}. Save the AI settings again in Lucid Settings.`, 403, true);
  }
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cfg.apiKey) headers.authorization = `Bearer ${cfg.apiKey}`;
  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, { method: 'POST', headers, body: JSON.stringify({ model: cfg.model, ...body }), signal });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(`Couldn't reach ${nameOf(cfg)}. Check the connection${cfg.provider === 'custom' ? ' and the server address' : ''}.`, 0, true);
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

// Reasoning models think before the first word by default. Ask for the least thinking
// each model allows (only for models known to take it: other services may reject it).
export function reasoningFor(cfg: ExplainConfig): string | undefined {
  const m = cfg.model;
  if (cfg.provider === 'openai') {
    if (/^gpt-5(-mini|-nano)?$/.test(m)) return 'minimal';
    if (/^gpt-5\.\d/.test(m)) return 'none';
    if (/^o\d/.test(m)) return 'low';
    return undefined;
  }
  if (cfg.provider === 'gemini') {
    if (/^gemini-2\.5-flash/.test(m)) return 'none';
    if (/^gemini-\d/.test(m)) return 'low'; // 3.x and Pro can't switch thinking off
  }
  return undefined;
}

function speedParams(cfg: ExplainConfig, req: Parameters<typeof maxTokensFor>[0]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const effort = reasoningFor(cfg);
  if (effort) out.reasoning_effort = effort;
  // OpenAI's reasoning models take max_completion_tokens; everyone else max_tokens.
  if (cfg.provider === 'openai') out.max_completion_tokens = maxTokensFor(req) + (effort && effort !== 'none' && effort !== 'minimal' ? 1500 : 0);
  else out.max_tokens = maxTokensFor(req) + (effort && effort !== 'none' ? 1500 : 0);
  return out;
}

const messages = (system: string, user: string) => [{ role: 'system', content: system }, { role: 'user', content: user }];
const chat = (req: Parameters<typeof conversation>[0]) => [{ role: 'system', content: systemFor(req) }, ...conversation(req)];

export const openAiCompatProvider: Provider = {
  async explain(cfg, req, onText, signal) {
    const res = await call(cfg, { stream: true, messages: chat(req), ...speedParams(cfg, req) }, signal);
    if (!res.body) throw new ApiError("The AI service sent an empty answer. Try again.", 0, true);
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
      if (err.own) return { error: err.message, needsKey: err.status === 403 };
      const detail = err.message || undefined;
      if (err.status === 401) return { error: 'Your API key was rejected. Check it in Lucid Settings.', needsKey: true, detail };
      if (err.status === 403) return { error: "Your API key doesn't have access to this model.", detail };
      if (err.status === 404) return { error: 'Model not found. Check the model name in Lucid Settings.', detail };
      if (err.status === 429) return { error: 'Rate limited or out of credits. Try again in a moment, or check your plan.', detail };
      if (err.status >= 500) return { error: 'The AI service is busy right now. Try again in a moment.', detail };
      return { error: `The AI service couldn't answer (error ${err.status}). Try again.`, detail };
    }
    return { error: 'Something went wrong getting an answer. Try again.', detail: String((err as Error)?.message ?? err).slice(0, 200) };
  },
};
