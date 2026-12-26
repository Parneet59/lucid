// The privacy policy as a web page, made from PRIVACY.md so the two never differ. The build puts it in dist/ (Settings →
// About links to it) and in docs/, the copy to publish. It reads headings, paragraphs, lists, bold and links.
import { readFileSync, writeFileSync } from 'node:fs';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (s) => esc(s)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/\[([^\]]+)\]\((https:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
  .replace(/&lt;([\w.+-]+@[\w.-]+)&gt;/g, '<a href="mailto:$1">$1</a>');
const idOf = (s) => s.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');

export function privacyPage(logo) {
  const blocks = readFileSync('PRIVACY.md', 'utf8').trim().split(/\n{2,}/);
  const heads = blocks.filter((b) => b.startsWith('## ')).map((b) => b.slice(3));
  const nav = `<nav aria-labelledby="toc"><p id="toc">On this page</p><ul>${heads.map((t) => `<li><a href="#${idOf(t)}">${esc(t)}</a></li>`).join('')}</ul></nav>`;
  let first = true;
  const body = blocks.map((b) => {
    if (b.startsWith('# ')) return `<h1>${inline(b.slice(2))}</h1>`;
    if (b.startsWith('## ')) { const h = `<h2 id="${idOf(b.slice(3))}">${inline(b.slice(3))}</h2>`; if (!first) return h; first = false; return `</header>\n${nav}\n<div class="policy">\n${h}`; }
    if (b.startsWith('- ')) return `<ul>\n${b.split('\n').map((l) => `  <li>${inline(l.slice(2))}</li>`).join('\n')}\n</ul>`;
    return `<p${b.startsWith('Last updated') ? ' class="date"' : ''}>${inline(b)}</p>`;
  }).join('\n');
  return `<!DOCTYPE html>
<html lang="en-US">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Lucid privacy policy</title>
<meta name="description" content="What the Lucid Chrome extension keeps on your device, what it sends and the choices you have.">
<!-- Made from PRIVACY.md by scripts/privacy.mjs: change that file, then run npm run build. -->
<style>
  @font-face { font-family: "Lucid Inter"; font-weight: 400; src: url("fonts/inter-latin-400-normal.woff2") format("woff2"); }
  @font-face { font-family: "Lucid Inter"; font-weight: 600; src: url("fonts/inter-latin-600-normal.woff2") format("woff2"); }
  :root { color-scheme: light dark; --fg: #1e293b; --muted: #5d6573; --bg: #fff; --accent: #4f46e5; --line: #e5e7eb; --soft: #f3f4f6; --accent-soft: #e0e7ff; }
  @media (prefers-color-scheme: dark) { :root { --fg: #e2e8f0; --muted: #9ca3af; --bg: #0f172a; --accent: #a5b4fc; --line: #334155; --soft: #1e293b; --accent-soft: #312e81; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.65 "Lucid Inter", Inter, ui-sans-serif, system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
  main { max-width: 43rem; margin: 0 auto; padding: 3rem 1.25rem 5rem; }
  svg { display: block; height: 28px; width: auto; margin-bottom: 1.25rem; }
  h1 { font-size: 1.875rem; line-height: 1.25; font-weight: 600; letter-spacing: -.015em; margin: 0; }
  h2 { font-size: 1.1875rem; line-height: 1.4; font-weight: 600; margin: 2.5rem 0 .5rem; scroll-margin-top: 1.5rem; }
  p { margin: .75rem 0; }
  strong { font-weight: 600; }
  ul { margin: .75rem 0; padding-left: 1.25rem; }
  li { margin: .4rem 0; }
  .date { color: var(--muted); margin: .25rem 0 1.5rem; }
  a { color: var(--accent); text-underline-offset: 3px; }
  a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 2px; }
  /* The sections: a contents list under the introduction, or a menu that stays at the side where there's room (user, 2026-12-26). */
  nav { margin: 1.75rem 0 0; padding: 1rem 0; border: solid var(--line); border-width: 1px 0; font-size: .9375rem; }
  nav p { margin: 0 0 .5rem; font-weight: 600; }
  nav ul { columns: 2; column-gap: 2rem; list-style: none; margin: 0; padding: 0; }
  nav li { margin: 0; padding: .2rem 0; break-inside: avoid; }
  nav a { text-decoration: none; }
  nav a:hover { text-decoration: underline; }
  @media (max-width: 480px) { nav ul { columns: 1; } }
  @media (min-width: 60rem) {
    main { display: grid; grid-template: "nav head" auto "nav body" 1fr / 14rem minmax(0, 43rem); column-gap: 4rem; max-width: 63.5rem; }
    header { grid-area: head; }
    .policy { grid-area: body; }
    nav { grid-area: nav; align-self: start; position: sticky; top: 0; max-height: 100vh; overflow-y: auto; margin: 0; padding: 3rem 0 1.5rem; border: 0; font-size: .875rem; line-height: 1.4; scroll-target-group: auto; }
    nav p { padding: 0 .75rem; }
    nav ul { columns: 1; }
    nav li { padding: 0; }
    nav a { display: block; padding: .4rem .75rem; border-radius: 10px; corner-shape: squircle; color: var(--muted); }
    nav a:hover { color: var(--fg); background: var(--soft); text-decoration: none; }
    nav a:focus-visible { outline-offset: -2px; border-radius: 10px; }
    /* The section being read (browsers that can't tell leave it plain). */
    nav a:target-current { color: var(--accent); background: var(--accent-soft); font-weight: 600; }
    main { padding-top: 0; }
    header { padding-top: 3rem; }
  }
  @media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } }
</style>
</head>
<body>
<main>
<header>
${logo}
${body}
</div>
</main>
</body>
</html>
`;
}

export function writePrivacy() {
  // The same mark as in Settings.
  const logo = readFileSync('static/options.html', 'utf8').match(/<svg viewBox="87 77 317 336"[\s\S]*?<\/svg>/)[0];
  const page = privacyPage(logo);
  for (const f of ['dist/privacy.html', 'docs/privacy.html']) writeFileSync(f, page);
}
