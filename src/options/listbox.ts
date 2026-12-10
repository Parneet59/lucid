// A dropdown that can show a small tag (e.g. "Free") at the right end of an option, which a
// native <select> can't. The <select> stays in the page as the source of truth: its value,
// options and 'change' events are what the rest of Settings uses. This only draws over it.
// Keyboard: Enter, Space or Arrow keys open; arrows, Home and End move; Enter or Space picks;
// typing a letter jumps; Esc or Tab closes. A click outside closes too.

const CARET = '<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M213.66,101.66l-80,80a8,8,0,0,1-11.32,0l-80-80A8,8,0,0,1,53.66,90.34L128,164.69l74.34-74.35a8,8,0,0,1,11.32,11.32Z"/></svg>';
let uid = 0;

function optionBody(o: HTMLOptionElement): HTMLElement[] {
  const label = Object.assign(document.createElement('span'), { className: 'lb-label', textContent: o.text });
  const out: HTMLElement[] = [label];
  if (o.dataset.tag) out.push(Object.assign(document.createElement('span'), { className: `lb-tag${o.dataset.tone ? ` ${o.dataset.tone}` : ''}`, textContent: o.dataset.tag }));
  return out;
}

export function enhanceSelect(sel: HTMLSelectElement): void {
  const id = `lb-${++uid}`;
  const wrap = document.createElement('div');
  wrap.className = 'lb';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'lb-button';
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', id);
  const value = document.createElement('span');
  value.className = 'lb-value';
  const caret = document.createElement('span');
  caret.className = 'lb-caret';
  caret.innerHTML = CARET;
  btn.append(value, caret);
  const list = document.createElement('ul');
  list.className = 'lb-list';
  list.id = id;
  list.setAttribute('role', 'listbox');
  list.tabIndex = -1;
  list.hidden = true;
  // The select's <label for> now names the button.
  const label = sel.id ? document.querySelector<HTMLLabelElement>(`label[for="${sel.id}"]`) : null;
  if (label) {
    label.id ||= `${sel.id}-label`;
    btn.setAttribute('aria-labelledby', `${label.id} ${id}-value`);
    list.setAttribute('aria-labelledby', label.id);
    label.addEventListener('click', (e) => { e.preventDefault(); btn.focus(); });
  }
  value.id = `${id}-value`;
  if (sel.getAttribute('aria-describedby')) btn.setAttribute('aria-describedby', sel.getAttribute('aria-describedby')!);
  sel.before(wrap);
  wrap.append(btn, list, sel);
  sel.classList.add('lb-native'); // kept (visually hidden) as the source of truth
  sel.tabIndex = -1;
  sel.setAttribute('aria-hidden', 'true');

  let active = -1;
  const opts = () => [...sel.options];
  const items = () => [...list.children] as HTMLElement[];

  function sync(): void {
    const o = sel.selectedOptions[0];
    value.replaceChildren(...(o ? optionBody(o) : []));
    btn.disabled = sel.disabled;
  }
  function render(): void {
    list.replaceChildren(...opts().map((o, i) => {
      const li = document.createElement('li');
      li.id = `${id}-o${i}`;
      li.setAttribute('role', 'option');
      li.className = 'lb-option';
      li.setAttribute('aria-selected', String(o.selected));
      if (o.disabled) li.setAttribute('aria-disabled', 'true');
      li.append(...optionBody(o));
      li.addEventListener('pointerdown', (e) => e.preventDefault()); // keep focus on the list
      li.addEventListener('click', () => { if (!o.disabled) pick(i); });
      li.addEventListener('pointermove', () => move(i, false));
      return li;
    }));
  }
  function move(i: number, scroll = true): void {
    const all = items();
    if (!all.length) return;
    active = Math.max(0, Math.min(all.length - 1, i));
    all.forEach((li, k) => li.classList.toggle('active', k === active));
    list.setAttribute('aria-activedescendant', all[active].id);
    if (scroll) all[active].scrollIntoView({ block: 'nearest' });
  }
  function step(from: number, dir: 1 | -1): number {
    const o = opts();
    for (let i = from + dir; i >= 0 && i < o.length; i += dir) if (!o[i].disabled) return i;
    return from;
  }
  function open(): void {
    if (!list.hidden || sel.disabled) return;
    render();
    list.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    wrap.classList.add('open');
    move(Math.max(0, sel.selectedIndex));
    list.focus({ preventScroll: true });
    document.addEventListener('pointerdown', onOutside, true);
  }
  function close(focus = true): void {
    if (list.hidden) return;
    list.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    wrap.classList.remove('open');
    document.removeEventListener('pointerdown', onOutside, true);
    if (focus) btn.focus({ preventScroll: true });
  }
  function pick(i: number): void {
    const changed = sel.selectedIndex !== i;
    sel.selectedIndex = i;
    close();
    if (changed) sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function onOutside(e: Event): void {
    if (!e.composedPath().includes(wrap)) close(false);
  }

  btn.addEventListener('click', () => (list.hidden ? open() : close()));
  btn.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); open(); }
  });
  list.addEventListener('keydown', (e) => {
    const k = e.key;
    if (k === 'ArrowDown') move(step(active, 1));
    else if (k === 'ArrowUp') move(step(active, -1));
    else if (k === 'Home') move(step(-1, 1));
    else if (k === 'End') move(step(opts().length, -1));
    else if (k === 'Enter' || k === ' ') { if (!opts()[active]?.disabled) pick(active); }
    else if (k === 'Escape') close(); // handled here, so Settings' own Esc doesn't also close the window
    else if (k === 'Tab') { close(false); return; }
    else if (k.length === 1) {
      const o = opts();
      const n = o.findIndex((x, i) => i > active && !x.disabled && x.text.toLowerCase().startsWith(k.toLowerCase()));
      const m = n >= 0 ? n : o.findIndex((x) => !x.disabled && x.text.toLowerCase().startsWith(k.toLowerCase()));
      if (m >= 0) move(m);
    } else return;
    e.preventDefault();
  });
  list.addEventListener('blur', () => window.setTimeout(() => { if (!wrap.contains(document.activeElement)) close(false); }, 0));

  // Follow the select when code changes its options or value.
  new MutationObserver(() => { sync(); if (!list.hidden) render(); }).observe(sel, { childList: true, subtree: true, attributes: true, characterData: true });
  sel.addEventListener('change', sync);
  for (const prop of ['value', 'selectedIndex'] as const) {
    const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop)!;
    Object.defineProperty(sel, prop, { configurable: true, get() { return d.get!.call(this); }, set(v) { d.set!.call(this, v); sync(); } });
  }
  sync();
}
