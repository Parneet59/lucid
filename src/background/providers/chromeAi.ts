import type { Provider } from './index';
import { conversation, systemFor } from './index';
import { browserName, builtInAiName } from '../../shared/explain';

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
  if (!lm) throw new ChromeAiError(`This browser doesn't have built-in AI. Choose another AI in Lucid Settings.`);
  return lm;
}

async function ready(): Promise<LmStatic> {
  const lm = api();
  const a = await lm.availability();
  if (a === 'unavailable') throw new ChromeAiError(`${browserName()}'s built-in AI can't run on this device. It needs more memory or free disk space. Choose another AI in Lucid Settings.`);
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
    if ((err as Error)?.name === 'NotAllowedError') return { error: `${builtInAiName()} needs a one-time download. Start it in Lucid Settings.`, needsKey: true };
    if (/quota|too large|context/i.test(msg)) return { error: "That's too much text for the built-in AI. Try a shorter selection." };
    return { error: `${builtInAiName()} couldn't answer. Try again.`, detail: msg.slice(0, 200) };
  },
};
