import type { AiAction } from './explain';

// The reader's own additions to Lucid's AI: an optional instruction per action
// and the language answers should be in. Lucid's core instructions (in the
// background) always come first and can't be changed; these are appended after them.

export const INSTRUCTION_ACTIONS: { id: AiAction; name: string; hint: string; example: string }[] = [
  { id: 'explain', name: 'Explain', hint: 'When you ask what a passage means.', example: 'e.g. Use simple words. Mention one example when it helps.' },
  { id: 'define', name: 'Define', hint: 'When you select a single word.', example: 'e.g. Also give the word\'s origin in a few words.' },
  { id: 'simplify', name: 'Simplify', hint: 'When you rewrite a passage to read more easily.', example: 'e.g. Aim for a 12-year-old reader.' },
  { id: 'ask', name: 'Ask', hint: 'When you ask your own question.', example: 'e.g. Be direct and skip caveats unless they matter.' },
  { id: 'translate', name: 'Translate', hint: 'When you translate selected text.', example: 'e.g. Keep technical terms in English.' },
  { id: 'summarize', name: 'Summarize', hint: 'When you summarize a long selection.', example: 'e.g. Focus on numbers and decisions.' },
  { id: 'keypoints', name: 'Article summary', hint: 'The key points under an article\'s title.', example: 'e.g. Point out anything that sounds like opinion.' },
];

export const MAX_INSTRUCTION = 400;
export type AiInstructions = Partial<Record<AiAction, string>>;
const INSTR_KEY = 'aiInstructions';
const LANG_KEY = 'aiLanguage'; // '' = the same language as the text

export async function loadInstructions(): Promise<AiInstructions> {
  const got = (await chrome.storage.local.get(INSTR_KEY))[INSTR_KEY] as AiInstructions | undefined;
  const out: AiInstructions = {};
  for (const a of INSTRUCTION_ACTIONS) {
    const v = got?.[a.id];
    if (typeof v === 'string' && v.trim()) out[a.id] = v.slice(0, MAX_INSTRUCTION);
  }
  return out;
}

export async function saveInstruction(action: AiAction, text: string): Promise<void> {
  const all = await loadInstructions();
  const t = text.trim().slice(0, MAX_INSTRUCTION);
  if (t) all[action] = t; else delete all[action];
  await chrome.storage.local.set({ [INSTR_KEY]: all });
}

export async function loadAiLanguage(): Promise<string> {
  const v = (await chrome.storage.local.get(LANG_KEY))[LANG_KEY];
  return typeof v === 'string' ? v.slice(0, 60) : '';
}

export async function saveAiLanguage(lang: string): Promise<void> {
  await chrome.storage.local.set({ [LANG_KEY]: lang });
}
