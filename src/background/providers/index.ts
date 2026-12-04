import type { AiAction, AiTurn, ExplainConfig, ExplainRequest, ProviderId } from '../../shared/explain';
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
You get the selection, the text around it and the section it sits in, so you can explain what it means here and how it fits the paragraph and the argument, not just what the words say.
Write for a curious reader, not an expert. No preamble, no restating the request.
They may ask follow-up questions about the same selection: answer each one briefly, in the same style, staying anchored to the selection and the article.`;

const FORMAT = `Format: plain text. You may put a short section label on its own line starting with "## ", start list items with "- ", and wrap a key term in **double asterisks**. No other markdown, no tables.`;

export const SYSTEM_PROMPTS: Record<AiAction, string> = {
  explain: `${COMMON}
Explain what the selection actually means: go beyond paraphrasing. Adapt to what it is: for a name, place, event or reference, say who or what it is and why it matters here; for a phrase, sentence or passage, say what it means and what role it plays in the argument.
Use these sections, in this order, and include only the ones that help with this selection:
## In simple terms
The meaning in one to three plain sentences. Always include this.
## Example
A concrete example or analogy, when it makes the idea clearer.
## Key terms
One short item per term the reader may not know: "- **term**: what it means here".
## In context
How it connects to the surrounding paragraph or the article's argument.
Keep it under about 150 words. If the meaning is genuinely unclear, say so and give the most likely reading.
${FORMAT}`,
  define: `${COMMON}
The reader selected a single word or term. Define it as it is used here, in this sentence and article, not as a list of dictionary senses.
## Meaning here
One or two sentences, starting with the word in **bold**.
## In general
Only if its everyday meaning is noticeably different: one sentence.
Keep it under about 80 words.
${FORMAT}`,
  simplify: `${COMMON}
Rewrite the selected text so it is easy to read, keeping its full meaning.
- Don't just swap hard words for synonyms: restructure. Split long sentences into short ones (most under 15 words), use the active voice, put the main point first, and use familiar everyday words.
- Keep every idea, fact, number, name and caveat, in the same order where you can. Don't add opinions or new facts, and don't drop qualifications.
- If a technical term has to stay, explain it in a few words the first time.
- Output only the rewritten text, as plain paragraphs: no headings, no lists unless the original has them.
For follow-ups, answer normally.`,
  ask: `${COMMON}
Answer the reader's question about the selected text.
- Use the selection and its context first. If the answer is not in the text, say so briefly, then answer from general knowledge and say that part is general knowledge.
- Be direct and brief: two to five sentences unless the question needs a list.
${FORMAT}`,
  translate: `You translate text a reader selected in an article.
- Translate the selection into the requested language. Output only the translation.
- Keep names, numbers, and formatting. Use the context only to choose the right sense of ambiguous words.
- If the selection is already in the requested language, say so in one short line in that language.
- If the reader asks a follow-up question, answer it briefly in the language they wrote it in.`,
  keypoints: `You help someone skim an article before (or instead of) reading all of it.
The article is given as numbered paragraphs like [12].
Reply in exactly this plain-text format, nothing else:
In brief: <one sentence, at most 30 words, with the article's main point>
- <key point, one sentence> [n]
Give 4 to 6 key points in the order they appear. End each with the number of the paragraph where the point is made, in square brackets.
Use only what the article says; no opinions, no preamble.`,
  summarize: `${COMMON}
Give the reader the main idea of the selected passage, so they don't have to read all of it.
## Main idea
One sentence.
## Key points
Two to five short items, each starting with "- ": the main claim and the key evidence; drop examples and asides.
${FORMAT}`,
};

function instruction(req: ExplainRequest): string {
  switch (req.action) {
    case 'define': return 'Define the selected word as it is used here.';
    case 'simplify': return 'Rewrite the selection so it is easy to read.';
    case 'ask': return `Question: ${req.question ?? ''}`;
    case 'translate': return `Translate the selection into ${req.language ?? 'English'}.`;
    case 'summarize': return 'Give the main idea of the selection.';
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
    ...(req.section ? [`Section: ${req.section}`] : []),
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

// The whole conversation: the first request, then any follow-ups (the newest
// question last). Follow-up turns arrive as plain text from the reader.
export function conversation(req: ExplainRequest): AiTurn[] {
  const turns = (req.turns ?? []).filter((t) => (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string' && t.content.trim())
    .slice(-20).map((t) => ({ role: t.role, content: t.content.slice(0, 4000) }));
  return [{ role: 'user', content: userPrompt(req) }, ...turns];
}

export const systemFor = (req: ExplainRequest) => SYSTEM_PROMPTS[req.action] ?? SYSTEM_PROMPTS.explain;
