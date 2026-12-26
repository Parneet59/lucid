import { h, iconNode } from './dom';
import type { HighlightStore } from './highlights';
import { tintRgb } from '../shared/settings';
import { ICONS } from './icons';
import { removeHighlight } from './undo';
import { articleKey } from './nav';
import { downloadMarkdown, highlightsMarkdown, markdownFileName } from './exportmd';
import { EASE, glideHeight, reducedMotion } from './motion';

// The highlights list in "Outline & notes": each quote jumps to its place,
// with its note, and buttons to add or edit the note, or remove it.
// (Color is changed from the selection toolbar.) Export as Markdown stays in view under them.
export function highlightList(store: HighlightStore, jump: (id: string) => void, emptyText: string, title: () => string): HTMLElement {
  const list = store.all();
  if (!list.length) return h('p', { class: 'lucid-note lucid-hl-empty' }, emptyText);
  const ol = h('ol', { class: 'lucid-hl-list' });
  for (const item of list) {
    const quote = item.quote.replace(/\s+/g, ' ').trim();
    const li = h('li', { 'data-hl-item': item.id });
    li.style.setProperty('--hl', tintRgb(item.color));
    li.dataset.color = item.color ?? 'yellow'; // the theme's tuned color, same as in the article
    // The page changed and the words aren't there any more: kept, with its note, and said so.
    const lost = 'rangeOf' in store && typeof store.rangeOf === 'function' && (store as { rangeOf(id: string): Range | null }).rangeOf(item.id) === null;
    const body = h('button', { type: 'button', class: 'lucid-hl-jump', 'data-hl-jump': item.id, title: lost ? "Couldn't find this on the page" : 'Go to this highlight', ...(lost ? { 'aria-disabled': 'true' } : {}), onclick: () => { if (!lost) jump(item.id); } },
      h('span', { class: 'lucid-hl-quote' }, quote.length > 160 ? quote.slice(0, 160) + '…' : quote),
      item.note ? h('span', { class: 'lucid-hl-note-text' }, item.note) : null,
      lost ? h('span', { class: 'lucid-hl-lost' }, "Couldn't find this on the page") : null,
    );
    const iconBtn = (act: string, label: string, svg: string, fn: (e: Event) => void) => {
      const b = h('button', { type: 'button', class: 'lucid-hl-act lucid-hl-icon', 'data-act': act, 'aria-label': label, title: label, onclick: fn });
      b.innerHTML = svg;
      return b;
    };
    // In words, not only a pencil: once there's a note, how to change it is plain to see (user, 2026-12-23).
    const noteBtn = h('button', { type: 'button', class: 'lucid-hl-act lucid-hl-word', 'data-act': 'note', onclick: () => editNote() }, iconNode(ICONS.notePencil), item.note ? 'Edit note' : 'Add note');
    const actions = h('div', { class: 'lucid-hl-actions' },
      noteBtn,
      iconBtn('remove', 'Delete highlight', ICONS.trash, (e) => {
        const root = ol.getRootNode() as ShadowRoot;
        void removeHighlight(store, item.id, {
          focus: (e.currentTarget as Element).matches(':focus-visible'),
          undone: () => root.querySelector<HTMLElement>(`[data-hl-item="${CSS.escape(item.id)}"] [data-act="remove"]`)?.focus({ preventScroll: true }),
        });
      }),
    );
    // Opening and closing the editor: the space it needs grows and shrinks, and the rows below follow.
    const swap = (top: HTMLElement, under: HTMLElement) => {
      glideHeight(li, () => li.replaceChildren(top, under));
      under.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reducedMotion() ? 150 : 240, easing: EASE });
    };
    const editNote = () => {
      const area = h('textarea', { class: 'lucid-note-input', rows: 3, placeholder: 'Add a note…', 'aria-label': 'Note' }) as HTMLTextAreaElement;
      area.value = store.noteFor(item.id);
      // The list is drawn again with the new note: the keyboard goes back to this highlight's button.
      const save = async () => {
        const root = ol.getRootNode() as ShadowRoot;
        await store.setNote(item.id, area.value);
        root.querySelector<HTMLElement>(`[data-hl-item="${CSS.escape(item.id)}"] [data-act="note"]`)?.focus({ preventScroll: true });
      };
      const back = () => { swap(body, actions); noteBtn.focus({ preventScroll: true }); };
      area.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); back(); }
      });
      swap(body, h('div', { class: 'lucid-hl-edit' }, area, h('div', { class: 'lucid-hl-actions' },
        h('button', { type: 'button', class: 'lucid-hl-act primary', 'data-act': 'save-note', onclick: () => void save() }, 'Save note'),
        h('button', { type: 'button', class: 'lucid-hl-act', onclick: back }, 'Cancel'),
      )));
      area.focus({ preventScroll: true });
      area.setSelectionRange(area.value.length, area.value.length);
      li.scrollIntoView({ block: 'nearest' });
    };
    li.append(body, actions);
    ol.append(li);
  }
  return h('div', { class: 'lucid-hl-pane' }, ol, h('div', { class: 'lucid-hl-foot' }, exportButton(store, title)));
}

function exportButton(store: HighlightStore, title: () => string): HTMLElement {
  const label = h('span', { role: 'status' }, 'Export as Markdown');
  const icon = h('span', { class: 'lucid-hl-export-icon', 'aria-hidden': 'true' }, iconNode(ICONS.download));
  let timer = 0;
  const say = (text: string, svg: string) => { label.textContent = text; icon.replaceChildren(iconNode(svg)); };
  return h('button', { type: 'button', class: 'lucid-hl-export', 'data-act': 'export', title: 'Download these highlights and notes as a .md file', onclick: () => {
    const name = title();
    downloadMarkdown(markdownFileName(name), highlightsMarkdown(name, articleKey(), store.all()));
    say('Exported', ICONS.check);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => say('Export as Markdown', ICONS.download), 2000);
  } }, icon, label);
}

// Styles shared by the reading view and the page panel (both use these classes).
export const HL_LIST_CSS = `
.lucid-hl-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.lucid-hl-list > li { position: relative; display: block;
  padding: 0 0 0 14px; border: 0; border-radius: 0;
  /* The marker is the article's own highlight: the same tint at the same strength over the page color,
     so on every theme it looks exactly like the marked text. */
  background: linear-gradient(to right, var(--hl-c, rgba(var(--hl), var(--hl-a, .55))) 0 4px, transparent 4px) no-repeat,
    linear-gradient(to right, var(--hl-bg, var(--bg, #fff)) 0 4px, transparent 4px) no-repeat; }
.lucid-hl-list > li + li { margin-top: 12px; }
.lucid-hl-jump { all: unset; box-sizing: border-box; display: block; min-width: 0; padding: 2px 0; cursor: pointer; line-height: 1.5; font-size: 13.5px; color: var(--ui-fg); }
.lucid-hl-jump:hover .lucid-hl-quote { text-decoration: underline; text-decoration-color: var(--ui-outline, var(--ui-border)); text-underline-offset: 3px; }
.lucid-hl-jump:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.lucid-hl-quote { display: block; }
.lucid-hl-note-text { display: block; margin-top: 6px; color: var(--ui-muted); font-size: 12.5px; line-height: 1.45; }
.lucid-hl-lost { display: block; margin-top: 4px; color: var(--ui-muted); font-size: 12px; font-style: italic; }
.lucid-hl-jump[aria-disabled=true] { cursor: default; }
.lucid-hl-actions { display: flex; align-items: center; gap: 2px; margin: 4px 0 0 -6px; }
.lucid-hl-act { all: unset; cursor: pointer; padding: 4px 8px; border-radius: 13px; corner-shape: squircle; font-size: 12px; font-weight: 500; color: var(--ui-muted); }
.lucid-hl-icon { width: 28px; height: 28px; padding: 0; display: grid; place-items: center; }
.lucid-hl-icon svg, .lucid-hl-word svg { width: 16px; height: 16px; flex: none; }
.lucid-hl-word { display: inline-flex; align-items: center; gap: 6px; height: 28px; box-sizing: border-box; padding: 0 8px 0 6px; }
.lucid-hl-act:hover { background: var(--ui-hover); color: var(--ui-fg); }
.lucid-hl-act[data-act="remove"]:hover { color: #dc2626; }
.lucid-hl-act.primary { background: var(--accent); color: var(--accent-fg, #fff); }
.lucid-hl-act:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.lucid-hl-list > li:has(.lucid-hl-edit) .lucid-hl-note-text { display: none; } /* it's in the box below */
.lucid-hl-edit { padding: 8px 0 0; }
.lucid-hl-edit .lucid-hl-actions { justify-content: flex-end; gap: 4px; margin: 6px 0 0; }
.lucid-hl-edit .lucid-note-input { width: 100%; box-sizing: border-box; font: 13px/1.45 var(--ui-font); padding: 8px; border-radius: 13px; corner-shape: squircle; border: 1px solid var(--ui-outline, var(--ui-border)); background: var(--ui-surface); color: var(--ui-fg); resize: vertical; }
.lucid-hl-empty { padding: 8px 0; }
/* Fills the tab, so the export button sits at the panel's bottom edge and stays there while a long list scrolls. */
.lucid-hl-pane { display: flex; flex-direction: column; min-height: 100%; }
.lucid-hl-foot { position: sticky; bottom: -20px; z-index: 1; margin: auto -16px -20px; padding: 12px 16px; background: var(--ui-surface); border-top: 1px solid var(--ui-border); }
.lucid-hl-pane > .lucid-hl-list { padding-bottom: 20px; }
.lucid-hl-list :is(button, textarea), .lucid-hl-list > li { scroll-margin-bottom: 72px; } /* clear of the export button */
.lucid-hl-export { all: unset; box-sizing: border-box; display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 36px; cursor: pointer;
  border: 1px solid var(--ui-outline, var(--ui-border)); border-radius: 13px; corner-shape: squircle; font: 500 13px/1.3 var(--ui-font); color: var(--ui-fg); transition: background-color .18s cubic-bezier(.22,.61,.36,1); }
.lucid-hl-export:hover { background: var(--ui-hover); }
.lucid-hl-export:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.lucid-hl-export-icon { display: grid; }
.lucid-hl-export-icon svg { width: 16px; height: 16px; }
`;
