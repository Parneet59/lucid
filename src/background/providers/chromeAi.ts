import type { Provider } from './index';
import { conversation, systemFor } from './index';

// Chrome's built-in AI (the Prompt API, Gemini Nano on the device). No key, and
// nothing leaves the computer. Works in the extension's service worker.

interface LmSession { promptStreaming(input: string, opts?: { signal?: AbortSignal }): AsyncIterable<string>; destroy(): void }
interface LmStatic {
  availability(): Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>;
  create(opts: { initialPrompts?: { role: string; content: string }[]; signal?: AbortSignal }): Promise<LmSession>;
}

class ChromeAiError extends Error {}

function api(): LmStatic {
  const lm = (globalThis as unknown as { LanguageModel?: LmStatic }).LanguageModel;
  if (!lm) throw new ChromeAiError("Chrome's built-in AI isn't available in this browser. It needs desktop Chrome 138 or newer. Pick another provider in Lucid options.");
  return lm;
}

async function ready(): Promise<LmStatic> {
  const lm = api();
  const a = await lm.availability();
  if (a === 'unavailable') throw new ChromeAiError("Chrome's built-in AI can't run on this device (it needs enough memory and disk space). Pick another provider in Lucid options.");
  return lm;
}

export const chromeAiProvider: Provider = {
  async explain(_cfg, req, onText, signal) {
    const lm = await ready();
    const turns = conversation(req);
    const last = turns.pop()!;
    const session = await lm.create({ initialPrompts: [{ role: 'system', content: systemFor(req) }, ...turns], signal });
    try {
      for await (const chunk of session.promptStreaming(last.content, { signal })) onText(chunk);
    } finally {
      session.destroy();
    }
  },

  async test() {
    const lm = await ready();
    const s = await lm.create({}); // starts the model download the first time
    s.destroy();
  },

  describeError(err) {
    if (err instanceof ChromeAiError) return { error: err.message, needsKey: true };
    const msg = String((err as Error)?.message ?? err);
    if ((err as Error)?.name === 'NotAllowedError') return { error: "Chrome hasn't downloaded its built-in model yet. Open Lucid settings and press Test to start the download.", needsKey: true };
    if (/quota|too large|context/i.test(msg)) return { error: "That's too much text for Chrome's built-in model. Try a shorter selection, or a cloud provider." };
    return { error: `Chrome's built-in AI: ${msg}` };
  },
};
