import Anthropic from '@anthropic-ai/sdk';
import type { Provider } from './index';
import { conversation, maxTokensFor, systemFor } from './index';

const REFUSED = 'The model declined to explain this passage.';

function client(apiKey: string): Anthropic {
  // The user supplies their own key and it never leaves their browser except
  // to call Anthropic, so a browser-side client is the intended setup here.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 });
}

export const anthropicProvider: Provider = {
  async explain(cfg, req, onText, signal) {
    // Speed: low effort everywhere. Haiku answers without thinking first (fastest first
    // word); it has no server-side fallback, so that's only sent for the other models.
    const haiku = /haiku/.test(cfg.model);
    const stream = client(cfg.apiKey).beta.messages.stream(
      {
        model: cfg.model,
        max_tokens: maxTokensFor(req),
        output_config: { effort: 'low' },
        ...(haiku
          ? { thinking: { type: 'disabled' as const } }
          : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
        system: systemFor(req),
        messages: conversation(req),
      },
      { signal },
    );
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') onText(event.delta.text);
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal') {
      throw new Error(REFUSED);
    }
  },

  async test(cfg) {
    await client(cfg.apiKey).models.retrieve(cfg.model);
  },

  describeError,
};

function describeError(err: unknown): { error: string; needsKey?: boolean; detail?: string } {
  if (err instanceof Anthropic.AuthenticationError) return { error: 'Your API key was rejected. Check it in Lucid Settings.', needsKey: true };
  if (err instanceof Anthropic.PermissionDeniedError) return { error: "Your API key doesn't have access to this model." };
  if (err instanceof Anthropic.NotFoundError) return { error: 'Model not found. Pick another in Lucid Settings.' };
  if (err instanceof Anthropic.RateLimitError) return { error: 'Rate limited by Anthropic. Try again in a moment.' };
  if (err instanceof Anthropic.APIConnectionError) return { error: "Couldn't reach Anthropic. Check your connection." };
  if (err instanceof Anthropic.APIError && (err.status ?? 0) >= 500) return { error: 'Claude is busy right now. Try again in a moment.' };
  if (err instanceof Anthropic.APIError) return { error: `Claude couldn't answer (error ${err.status ?? 'unknown'}). Try again.`, detail: err.message.slice(0, 200) };
  if ((err as Error)?.message === REFUSED) return { error: REFUSED };
  return { error: 'Something went wrong getting an answer. Try again.', detail: String((err as Error)?.message ?? err).slice(0, 200) };
}
