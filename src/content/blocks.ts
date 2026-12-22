// Content that isn't plain prose, made ready to read on the clone before Readability runs
// (user, 2026-12-22: centered code, content behind tabs). Page CSS doesn't come along to
// Reader View, so anything that only that CSS made readable is written into the markup:
// - code: line breaks that came from block-level lines, code blocks that aren't a <pre>,
//   line numbers and Copy buttons left out;
// - line breaks kept by white-space (poems, addresses);
// - the alignment of table cells;
// - tabs: every panel in the page is shown, one after another, under its tab's name.
// Images are never removed here: prepareImages pairs page and clone images by position.

const GUTTER = /gutter|line-?num|lineno|\bln\b|ln-num|blob-num|linenos/i;
const LINE = '.line, .token-line, .code-line, .view-line, [data-line]';
const HAS_MEDIA = 'img, picture, video, canvas, iframe, math';
const MONO = /mono|courier|consolas|menlo/i;
const OUTSIDE = 'nav, header, footer, aside, [role="navigation"], [role="complementary"], [role="dialog"]';

export const TAB_ATTR = 'data-lucid-tab';
export const TAB_NOTE_ATTR = 'data-lucid-tab-note';
export const ALIGN_ATTR = 'data-lucid-align';

export function prepareBlocks(live: Document, clone: Document): void {
  if (!live.defaultView) return; // not a rendered page: nothing to read styles from
  // Pair everything up first, while the two documents still match.
  const a = live.querySelectorAll('*'), b = clone.querySelectorAll('*');
  if (a.length !== b.length) return;
  const twin = new Map<Element, Element>();
  a.forEach((el, i) => twin.set(el, b[i]));

  cellAlignment(live, twin);
  code(live, clone, twin);
  lineBreaks(live, clone, twin);
  tabs(live, clone, twin);
}

const style = (el: Element) => getComputedStyle(el);
const keepsBreaks = (el: Element) => /^(pre|break-spaces)/.test(style(el).whiteSpace);
const flat = (s: string | null | undefined) => (s ?? '').replace(/[\s\u200b\ufeff]+/g, ' ').trim();

// ---------- code ----------

function code(live: Document, clone: Document, twin: Map<Element, Element>): void {
  const done: Element[] = [];
  const inDone = (el: Element) => done.some((d) => d.contains(el));
  const swap = (el: Element, text: string) => {
    const pre = clone.createElement('pre');
    pre.append(Object.assign(clone.createElement('code'), { textContent: text }));
    if (el.id) pre.id = el.id;
    twin.get(el)!.replaceWith(pre);
    twin.set(el, pre);
    done.push(el);
  };

  // A table with line numbers in one column and code in the other.
  for (const table of live.querySelectorAll('table')) {
    if (inDone(table) || table.closest('pre') || table.querySelector(HAS_MEDIA)) continue;
    const text = codeTable(table);
    if (text !== null) swap(table, text);
  }

  for (const pre of live.querySelectorAll('pre')) {
    if (inDone(pre) || pre.querySelector(HAS_MEDIA)) continue;
    if (onlyLineNumbers(pre)) { twin.get(pre)!.remove(); done.push(pre); continue; }
    const text = codeText(pre);
    // Untouched when it already reads right, so links inside code stay.
    if (text !== tidy(pre.textContent ?? '') || pre.querySelector('div, p, table')) swap(pre, text);
  }

  // Code blocks made from other elements: monospace, with white space kept by CSS.
  for (const el of live.querySelectorAll('div, code, p')) {
    if (el.closest('pre') || inDone(el) || !(el.textContent ?? '').trim()) continue;
    if (!keepsBreaks(el) || !MONO.test(style(el).fontFamily)) continue;
    if (el.querySelector(`p, h1, h2, h3, h4, h5, h6, ul, ol, pre, table, ${HAS_MEDIA}`)) continue;
    const text = codeText(el);
    if (text.includes('\n')) swap(el, text);
  }
}

const tidy = (s: string) => s.replace(/[\u200b\ufeff]/g, '').replace(/\u00a0/g, ' ').replace(/^(?:[ \t]*\n)+|\s+$/g, '');

// The code as the page shows it: a new line for every block-level line, no line numbers or buttons.
function codeText(root: Element): string {
  const unbroken = !(root.textContent ?? '').trim().includes('\n');
  let out = '';
  let pending = false; // a line has ended, and the next one hasn't started
  const flush = () => { if (pending) out += '\n'; pending = false; };
  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = (node.nodeValue ?? '').replace(/\r\n?/g, '\n');
      if (!t) return;
      if (pending && t.startsWith('\n')) pending = false; // the break is in the text already
      flush();
      out += t;
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.tagName === 'BR') { flush(); out += '\n'; return; }
    if (node.matches('button, [role="button"], clipboard-copy, svg, style, script, textarea') || isGutter(node)) return;
    const display = style(node).display;
    if (display === 'none') return;
    const block = /^(block|flex|grid|table|table-row|list-item|flow-root)$/.test(display) || (unbroken && node.matches(LINE));
    if (block) {
      flush();
      if (out && !out.endsWith('\n')) out += '\n';
    }
    const from = out.length;
    node.childNodes.forEach(walk);
    if (block && (out.length === from || !out.endsWith('\n'))) pending = true;
  };
  root.childNodes.forEach(walk);
  return tidy(out);
}

function isGutter(el: Element): boolean {
  if (!/^[\s\d]*$/.test(el.textContent ?? '')) return false;
  if (el.hasAttribute('data-line-number') || GUTTER.test(el.getAttribute('class') ?? '')) return true;
  return /\d/.test(el.textContent ?? '') && style(el).userSelect === 'none';
}

// A block of nothing but 1, 2, 3, ... beside the real code.
function onlyLineNumbers(pre: Element): boolean {
  const nums = flat(codeNumbers(pre)).split(' ').map(Number);
  if (nums.length < 2 || nums.some((n, i) => !Number.isInteger(n) || (i > 0 && n !== nums[i - 1] + 1))) return false;
  return [pre, pre.parentElement].some((el) => el && GUTTER.test(el.getAttribute('class') ?? ''));
}
// Numbers may each sit in their own element with no space between them.
const codeNumbers = (pre: Element) => (pre.children.length > 1 ? [...pre.children].map((c) => c.textContent).join(' ') : pre.textContent ?? '');

function codeTable(table: HTMLTableElement): string | null {
  let gutters = 0;
  const lines: string[] = [];
  for (const row of table.rows) {
    for (const cell of row.cells) {
      const inner = cell.querySelector('pre');
      if (isGutter(cell) || (inner && onlyLineNumbers(inner))) { gutters++; continue; }
      const isCode = inner || keepsBreaks(cell) || /\bcode\b|blob-code/.test(cell.className);
      if (!isCode) return null;
      lines.push(codeText(inner ?? cell));
    }
  }
  return gutters && lines.length ? lines.join('\n') : null;
}

// ---------- line breaks and tables ----------

function lineBreaks(live: Document, clone: Document, twin: Map<Element, Element>): void {
  for (const el of live.querySelectorAll('p, div, li, blockquote, dd')) {
    if (el.closest('pre, table, button')) continue;
    const texts = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && /\S/.test(n.nodeValue ?? ''));
    if (!texts.some((n) => /\S[^\S\n]*\n\s*\S/.test(n.nodeValue ?? '')) || !keepsBreaks(el)) continue;
    const copy = twin.get(el)!;
    if (!copy.isConnected) continue; // already turned into a code block
    for (const n of [...copy.childNodes]) {
      if (n.nodeType !== Node.TEXT_NODE) continue;
      const parts = (n.nodeValue ?? '').split('\n');
      if (parts.length < 2 || !/\S/.test(n.nodeValue ?? '')) continue;
      n.replaceWith(...parts.flatMap((p, i) => (i ? [clone.createElement('br'), p] : [p])));
    }
  }
}

function cellAlignment(live: Document, twin: Map<Element, Element>): void {
  for (const cell of live.querySelectorAll('td, th')) {
    const align = style(cell).textAlign.replace('-webkit-', '');
    if (align === 'right' || align === 'end') twin.get(cell)!.setAttribute(ALIGN_ATTR, 'end');
    // Browsers center header cells by themselves, so that one says nothing about the page.
    else if (align === 'center' && cell.tagName === 'TD') twin.get(cell)!.setAttribute(ALIGN_ATTR, 'center');
  }
}

// ---------- tabs ----------

interface Tab { name: string; panel: Element | null }

function tabs(live: Document, clone: Document, twin: Map<Element, Element>): void {
  const used = new Set<Element>();
  for (const list of live.querySelectorAll('[role="tablist"]')) {
    if (list.closest(OUTSIDE)) continue;
    const els = [...list.querySelectorAll('[role="tab"]')].filter((t) => t.closest('[role="tablist"]') === list);
    if (els.length < 2 || els.some(leavesPage)) continue;
    show(list, ariaTabs(live, list, els), clone, twin, used);
  }
  // Tabs built from radio buttons (Material for MkDocs, Sphinx Design).
  for (const set of live.querySelectorAll('.tabbed-set, .sd-tab-set')) {
    const own = (sel: string) => [...set.querySelectorAll(sel)].filter((el) => el.closest('.tabbed-set, .sd-tab-set') === set);
    const labels = own('.tabbed-labels > label, :scope > label');
    const panels = own('.tabbed-block, :scope > .sd-tab-content, :scope > .tabbed-content:not(:has(> .tabbed-block))');
    if (labels.length < 2 || labels.length !== panels.length) continue;
    show(own('.tabbed-labels')[0] ?? null, labels.map((l, i) => ({ name: flat(l.textContent), panel: panels[i] })), clone, twin, used);
    labels.forEach((l) => twin.get(l)!.setAttribute('hidden', ''));
  }
}

function leavesPage(tab: Element): boolean {
  const href = (tab.matches('a') ? tab : tab.querySelector('a'))?.getAttribute('href');
  return !!href && !/^(#|javascript:)/i.test(href);
}

function ariaTabs(live: Document, list: Element, els: Element[]): Tab[] {
  const name = (t: Element) => flat(t.textContent) || flat(t.getAttribute('aria-label'));
  const selected = els.find((t) => t.getAttribute('aria-selected') === 'true' || t.getAttribute('data-state') === 'active');
  let panels: (Element | null)[] = els.map((t) => {
    const id = t.getAttribute('aria-controls');
    return (id && live.getElementById(id)) || (t.id && live.querySelector(`[role="tabpanel"][aria-labelledby~="${CSS.escape(t.id)}"]`)) || null;
  });
  if (panels.every((p) => !p)) {
    // Not linked: the panels around this list, in the same order as the tabs.
    let near: Element[] = [];
    for (let el = list.parentElement, d = 0; el && d < 4 && !near.length; el = el.parentElement, d++) {
      const all = [...el.querySelectorAll('[role="tabpanel"]')];
      near = all.filter((p) => !all.some((q) => q !== p && q.contains(p)));
    }
    if (near.length === els.length) panels = near;
    else if (near.length === 1) panels = els.map((t) => (t === selected ? near[0] : null));
  }
  // One panel shared by every tab: it holds the open tab's content.
  if (new Set(panels.filter(Boolean)).size === 1) panels = els.map((t, i) => (t === selected ? panels.find(Boolean)! : selected ? null : panels[i]));
  return els.map((t, i) => ({ name: name(t), panel: panels[i] }));
}

function show(list: Element | null, all: Tab[], clone: Document, twin: Map<Element, Element>, used: Set<Element>): void {
  const filled = (p: Element) => !!flat(p.textContent) || !!p.querySelector(`${HAS_MEDIA}, svg`);
  const here = all.filter((t): t is { name: string; panel: Element } => !!t.panel && !used.has(t.panel) && filled(t.panel) && !t.panel.querySelector('h1'));
  if (!here.length) return;
  const line = (attr: string, text: string) => {
    const p = clone.createElement('p');
    p.setAttribute(attr, '');
    p.textContent = text;
    return p;
  };
  for (const { name, panel } of here) {
    used.add(panel);
    const copy = twin.get(panel)! as HTMLElement;
    for (const a of ['hidden', 'aria-hidden', 'role', 'inert']) copy.removeAttribute(a);
    if (copy.style) { copy.style.removeProperty('display'); copy.style.removeProperty('visibility'); }
    if (name) copy.before(line(TAB_ATTR, name));
  }
  const missing = all.filter((t) => t.name && !here.some((x) => x.name === t.name)).map((t) => t.name);
  if (missing.length) {
    twin.get(here[here.length - 1].panel)!.after(line(TAB_NOTE_ATTR,
      `Not shown here: ${missing.join(', ')}. Open ${missing.length > 1 ? 'those tabs' : 'that tab'} on the original page to read ${missing.length > 1 ? 'them' : 'it'}.`));
  }
  // Hidden, not removed: a tab can hold an image, and images are paired by position.
  if (list) twin.get(list)!.setAttribute('hidden', '');
}
