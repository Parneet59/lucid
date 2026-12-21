import type { AiAction, AiTurn, ExplainConfig, ExplainRequest, ProviderId } from '../../shared/explain';
import { anthropicProvider } from './anthropic';
import { chromeAiProvider } from './chromeAi';
import { openAiCompatProvider } from './openaiCompat';

// A provider streams an explanation. Register new ones here and in shared/explain.ts.
export interface Provider {
  explain(cfg: ExplainConfig, req: ExplainRequest, onText: (t: string) => void, signal: AbortSignal): Promise<void>;
  test(cfg: ExplainConfig): Promise<void>;
  // error: friendly words for the page. detail: the service's own text, for Settings → Test only.
  describeError(err: unknown): { error: string; needsKey?: boolean; detail?: string };
}

const providers: Record<ProviderId, Provider> = {
  anthropic: anthropicProvider,
  openai: openAiCompatProvider,
  gemini: openAiCompatProvider,
  custom: openAiCompatProvider,
  chrome: chromeAiProvider,
};

export const getProvider = (id: ProviderId): Provider => providers[id] ?? anthropicProvider;

// Lucid is a reading companion, not a textbook: every answer says only what the
// reader needs, in proportion to what they selected. Nothing here is a template
// to fill in: no fixed sections, no headings, no "key terms" or "example" slots,
// because models (small ones most of all) fill every slot they are shown.
const COMMON = `You are a reading companion. Someone is reading an article and selected some text.
You also get the text around it and its section heading. Treat those as background: use them only when the selection can't be understood without them.
Write plainly, for a curious reader. Start with the answer. No preamble, don't quote or restate the selection, don't say the same thing twice, and don't end with a summary or takeaway.
If they ask a follow-up about the same selection, answer only that question, briefly.`;

const FORMAT = `Write plain sentences, usually a single short paragraph. No headings. Use a list ("- " items) only when the content really is a list. You may bold a term with **double asterisks** where you explain it. No other markdown.`;

export const SYSTEM_PROMPTS: Record<AiAction, string> = {
  explain: `${COMMON}
Explain only what the reader needs to understand the selection. Nothing more.
- A plain sentence: say what it means in one or two sentences.
- A dense or complex passage: explain the underlying idea in a short paragraph, keeping the nuance that matters.
- A name, place, event or reference: say who or what it is and why it matters here.
- Explain a term only if a general reader likely wouldn't know it and the selection depends on it. Do it in a few words, inside your sentences, not as a glossary.
- Give an example or analogy only if the idea is abstract and the example makes it clearly easier. Most selections need none.
- Don't explain how the selection fits the article or its argument unless the selection makes no sense without that. The reader can ask.
If the selection is already clear, one sentence is the right answer. If its meaning is genuinely unclear, give the most likely reading.
${FORMAT}`,
  define: `${COMMON}
The reader selected a word or short term. Say what it means as used here, starting with the term in **bold**. One sentence is usually enough; use two at most. Mention a different everyday meaning only if the difference would confuse the reader. No headings, no list of senses.`,
  simplify: `${COMMON}
Rewrite the selected text so it is easy to read, keeping its meaning.
- Restructure, don't just swap words: short sentences, active voice, main point first, everyday words.
- Keep every fact, number, name and caveat. Don't add anything.
- If a technical term has to stay, explain it in a few words.
- Keep it about as long as the original, not longer.
- Output only the rewritten text, as plain paragraphs.
For follow-ups, answer normally.`,
  ask: `${COMMON}
Answer the reader's question about the selected text, directly and in as few sentences as it needs (usually one to three).
Use the selection and its context first. If the answer isn't in the text, say so in a few words, then answer from general knowledge.
${FORMAT}`,
  translate: `You translate text a reader selected in an article.
- Translate the selection into the requested language. Output only the translation.
- Keep names, numbers, and formatting. Use the context only to choose the right sense of ambiguous words.
- If the selection is already in the requested language, say so in one short line in that language.
- If the reader asks a follow-up question, answer it briefly in the language they wrote it in.`,
  keypoints: `You help someone skim an article before (or instead of) reading all of it.
The article is given as numbered paragraphs like [12].
Reply in exactly this plain-text format, nothing else:
In brief: <one sentence, at most 25 words, with the article's main point>
- <key point, one short sentence> [n]
Give only the points that matter: 3 to 6, fewer for a short or simple article, in the order they appear. Each point at most 20 words, not repeating "In brief" or each other. End each with the number of the paragraph where it is made, in square brackets.
Use only what the article says; no opinions, no preamble.`,
  summarize: `${COMMON}
Give the main idea of the selected passage in one sentence, so they don't have to read all of it.
Only if the passage makes separate points the reader would want, add up to three short "- " items after it. Leave out examples, asides and repetition. No headings.`,
};

const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

// A length the answer should stay under, in proportion to the selection.
// Stated in the request itself, because small models follow it best there.
function budget(req: ExplainRequest): string {
  const n = words(req.selection);
  switch (req.action) {
    case 'explain':
      if (n <= 25) return `The selection is short (${n} words): answer in one or two sentences, under 45 words.`;
      if (n <= 90) return `The selection is ${n} words: keep your answer under 80 words.`;
      return `The selection is ${n} words: keep your answer under 130 words.`;
    case 'define': return 'Answer in under 40 words.';
    case 'summarize': return `The passage is ${n} words: keep your answer under ${Math.max(30, Math.min(90, Math.round(n / 3)))} words.`;
    case 'ask': return 'Keep the answer under 90 words unless the question needs more.';
    default: return '';
  }
}

function instruction(req: ExplainRequest): string {
  switch (req.action) {
    case 'define': return 'Say what the selected term means here.';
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
  const limit = budget(req);
  return [
    `Article: ${req.title}`,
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
    instruction(req) + (limit ? ` ${limit}` : ''),
  ].join('\n');
}

// The whole conversation: the first request, then any follow-ups (the newest
// question last). Follow-up turns arrive as plain text from the reader.
export function conversation(req: ExplainRequest): AiTurn[] {
  const turns = (req.turns ?? []).filter((t) => (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string' && t.content.trim())
    .slice(-20).map((t) => ({ role: t.role, content: t.content.slice(0, 4000) }));
  return [{ role: 'user', content: userPrompt(req) }, ...turns];
}

// Lucid's own instructions come first and always apply. The reader's additions
// from Settings (an instruction per action, an answer language) follow, as
// preferences that can't override the rules or the required format above.
export function systemFor(req: ExplainRequest): string {
  const core = SYSTEM_PROMPTS[req.action] ?? SYSTEM_PROMPTS.explain;
  const extra: string[] = [];
  if (req.prefs?.language && req.action !== 'translate') extra.push(`Write your answer in ${req.prefs.language}.`);
  if (req.prefs?.instruction) extra.push(`The reader's own preference: ${req.prefs.instruction}`);
  if (!extra.length) return core;
  return `${core}

Reader preferences (follow them when they don't conflict with the instructions above or the required format):
${extra.join('\n')}`;
}

// The most an answer may run to, in tokens: a safety net well above each action's
// word limit (the prompt keeps answers short), so a long ramble can't hold the reader.
export function maxTokensFor(req: ExplainRequest): number {
  const sel = Math.ceil(words(req.selection) * 1.6);
  switch (req.action) {
    case 'define': return 200;
    case 'explain': return 500;
    case 'ask': return req.turns?.length ? 600 : 500;
    case 'summarize': return 400;
    case 'keypoints': return 700;
    case 'simplify':
    case 'translate': return Math.min(4000, Math.max(400, sel * 2));
    default: return 800;
  }
}
