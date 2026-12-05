import { sendToTab } from '../shared/inject';
import type { LucidResponse } from '../shared/messages';
import { loadSettings, updateSettings, type Settings } from '../shared/settings';
import { originPattern } from '../shared/autoopen';

// The entry point: what you see when you click the Lucid icon. One question,
// two choices (Reader View or the original page with Lucid's tools), and a
// button that does it. It starts on what's on now, else the choice you made
// last, so switching is one click away. Kept deliberately minimal.

type Choice = 'reader' | 'original';
const CHOICE_KEY = 'entryChoice';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cards = { reader: $<HTMLButtonElement>('card-reader'), original: $<HTMLButtonElement>('card-original') };
const always = $<HTMLInputElement>('always');
const go = $<HTMLButtonElement>('go');
const statusEl = $<HTMLDivElement>('status');
const inTest = new URLSearchParams(location.search).has('tab');

let settings: Settings;
let tabId: number | undefined;
let page: Extract<LucidResponse, { ok: true }> | null = null;
let host = '';
let choice: Choice = 'reader';
let canRun = true;

const hasArticle = () => !!page?.article || !!page?.open;

async function init(): Promise<void> {
  settings = await loadSettings();
  const saved = (await chrome.storage.local.get(CHOICE_KEY))[CHOICE_KEY] as Choice | undefined;
  // ?tab=<id> lets tests point the popup at a tab.
  const forced = Number(new URLSearchParams(location.search).get('tab'));
  tabId = forced || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (tabId !== undefined) {
    const res = await sendToTab(tabId, { type: 'lucid:status' });
    if (res.ok) { page = res; host = res.host ?? ''; }
    else { canRun = false; statusEl.textContent = res.error; }
  } else canRun = false;
  // Start on what's on now, else what you chose last, else Reader View.
  choice = page?.open ? 'reader' : page?.dock ? 'original' : saved ?? 'reader';
  if (choice === 'reader' && !hasArticle()) choice = 'original';
  always.checked = !!settings.siteRules[host]?.autoOpen;
  render();
  go.focus({ focusVisible: false } as FocusOptions); // Enter continues, without a ring until you use the keyboard
}

function render(): void {
  const readerOk = canRun && hasArticle();
  cards.reader.setAttribute('aria-disabled', String(!readerOk));
  cards.original.setAttribute('aria-disabled', String(!canRun));
  $('reader-desc').textContent = readerOk || !canRun ? 'A focused, clutter-free reading space.'
    : "Not available here: Lucid didn't find an article on this page.";
  for (const c of ['reader', 'original'] as Choice[]) cards[c].setAttribute('aria-checked', String(choice === c));

  const alwaysOk = readerOk && choice === 'reader' && !!host;
  always.disabled = !alwaysOk;
  $('always-row').classList.toggle('off', !alwaysOk);

  const label = choice === 'reader'
    ? (page?.open ? 'Keep Reader View' : 'Continue with Reader View')
    : (page?.open ? 'Back to Original Webpage' : 'Continue with Original Webpage');
  $('go-label').textContent = label;
  go.setAttribute('aria-disabled', String(!canRun));
}

function pick(c: Choice): void {
  if (cards[c].getAttribute('aria-disabled') === 'true') return;
  choice = c;
  render();
}

for (const c of ['reader', 'original'] as Choice[]) {
  cards[c].addEventListener('click', () => pick(c));
  // Arrow keys move between the two choices, like radio buttons.
  cards[c].addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const other: Choice = c === 'reader' ? 'original' : 'reader';
    pick(other);
    cards[choice].focus();
  });
}

async function send(req: Parameters<typeof sendToTab>[1]): Promise<boolean> {
  if (tabId === undefined) return false;
  const res = await sendToTab(tabId, req);
  if (!res.ok) { statusEl.textContent = res.error; return false; }
  page = { ...res, article: res.article ?? page?.article ?? null };
  return true;
}

// "Always use Reader View on this website": needs permission to run there by itself.
async function saveAlways(): Promise<boolean> {
  const want = always.checked && !always.disabled;
  const had = !!settings.siteRules[host]?.autoOpen;
  if (want === had || !host) return true;
  if (want && !(await chrome.permissions.request({ origins: [originPattern(host)] }))) {
    always.checked = false;
    statusEl.textContent = 'Chrome permission was declined, so Lucid will ask again next time.';
    return false;
  }
  settings = await updateSettings((s) => {
    const rule = (s.siteRules[host] ??= {});
    if (want) rule.autoOpen = true; else delete rule.autoOpen;
    if (!rule.presetId && !rule.autoOpen) delete s.siteRules[host];
  });
  // (The background re-registers the auto-open script when settings change.)
  return true;
}

go.addEventListener('click', async () => {
  if (go.getAttribute('aria-disabled') === 'true') return;
  statusEl.textContent = '';
  if (choice === 'reader' && !(await saveAlways())) return;
  if (choice === 'original' && always.checked && settings.siteRules[host]?.autoOpen) { always.checked = false; always.disabled = false; await saveAlways(); }
  await chrome.storage.local.set({ [CHOICE_KEY]: choice });
  let ok: boolean;
  if (choice === 'reader') ok = page?.open ? true : await send({ type: 'lucid:open' });
  else {
    ok = page?.open ? await send({ type: 'lucid:close' }) : true;
    if (ok) ok = await send({ type: 'lucid:dock', on: true });
  }
  render();
  if (ok && !inTest) window.close();
});

$('info-btn').addEventListener('click', () => {
  const info = $('info');
  info.hidden = !info.hidden;
  $('info-btn').setAttribute('aria-expanded', String(!info.hidden));
});

$('options').addEventListener('click', () => { chrome.runtime.openOptionsPage(); if (!inTest) window.close(); });

void init();
