// Reading aids that work on the rendered article: word anchors, and the article's blocks in reading order.

const SKIP = new Set(['PRE', 'CODE', 'KBD', 'SAMP', 'SCRIPT', 'STYLE', 'TEXTAREA', 'SVG', 'MATH']);
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

// Wraps the first part of every word in <b class="lucid-anchor">. Done once per
// article; turning anchors off just un-bolds them with CSS.
export function addWordAnchors(root: HTMLElement): void {
  if (root.dataset.anchored) return;
  root.dataset.anchored = '1';
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      for (let el = node.parentElement; el && el !== root; el = el.parentElement) {
        if (SKIP.has(el.tagName.toUpperCase())) return NodeFilter.FILTER_REJECT;
      }
      return /\S/.test(node.nodeValue ?? '') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);

  for (const node of nodes) {
    const text = node.nodeValue ?? '';
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const m of text.matchAll(WORD)) {
      const word = m[0];
      const start = m.index ?? 0;
      const n = anchorLength(word);
      if (start > last) frag.append(text.slice(last, start));
      const b = document.createElement('b');
      b.className = 'lucid-anchor';
      b.textContent = word.slice(0, n);
      frag.append(b, word.slice(n));
      last = start + word.length;
    }
    if (last === 0) continue;
    if (last < text.length) frag.append(text.slice(last));
    node.replaceWith(frag);
  }
}

function anchorLength(word: string): number {
  const len = [...word].length;
  if (len <= 3) return 1;
  return Math.ceil(len * 0.4);
}

// ---------- Reading blocks ----------

const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figure, table, dt, dd';

// Leaf-level blocks in reading order (a <li> holding a <p> yields the <p>).
export function readingBlocks(root: HTMLElement): HTMLElement[] {
  const ATOMIC = 'figure, pre, table';
  return [...root.querySelectorAll<HTMLElement>(BLOCKS)].filter((el) => {
    // Inside a figure/pre/table, the whole thing is one block.
    const atomic = el.parentElement?.closest(ATOMIC);
    if (atomic && root.contains(atomic)) return false;
    if (el.matches(ATOMIC)) return true;
    return !el.querySelector(BLOCKS) && (el.textContent ?? '').trim().length > 0;
  });
}
