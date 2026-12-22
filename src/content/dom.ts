// Tiny element helper so the UI code stays readable without a framework.
type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs: Attrs = {}, ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = String(v);
    else if (k in el && typeof v !== 'string') (el as any)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c != null) el.append(c);
  return el;
}

// An inline SVG icon (from ICONS / Phosphor) as a node, for h() children.
export function iconNode(svg: string): Element {
  const t = document.createElement('template');
  t.innerHTML = svg.trim();
  return t.content.firstElementChild as Element;
}

// A heading's words for the outline, without a wiki's "[edit]" link.
export function headingText(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('.mw-editsection').forEach((x) => x.remove());
  return (copy.textContent ?? '').replace(/\s+/g, ' ').replace(/\s*\[\s*edit\s*\]\s*$/i, '').trim();
}

// Text the reader has typed into a popup and not yet saved or sent ([data-keep] fields).
// A click outside doesn't close a popup that holds some; its × and Esc still do.
export function hasTypedText(root: ParentNode | null | undefined): boolean {
  if (!root) return false;
  return [...root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-keep]')]
    .some((el) => el.value.trim() !== '' && el.value !== (el.dataset.initial ?? ''));
}
