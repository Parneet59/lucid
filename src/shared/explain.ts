// Explain-selection config: bring your own API key, stored only in this browser.

// Which browser this is, for naming its built-in AI. (Whether it has one is
// checked separately, by looking for the API itself, never by the name.)
export function browserName(): string {
  const nav = globalThis.navigator as (Navigator & { userAgentData?: { brands?: { brand: string }[] } }) | undefined;
  const brands = nav?.userAgentData?.brands?.map((b) => b.brand) ?? [];
  if (brands.includes('Microsoft Edge') || /\bEdg\//.test(nav?.userAgent ?? '')) return 'Edge';
  return 'Chrome';
}
export const builtInAiName = () => `${browserName()} built-in AI`;
// Does this browser have a built-in AI at all?
export const hasBuiltInAi = () => 'LanguageModel' in globalThis;

export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'chrome' | 'custom';

export interface ExplainConfig {
  provider: ProviderId;
  apiKey: string;
  model: string;
  baseUrl?: string; // custom (OpenAI-compatible) only
}

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  key: 'required' | 'optional' | 'none';
  keyHint: string;
  keyUrl: string;
  note: string;            // one line under the picker: what this option is
  models: { id: string; label: string }[];
  defaultModel: string;
  baseUrl?: string;        // OpenAI-compatible endpoint (custom: typed in)
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: 'chrome',
    label: `${builtInAiName()} (Free, no key needed)`,
    key: 'none',
    keyHint: '',
    keyUrl: 'https://developer.chrome.com/docs/ai/get-started',
    note: `Free and private. It runs on this computer, so there's no key and your text isn't sent anywhere. ${browserName()} downloads it once, the first time you use it. Answers are shorter and simpler than the cloud services give.`,
    models: [{ id: 'gemini-nano', label: 'Built-in model (on this device)' }],
    defaultModel: 'gemini-nano',
  },
  {
    id: 'anthropic',
    label: 'Claude (Anthropic) · your own API key',
    key: 'required',
    keyHint: 'sk-ant-…',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    note: 'Uses your Anthropic API key.',
    models: [
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (best)' },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (balanced)' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest, cheapest)' },
    ],
    defaultModel: 'claude-opus-5-5',
  },
  {
    id: 'openai',
    label: 'OpenAI (ChatGPT models) · your own API key',
    key: 'required',
    keyHint: 'sk-…',
    keyUrl: 'https://platform.openai.com/api-keys',
    note: 'Uses your OpenAI API key (separate from a ChatGPT subscription).',
    models: [
      { id: 'gpt-5', label: 'GPT-5 (best)' },
      { id: 'gpt-5-mini', label: 'GPT-5 mini (balanced)' },
      { id: 'gpt-5-nano', label: 'GPT-5 nano (fastest, cheapest)' },
    ],
    defaultModel: 'gpt-5-mini',
    baseUrl: 'https://api.openai.com/v1',
  },
  {
    id: 'gemini',
    label: 'Google Gemini · your own API key',
    key: 'required',
    keyHint: 'AIza…',
    keyUrl: 'https://aistudio.google.com/app/apikey',
    note: 'Uses a Gemini API key from Google AI Studio (it has a free tier).',
    models: [
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (best)' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (balanced)' },
      { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite (fastest, cheapest)' },
    ],
    defaultModel: 'gemini-2.5-flash',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  },
  {
    id: 'custom',
    label: 'Other OpenAI-compatible service · your own server or key',
    key: 'optional',
    keyHint: 'Key, if the service needs one',
    keyUrl: '',
    note: 'For any service with an OpenAI-compatible API: OpenRouter, Mistral, Groq, DeepSeek, Together, or a model on your own computer with Ollama or LM Studio. Enter its base URL and the model name it uses.',
    models: [],
    defaultModel: '',
  },
];

export const providerInfo = (id: ProviderId) => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];

// Ready to use: has what its provider needs.
export function configReady(c: ExplainConfig | undefined | null): c is ExplainConfig {
  if (!c) return false;
  const info = PROVIDERS.find((p) => p.id === c.provider);
  if (!info) return false;
  if (info.key === 'required' && !c.apiKey) return false;
  if (c.provider === 'custom' && (!c.baseUrl || !c.model)) return false;
  return true;
}

// The endpoint an OpenAI-compatible provider is called at (no trailing slash).
export function baseUrlOf(c: ExplainConfig): string {
  return ((c.provider === 'custom' ? c.baseUrl : providerInfo(c.provider).baseUrl) ?? '').trim().replace(/\/+$/, '');
}

// The host permission an endpoint needs, e.g. "https://openrouter.ai/*".
export function originPattern(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `${u.protocol}//${u.hostname}/*`;
  } catch { return null; }
}

const KEY = 'explain';

export async function loadExplainConfig(): Promise<ExplainConfig | null> {
  const c = (await chrome.storage.local.get(KEY))[KEY] as ExplainConfig | undefined;
  return configReady(c) ? c : null;
}

export async function saveExplainConfig(c: ExplainConfig | null): Promise<void> {
  if (c) await chrome.storage.local.set({ [KEY]: c });
  else await chrome.storage.local.remove(KEY);
}

// What the content script sends over the 'lucid-explain' port.
export type AiAction = 'explain' | 'define' | 'simplify' | 'ask' | 'translate' | 'summarize' | 'keypoints';

// Earlier turns of a conversation about one selection: the first answer, then
// each follow-up question and its answer. The newest question is last.
export interface AiTurn { role: 'user' | 'assistant'; content: string }

export interface ExplainRequest {
  action: AiAction;
  question?: string;  // ask
  language?: string;  // translate (the card's choice; the background falls back to the saved one)
  selection: string;
  context: string;   // surrounding paragraph(s)
  section?: string;  // the heading the selection sits under
  turns?: AiTurn[];  // follow-ups: everything after the first question
  title: string;
  url: string;
  // Added by the background from Settings, never by the page.
  prefs?: { instruction?: string; language?: string };
}

export type ExplainEvent =
  | { type: 'text'; text: string }
  | { type: 'done' }
  | { type: 'error'; error: string; needsKey?: boolean };

// Language for Translate. Stored on its own so it works without re-saving the key.
const LANG_KEY = 'translateTo';

export function defaultLanguage(): string {
  const code = (chrome.i18n?.getUILanguage?.() ?? navigator.language ?? 'en').split('-')[0];
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? 'English'; } catch { return 'English'; }
}

export async function loadTranslateTo(): Promise<string> {
  return ((await chrome.storage.local.get(LANG_KEY))[LANG_KEY] as string | undefined) || defaultLanguage();
}

export async function saveTranslateTo(lang: string): Promise<void> {
  await chrome.storage.local.set({ [LANG_KEY]: lang });
}

// Voice language for each, so a translation is read aloud in its own language.
export const LANGUAGE_CODES: Record<string, string> = {
  English: 'en', Spanish: 'es', French: 'fr', German: 'de', Italian: 'it', Portuguese: 'pt', Dutch: 'nl', Polish: 'pl', Russian: 'ru', Ukrainian: 'uk',
  Turkish: 'tr', Arabic: 'ar', Hebrew: 'he', Hindi: 'hi', Bengali: 'bn', Urdu: 'ur', Tamil: 'ta', Telugu: 'te', Marathi: 'mr', Punjabi: 'pa',
  'Chinese (Simplified)': 'zh-CN', 'Chinese (Traditional)': 'zh-TW', Japanese: 'ja', Korean: 'ko', Vietnamese: 'vi', Thai: 'th', Indonesian: 'id',
  Malay: 'ms', Filipino: 'fil', Swahili: 'sw', Greek: 'el', Swedish: 'sv', Norwegian: 'nb', Danish: 'da', Finnish: 'fi', Czech: 'cs', Romanian: 'ro', Hungarian: 'hu',
};

export const LANGUAGES = [
  'English', 'Spanish', 'French', 'German', 'Italian', 'Portuguese', 'Dutch', 'Polish', 'Russian', 'Ukrainian',
  'Turkish', 'Arabic', 'Hebrew', 'Hindi', 'Bengali', 'Urdu', 'Tamil', 'Telugu', 'Marathi', 'Punjabi',
  'Chinese (Simplified)', 'Chinese (Traditional)', 'Japanese', 'Korean', 'Vietnamese', 'Thai', 'Indonesian',
  'Malay', 'Filipino', 'Swahili', 'Greek', 'Swedish', 'Norwegian', 'Danish', 'Finnish', 'Czech', 'Romanian', 'Hungarian',
];
