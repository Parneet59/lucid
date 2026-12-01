import type { AiAction, ExplainConfig, ExplainRequest, ProviderId } from '../../shared/explain';
import { anthropicProvider } from './anthropic';
import { chromeAiProvider } from './chromeAi';
import { openAiCompatProvider } from './openaiCompat';

// A provider streams an explanation. Register new ones here and in shared/explain.ts.
export interface Provider {
  explain(cfg: ExplainConfig, req: ExplainRequest, onText: (t: string) => void, signal: AbortSignal): Promise<void>;
  test(cfg: ExplainConfig): Promise<void>;
  describeError(err: unknown): { error: string; needsKey?: boolean };
}

const providers: Record<ProviderId, Provider> = {
  anthropic: anthropicProvider,
  openai: openAiCompatProvider,
  gemini: openAiCompatProvider,
  custom: openAiCompatProvider,
  chrome: chromeAiProvider,
};

export const getProvider = (id: ProviderId): Provider => providers[id] ?? anthropicProvider;

const COMMON = `You help someone while they read an article. They selected some text.
Use the surrounding context only to understand the selection. No headings, no preamble, no restating the request.`;

export const SYSTEM_PROMPTS: Record<AiAction, string> = {
  explain: `${COMMON}
Explain the selection, adapting to what it is:
- A single word or term: what it means here, in this article's context (not every dictionary sense).
- A name, place, event, organisation, or reference: who or what it is, and why it matters in this article.
- A phrase, sentence, or passage: what it means in plainer words, and how it fits the point being made.
Two to four short sentences. If the meaning is genuinely unclear, say so and give the most likely reading.`,
  simplify: `${COMMON}
Rewrite the selected text in plain, easy words.
- Short sentences, common everyday words, no jargon; explain any term you must keep in a few words.
- Keep the same meaning and the same order of ideas. Do not add opinions or new facts.
- Output only the rewritten text, no more than the original length.`,
  ask: `${COMMON}
Answer the reader's question about the selected text.
- Use the selection and its context first. If the answer is not in the text, say so briefly, then answer from general knowledge and mark that part as general knowledge.
- Be direct and brief: two to five sentences unless the question needs a list.`,
  translate: `You translate text a reader selected in an article.
- Translate the selection into the requested language. Output only the translation.
- Keep names, numbers, and formatting. Use the context only to choose the right sense of ambiguous words.
- If the selection is already in the requested language, say so in one short line in that language.`,
  keypoints: `You help someone skim an article before (or instead of) reading all of it.
The article is given as numbered paragraphs like [12].
Reply in exactly this plain-text format, nothing else:
In brief: <one sentence, at most 30 words, with the article's main point>
- <key point, one sentence> [n]
Give 4 to 6 key points in the order they appear. End each with the number of the paragraph where the point is made, in square brackets.
Use only what the article says; no opinions, no preamble.`,
  summarize: `${COMMON}
Give the key points of the selected text as 2 to 5 short bullet points, each starting with "- ".
- Keep the author's main claim and the key evidence; drop examples and asides.
- No intro line, no conclusion line.`,
};

function instruction(req: ExplainRequest): string {
  switch (req.action) {
    case 'simplify': return 'Rewrite the selection in plain, easy words.';
    case 'ask': return `Question: ${req.question ?? ''}`;
    case 'translate': return `Translate the selection into ${req.language ?? 'English'}.`;
    case 'summarize': return 'List the key points of the selection.';
    default: return 'Explain the selection.';
  }
}

export function userPrompt(req: ExplainRequest): string {
  if (req.action === 'keypoints') {
    return [`Article: ${req.title}`, `URL: ${req.url}`, '', '<article>', req.selection, '</article>', '', 'Give the key points.'].join('\n');
  }
  return [
    `Article: ${req.title}`,
    `URL: ${req.url}`,
    '',
    '<context>',
    req.context,
    '</context>',
    '',
    '<selection>',
    req.selection,
    '</selection>',
    '',
    instruction(req),
  ].join('\n');
}
