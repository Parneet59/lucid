import { h } from './dom';
import type { HighlightStore } from './highlights';
import { TINTS, tintRgb } from '../shared/settings';

// The highlights list in "Outline & notes": each quote jumps to its place,
// with its note, and buttons to change colour, add or edit the note, or remove it.
export function highlightList(store: HighlightStore, jump: (id: string) => void, emptyText: string): HTMLElement {
  const list = store.all();
  if (!list.length) return h('p', { class: 'lucid-note lucid-hl-empty' }, emptyText);
  const ol = h('ol', { class: 'lucid-hl-list' });
  for (const item of list) {
    const quote = item.quote.replace(/\s+/g, ' ').trim();
    const li = h('li', { 'data-hl-item': item.id });
    li.style.setProperty('--hl', tintRgb(item.color));
    const body = h('button', { type: 'button', class: 'lucid-hl-jump', 'data-hl-jump': item.id, title: 'Go to this highlight', onclick: () => jump(item.id) },
      h('span', { class: 'lucid-hl-quote' }, quote.length > 160 ? quote.slice(0, 160) + '…' : quote),
      item.note ? h('span', { class: 'lucid-hl-note-text' }, item.note) : null,
    );
    const actions = h('div', { class: 'lucid-hl-actions' },
      h('span', { class: 'lucid-hl-colors', role: 'radiogroup', 'aria-label': 'Color' }, ...TINTS.map((t) => {
        const b = h('button', {
          type: 'button', role: 'radio', class: `lucid-hl-sw${t.id === (item.color ?? 'yellow') ? ' on' : ''}`, 'data-color': t.id,
          'aria-label': t.name, title: t.name, 'aria-checked': String(t.id === (item.color ?? 'yellow')),
          onclick: () => void store.setColor(item.id, t.id),
        });
        b.style.setProperty('--c', t.rgb);
        return b;
      })),
      h('button', { type: 'button', class: 'lucid-hl-act', 'data-act': 'note', onclick: () => editNote() }, item.note ? 'Edit note' : 'Add note'),
      h('button', { type: 'button', class: 'lucid-hl-act', 'data-act': 'remove', onclick: () => void store.remove(item.id) }, 'Remove'),
    );
    const editNote = () => {
      const area = h('textarea', { class: 'lucid-note-input', rows: 3, placeholder: 'Add a note…', 'aria-label': 'Note' }) as HTMLTextAreaElement;
      area.value = store.noteFor(item.id);
      const save = () => void store.setNote(item.id, area.value);
      area.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); li.replaceChildren(body, actions); }
      });
      li.replaceChildren(body, h('div', { class: 'lucid-hl-edit' }, area, h('div', { class: 'lucid-hl-actions' },
        h('button', { type: 'button', class: 'lucid-hl-act primary', 'data-act': 'save-note', onclick: save }, 'Save note'),
        h('button', { type: 'button', class: 'lucid-hl-act', onclick: () => li.replaceChildren(body, actions) }, 'Cancel'),
      )));
      area.focus();
    };
    li.append(body, actions);
    ol.append(li);
  }
  return ol;
}

// Styles shared by the reading view and the page panel (both use these classes).
export const HL_LIST_CSS = `
.lucid-hl-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.lucid-hl-list > li { border-radius: 10px; background: var(--ui-soft); border-left: 4px solid rgba(var(--hl), .9); overflow: hidden; }
.lucid-hl-jump { all: unset; box-sizing: border-box; display: block; width: 100%; padding: 9px 10px 6px; cursor: pointer; line-height: 1.45; }
.lucid-hl-jump:hover, .lucid-hl-jump:focus-visible { background: var(--ui-hover); }
.lucid-hl-quote { display: block; }
.lucid-hl-note-text { display: block; margin-top: 6px; color: var(--ui-muted); font-size: 12px; }
.lucid-hl-note-text::before { content: "✎ "; }
.lucid-hl-actions { display: flex; align-items: center; gap: 4px; padding: 4px 8px 8px; flex-wrap: wrap; }
.lucid-hl-colors { display: inline-flex; gap: 4px; margin-right: auto; }
.lucid-hl-sw { all: unset; width: 14px; height: 14px; border-radius: 50%; cursor: pointer; background: rgb(var(--c)); box-shadow: inset 0 0 0 1px rgba(0,0,0,.15); }
.lucid-hl-sw.on { box-shadow: 0 0 0 2px var(--ui-surface), 0 0 0 3.5px var(--accent); }
.lucid-hl-act { all: unset; cursor: pointer; padding: 3px 7px; border-radius: 6px; font-size: 12px; color: var(--ui-muted); }
.lucid-hl-act:hover { background: var(--ui-hover); color: var(--ui-fg); }
.lucid-hl-act[data-act="remove"]:hover { color: #dc2626; }
.lucid-hl-act.primary { background: var(--accent); color: #fff; }
.lucid-hl-edit { padding: 0 8px; }
.lucid-hl-edit .lucid-note-input { width: 100%; box-sizing: border-box; font: 13px/1.4 var(--ui-font); padding: 8px; border-radius: 8px; border: 1px solid var(--ui-border); background: var(--ui-surface); color: var(--ui-fg); resize: vertical; }
.lucid-hl-empty { padding: 8px 4px; }
`;
