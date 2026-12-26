import type { SavedHighlight } from './highlights';

// This article's highlights and notes as a Markdown file: its title, link and today's date,
// then each highlight as a quote with its note under it.

// Page text stays page text: characters that Markdown would read as formatting are escaped.
function plain(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
    .replace(/[\\`*[\]<~]/g, '\\$&')
    .replace(/(^|[^\p{L}\p{N}])_|_(?=$|[^\p{L}\p{N}])/gu, (m) => m.replace('_', '\\_')) // snake_case is fine as it is
    .replace(/&(?=#?\w+;)/g, '\\&')
    .replace(/^(?:[>#|]|[-+](?= |$)|[-=]{3,})/, '\\$&')
    .replace(/^(\d+)([.)])(?= |$)/, '$1\\$2');
}

export function highlightsMarkdown(title: string, url: string, list: SavedHighlight[], date = new Date()): string {
  const day = date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const link = url.replace(/[<>\s]/g, encodeURIComponent);
  const items = list.map((x) => {
    // Notes are the reader's own words, so any Markdown in them is kept, and so are their line breaks.
    const note = x.note?.trim().replace(/\r?\n/g, '  \n');
    return `> ${plain(x.quote)}${note ? `\n\n**Note:** ${note}` : ''}`;
  });
  return `# ${plain(title) || 'Highlights'}\n\nLink: <${link}>  \nExported: ${day}\n\n## Highlights\n\n${items.join('\n\n---\n\n')}\n`;
}

// "Article title - highlights.md", without the characters Windows, macOS or Linux refuse in a file name.
export function markdownFileName(title: string): string {
  const safe = [...title.replace(/[\\/:*?"<>|\p{C}]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, 80).join('').replace(/^[. ]+|[. ]+$/g, '');
  return safe ? `${safe} - highlights.md` : 'highlights.md';
}

export function downloadMarkdown(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  // Never added to the page, so the page's own click handlers don't see it.
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
