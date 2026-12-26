// Asks before deleting something for good: a small dialog that names what goes.
// Cancel has the focus, so Enter alone never deletes.
const GUARD_MS = 500; // the second click of a double-click can't land on the delete button

export function confirmDelete(title: string, text: string, action: string): Promise<boolean> {
  return new Promise((resolve) => {
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]>, ...kids: Node[]) => {
      const e = Object.assign(document.createElement(tag), props);
      e.append(...kids);
      return e;
    };
    const cancel = el('button', { type: 'button', textContent: 'Cancel' });
    const go = el('button', { type: 'button', className: 'danger solid', textContent: action });
    const dialog = el('dialog', { className: 'confirm' },
      el('h2', { id: 'confirm-title', textContent: title }),
      el('p', { id: 'confirm-text', textContent: text }),
      el('div', { className: 'row' }, cancel, go));
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-labelledby', 'confirm-title');
    dialog.setAttribute('aria-describedby', 'confirm-text');
    const opened = performance.now();
    let yes = false;
    cancel.addEventListener('click', () => dialog.close());
    go.addEventListener('click', () => {
      if (performance.now() - opened < GUARD_MS) return;
      yes = true;
      dialog.close();
    });
    // Esc closes only this dialog, not Lucid's settings window behind it.
    dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.stopPropagation(); });
    dialog.addEventListener('close', () => { dialog.remove(); resolve(yes); });
    document.body.append(dialog);
    dialog.showModal();
    cancel.focus();
  });
}
