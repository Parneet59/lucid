// Reader styles. One set of UI tokens per theme keeps every control
// (text settings, side panel, selection toolbar, cards, toasts) consistent.
export const READER_CSS = `
:host { all: initial; }
.lucid-scroller {
  --bg: #fbfaf7; --fg: #1d1d1f; --muted: #6b6b6b; --line: #e5e2da; --link: #1a5fb4; --code: #f0eee8;
  --ui-font: 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif;
  --ui-surface: #ffffff; --ui-fg: #1e293b; --ui-muted: #5d6573; --ui-border: #d1d5db;
  --ui-hover: #eef2ff; --ui-soft: #f3f4f6; --accent: #4f46e5; --accent-soft: #e0e7ff;
  --ui-shadow: 0 4px 8px -1px rgba(0,0,0,.10), 0 2px 4px -2px rgba(0,0,0,.10);
  --bar: #1e293b; --bar-fg: #f8fafc; --bar-hover: rgba(255,255,255,.12);
  --ok: #15803d; --info: #1d4ed8; --warn: #b45309; --err: #b91c1c;
  position: fixed; inset: 0; overflow-y: auto; outline: none;
  background: var(--bg); color: var(--fg);
  /* The scrollbar takes the reading theme, so a dark theme has no white strip down the right (user, 2026-12-22). */
  color-scheme: light; scrollbar-color: color-mix(in srgb, var(--fg) 28%, var(--bg)) var(--bg);
}
.lucid-scroller[data-tone="dark"] { color-scheme: dark; }
.lucid-scroller[data-theme="sepia"] {
  --bg: #f4ecd8; --fg: #3b2f1e; --muted: #66573f; --line: #e0d3b5; --link: #8a4b0f; --code: #ebe0c6;
  --ui-surface: #fbf6ea; --ui-fg: #3b2f1e; --ui-muted: #66573f; --ui-border: rgba(59,47,30,.12);
  --ui-hover: rgba(59,47,30,.06); --ui-soft: #f1e8d3; --accent: #9a5b13; --accent-soft: rgba(154,91,19,.13);
  --ok: #166534; --info: #1e40af; --warn: #92400e; --err: #991b1b;
}
.lucid-scroller[data-theme="dark"] {
  --bg: #1f2125; --fg: #e1e3e5; --muted: #9a9a9a; --line: #2e3033; --link: #8ab4f8; --code: #25272a;
  --ui-surface: #222327; --ui-fg: #ececf1; --ui-muted: #9ca3af; --ui-border: rgba(255,255,255,.1);
  --ui-hover: rgba(255,255,255,.07); --ui-soft: #2b2c31; --accent: #a5b4fc; --accent-soft: rgba(165,180,252,.16);
  --ui-shadow: 0 18px 44px rgba(0,0,0,.5); --bar: #2d2e33; --bar-fg: #f4f4f5;
  --ok: #4ade80; --info: #93c5fd; --warn: #fbbf24; --err: #fca5a5;
}
/* High contrast: black on white, strong outlines, underlined links. */
.lucid-scroller[data-theme="contrast"] {
  --bg: #ffffff; --fg: #000000; --muted: #3a3a3a; --line: #000000; --link: #0b3fc0; --code: #f0f0f0;
  --ui-surface: #ffffff; --ui-fg: #000000; --ui-muted: #3a3a3a; --ui-border: rgba(0,0,0,.65);
  --ui-hover: rgba(0,0,0,.08); --ui-soft: #f2f2f2; --accent: #0b3fc0; --accent-soft: rgba(11,63,192,.14);
  --ok: #0f5f2a; --info: #0b3fc0; --warn: #7a3d00; --err: #9b0c0c;
}
.lucid-scroller[data-theme="contrast"] .lucid-body a { text-decoration-thickness: 2px; }
/* Low glare: dim, warm and softer than Dark, still well above 4.5:1. */
.lucid-scroller[data-theme="lowglare"] {
  --bg: #2b2a28; --fg: #c9c4b8; --muted: #a39d90; --line: #3d3b37; --link: #d4ad6a; --code: #34322f;
  --ui-surface: #33312e; --ui-fg: #d1ccc0; --ui-muted: #a39d90; --ui-border: rgba(255,255,255,.1);
  --ui-hover: rgba(255,255,255,.06); --ui-soft: #3a3835; --accent: #c9a46a; --accent-soft: rgba(201,164,106,.16);
  --ui-shadow: 0 18px 44px rgba(0,0,0,.45); --bar: #3a3835; --bar-fg: #ece7db;
  --ok: #4ade80; --info: #93c5fd; --warn: #fbbf24; --err: #fca5a5;
}

/* Reading themes restyle the page only. Lucid's own panels, menus, cards and
   toolbars keep Lucid's colors whatever theme is picked (user rule). */
.lucid-panel, .lucid-ap-fly, .lucid-side-handle, .lucid-player,
.lucid-selbar, .lucid-explain-card, .lucid-toast {
  /* Clean Slate: slate text, indigo #4f46e5 (AA with white), outline gray #7f8793 (3:1) */
  --ui-surface: #ffffff; --ui-fg: #1e293b; --ui-muted: #5d6573; --ui-border: #d1d5db; --ui-outline: #7f8793;
  --ui-hover: #eef2ff; --ui-soft: #f3f4f6; --accent: #4f46e5; --accent-soft: #e0e7ff; --accent-fill: #4f46e5; /* behind white text, light and dark (6.3:1) */
  --ui-shadow: 0 4px 8px -1px rgba(0,0,0,.10), 0 2px 4px -2px rgba(0,0,0,.10);
  --bar: #1e293b; --bar-fg: #f8fafc; --bar-hover: rgba(255,255,255,.12);
  --ok: #15803d; --info: #1d4ed8; --warn: #b45309; --err: #b91c1c;
  --fg: #1e293b; --muted: #5d6573; --line: #e5e7eb; --link: #4f46e5; --bg: #ffffff; --code: #f3f4f6;
  --ui-font: 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif;
  color-scheme: light;
}
/* Lucid's own UI follows the system's light or dark setting, everywhere (user, 2026-12-16).
   Same dark palette as the popup, Settings, the floating toolbar and the page panel. */
@media (prefers-color-scheme: dark) {
  .lucid-panel, .lucid-ap-fly, .lucid-side-handle, .lucid-player,
  .lucid-selbar, .lucid-explain-card, .lucid-toast {
    --ui-surface: #1e293b; --ui-fg: #e2e8f0; --ui-muted: #9ca3af; --ui-border: #475569; --ui-outline: #77818f;
    --ui-hover: #273449; --ui-soft: #0f172a; --accent: #818cf8; --accent-soft: #334155;
    --ui-shadow: 0 4px 8px -1px rgba(0,0,0,.4), 0 2px 4px -2px rgba(0,0,0,.4);
    --bar: #334155; --bar-fg: #f8fafc; --bar-hover: rgba(255,255,255,.12); --bar-edge: rgba(255,255,255,.14);
    --ok: #4ade80; --info: #93c5fd; --warn: #fbbf24; --err: #fca5a5;
    --fg: #e2e8f0; --muted: #9ca3af; --line: #334155; --link: #a5b4fc; --bg: #1e293b; --code: #0f172a;
    color-scheme: dark;
  }
}

/* Selected text, images and code follow the color theme. */
.lucid-scroller ::selection { background: var(--sel, rgba(79,70,229,.26)); }
.lucid-scroller[data-tone="dark"] .lucid-body img { filter: brightness(.9); }
.lucid-scroller[data-theme="contrast"] .lucid-body img { filter: none; }
/* Diagrams and charts are usually drawn in dark ink on a see-through background: on a dark
   theme they'd vanish, so they sit on a light card there. */
.lucid-scroller[data-tone="dark"] .lucid-body :is(svg:not(:is(a, button) svg), img[src^="data:image/png"]) { background: #fff; border-radius: 6px; padding: 8px; box-sizing: border-box; }
.lucid-body h1, .lucid-body h2, .lucid-body h3, .lucid-body h4, .lucid-title { color: var(--fg); }
.lucid-body code { background: var(--code); border-radius: 4px; padding: .05em .3em; }
.lucid-body pre code { background: none; padding: 0; }
.lucid-body hr { border: 0; border-top: 1px solid var(--line); }
.lucid-body th, .lucid-body td { border-color: var(--line); }

/* ---------- Appearance panel ---------- */
.lucid-panel.lucid-appearance { width: 384px; padding: 0 0 8px; }
.lucid-ap-head { gap: 10px; padding: 12px 12px 12px 16px; margin: 0; border-bottom: 1px solid var(--ui-border); position: sticky; top: 0; background: var(--ui-surface); z-index: 1; }
.lucid-ap-head strong { flex: 1; font-size: 15px !important; font-weight: 650 !important; }
.lucid-ap-head .lucid-ap-icon svg { width: 20px; height: 20px; }
.lucid-panel.lucid-appearance button.lucid-ap-back { all: unset; box-sizing: border-box; width: 28px; height: 28px; margin-left: -6px; border-radius: 16px; corner-shape: squircle; display: grid; place-items: center; cursor: pointer; color: var(--ui-fg); }
.lucid-panel.lucid-appearance button.lucid-ap-back:hover, .lucid-panel.lucid-appearance button.lucid-ap-back:focus-visible { background: var(--ui-hover); }
.lucid-ap-back svg { width: 18px; height: 18px; }
.lucid-ap-section { padding: 14px 16px 4px; }
.lucid-ap-section.lucid-ap-type { padding-top: 4px; }
.lucid-ap-section + .lucid-ap-section { border-top: 1px solid var(--ui-border); }
.lucid-ap-section h3 { margin: 0; font: 650 14px/1.3 var(--ui-font); color: var(--ui-fg); }
.lucid-ap-sub { margin: 3px 0 10px; font: 400 12.5px/1.45 var(--ui-font); color: var(--ui-muted); }
.lucid-themes-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px 4px; margin: 4px 0 8px; }
.lucid-panel.lucid-appearance button.lucid-theme-sw { all: unset; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 4px 0; border-radius: 16px; corner-shape: squircle; cursor: pointer; text-align: center; }
.lucid-panel.lucid-appearance button.lucid-theme-sw:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.lucid-sw-dot { position: relative; width: 38px; height: 38px; border-radius: 50%; corner-shape: round; box-sizing: border-box; border: 1px solid color-mix(in srgb, var(--ui-fg) 22%, transparent);
  display: grid; place-items: center; font: 700 17px/1 var(--ui-font); box-shadow: inset 0 0 0 1px rgba(0,0,0,.04); transition: box-shadow .15s ease; }
.lucid-sw-a { font: 600 17px/1 var(--ui-font); pointer-events: none; }
.lucid-theme-sw:hover .lucid-sw-dot { box-shadow: 0 0 0 3px var(--ui-hover); }
.lucid-theme-sw.on .lucid-sw-dot { box-shadow: 0 0 0 2px var(--ui-surface), 0 0 0 4px var(--accent); }
.lucid-sw-check { position: absolute; right: -5px; bottom: -5px; width: 18px; height: 18px; border-radius: 50%; corner-shape: round; display: grid; place-items: center; background: var(--accent); color: var(--ui-surface); border: 2px solid var(--ui-surface); }
.lucid-sw-check svg { width: 11px; height: 11px; stroke-width: 3; }
.lucid-sw-name { font: 500 11.5px/1.2 var(--ui-font); color: var(--ui-muted); max-width: 66px; overflow-wrap: break-word; hyphens: manual; }
.lucid-theme-sw.on .lucid-sw-name { color: var(--ui-fg); font-weight: 600; }
.lucid-panel.lucid-appearance .lucid-ap-row { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 12px; width: 100%; min-height: 48px; padding: 6px 0; color: var(--ui-fg); font: 500 14px/1.3 var(--ui-font); cursor: pointer; }
.lucid-panel.lucid-appearance .lucid-ap-row + .lucid-ap-row { border-top: 1px solid var(--ui-border); }
.lucid-panel.lucid-appearance button.lucid-ap-row:hover .lucid-ap-label, .lucid-panel.lucid-appearance button.lucid-ap-row:hover .lucid-ap-chev { color: var(--accent); }
.lucid-panel.lucid-appearance button.lucid-ap-row:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 13px; corner-shape: squircle; }
.lucid-ap-icon { flex: none; width: 22px; display: grid; place-items: center; color: var(--ui-fg); }
.lucid-ap-icon svg { width: 20px; height: 20px; }
.lucid-ap-label { flex: 1; }
.lucid-ap-value { color: var(--ui-muted); font-weight: 400; font-size: 13px; text-align: right; }
.lucid-ap-chev { color: var(--ui-muted); display: grid; }
.lucid-ap-chev svg { width: 16px; height: 16px; }
.lucid-ap-size { cursor: default !important; }
.lucid-stepper { display: flex; align-items: center; gap: 2px; }
.lucid-panel.lucid-appearance button.lucid-step { all: unset; box-sizing: border-box; width: 34px; height: 34px; border-radius: 999px; corner-shape: round; display: grid; place-items: center; font: 400 22px/1 var(--ui-font); color: var(--ui-fg); cursor: pointer; }
.lucid-panel.lucid-appearance button.lucid-step:hover { background: var(--ui-hover); }
.lucid-panel.lucid-appearance button.lucid-step:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.lucid-panel.lucid-appearance button.lucid-step:disabled { opacity: .35; cursor: default; background: transparent; }
.lucid-panel.lucid-appearance button.lucid-reset { all: unset; box-sizing: border-box; margin-left: 6px; padding: 7px 16px; border: 1.5px solid color-mix(in srgb, var(--accent) 45%, transparent); border-radius: 999px; corner-shape: round; color: var(--accent); font: 600 13.5px/1.2 var(--ui-font); cursor: pointer; }
.lucid-panel.lucid-appearance button.lucid-reset:hover { background: var(--accent-soft); }
.lucid-panel.lucid-appearance button.lucid-reset:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.lucid-panel.lucid-appearance button.lucid-reset:disabled { opacity: .45; cursor: default; background: transparent; }
.lucid-panel.lucid-appearance .lucid-ap-row.open { background: var(--ui-hover); margin: 0 -16px; padding-left: 16px; padding-right: 16px; width: calc(100% + 32px); }
.lucid-ap-fly {
  position: fixed; z-index: 6; width: 220px; box-sizing: border-box; padding: 6px;
  background: var(--ui-surface); color: var(--ui-fg); border: 1px solid var(--ui-border); border-radius: 20px; corner-shape: squircle;
  box-shadow: var(--ui-shadow); font: 13px/1.35 var(--ui-font);
}
.lucid-ap-fly[hidden] { display: none; }
.lucid-ap-fly button.lucid-ap-choice { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 10px; width: 100%; min-height: 40px; padding: 8px 10px; border-radius: 16px; corner-shape: squircle; cursor: pointer; color: var(--ui-fg); }
.lucid-ap-fly button.lucid-ap-choice:hover { background: var(--ui-hover); }
.lucid-ap-fly button.lucid-ap-choice:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.lucid-ap-cust h3 { margin: 0 0 12px; font: 600 14px/1.3 var(--ui-font); color: var(--ui-fg); }
.lucid-ap-cust .lucid-ap-colors { padding: 0; }
.lucid-ap-cust > .lucid-ap-sub { margin-top: 10px; }
.lucid-ap-cust .lucid-ap-color input.lucid-hex { box-sizing: border-box; width: 92px; font: 500 13px/1 ui-monospace, Menlo, monospace; padding: 8px; text-transform: lowercase; }
.lucid-ap-cust input.lucid-hex.bad { border-color: var(--err); }
.lucid-ap-cust .lucid-ap-save .lucid-save { flex: none; width: auto; margin: 0; padding: 9px 12px; border-radius: 16px; corner-shape: squircle; border: 0; background: var(--accent); color: #fff; font: 600 13.5px/1.2 var(--ui-font); cursor: pointer; }
.lucid-ap-cust .lucid-link { all: unset; color: var(--accent); cursor: pointer; text-decoration: underline; text-underline-offset: 2px; display: inline-block; margin-top: 10px; font: 500 13px/1.3 var(--ui-font); }
.lucid-ap-cust .lucid-ap-save .lucid-theme-name { flex: 1; min-width: 0; width: auto; box-sizing: border-box; }
.lucid-ap-cust .lucid-link.lucid-danger { color: var(--err); }
.lucid-ap-cfield { display: grid; gap: 8px; padding-bottom: 10px; border-bottom: 1px solid var(--ui-border); }
.lucid-ap-clabel { font: 500 14px/1.3 var(--ui-font); color: var(--ui-fg); }
.lucid-cs-row { display: flex; flex-wrap: wrap; gap: 5px; }
.lucid-cs { all: unset; box-sizing: border-box; width: 25px; height: 25px; border-radius: 10px; corner-shape: squircle; border: 1px solid rgba(30,41,59,.22); cursor: pointer; }
.lucid-cs:hover { transform: none; }
.lucid-cs.on { outline: 2px solid var(--accent); outline-offset: 2px; }
.lucid-cs:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.lucid-cs-pick { width: auto; padding: 0 9px; display: inline-grid; place-items: center; font: 600 12px/1 var(--ui-font); color: var(--ui-fg); border: 1.5px dashed var(--ui-border); background: var(--ui-surface); }
.lucid-cs-pick.on { border-style: solid; }
.lucid-ap-cfield .lucid-ap-color { font-weight: 400; font-size: 13px; color: var(--ui-muted); }
/* Inline under the themes: keep the panel's button look off these. */
.lucid-panel .lucid-ap-cust button.lucid-link, .lucid-panel .lucid-ap-cust button.lucid-link:hover { border: 0; background: none; padding: 0; border-radius: 0; color: var(--accent); }
.lucid-panel .lucid-ap-cust button.lucid-cs { padding: 0; border-radius: 10px; corner-shape: squircle; border: 1px solid rgba(30,41,59,.22); }
.lucid-panel .lucid-ap-cust button.lucid-cs-pick { padding: 0 9px; border: 1.5px dashed var(--ui-border); background: var(--ui-surface); }
.lucid-panel .lucid-ap-cust button.lucid-cs-pick.on { border-style: solid; }
.lucid-ap-tick { flex: none; width: 18px; display: grid; place-items: center; color: var(--ui-fg); }
.lucid-ap-tick svg { width: 16px; height: 16px; }
.lucid-ap-fly-icon { flex: none; display: grid; place-items: center; }
.lucid-ap-fly-icon svg { width: 20px; height: 20px; }
.lucid-ap-choice-label { font: 500 14px/1.3 var(--ui-font); }
/* Content (contentrows.ts): rows with switches. */
.lucid-panel.lucid-appearance .lucid-ap-row.lucid-rs-toggle { cursor: pointer; }
.lucid-rs-text { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.lucid-rs-note { font: 400 12.5px/1.35 var(--ui-font); color: var(--ui-muted); }
.lucid-panel.lucid-appearance .lucid-rs-toggle:focus-within { outline: none; }
/* Links: one choice of three, like Highlight while reading in the player's ⋯ menu (voicemenu.ts). */
.lucid-rs-seg { position: relative; display: grid; grid-template-columns: repeat(3, 1fr); margin: 0 0 8px; padding: 3px; border-radius: 16px; corner-shape: squircle; background: var(--ui-soft); box-shadow: inset 0 0 0 1px var(--ui-border); }
.lucid-rs-thumb { position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc((100% - 6px) / 3); box-sizing: border-box; border: 1px solid transparent; border-radius: 13px; corner-shape: squircle; background: var(--ui-surface);
  box-shadow: 0 1px 2px rgba(0,0,0,.08), 0 0 0 1px var(--ui-border); transform: translateX(calc(var(--i, 0) * 100%)); transition: transform .32s cubic-bezier(.32,.72,0,1); }
.lucid-rs-seg label { position: relative; z-index: 1; display: grid; place-items: center; height: 32px; border-radius: 13px; corner-shape: squircle; cursor: pointer; font: 500 14px/1.3 var(--ui-font); color: var(--ui-muted); transition: color .2s ease; }
.lucid-rs-seg label:hover, .lucid-rs-seg label:has(:checked) { color: var(--ui-fg); }
.lucid-rs-seg label:has(:checked) { font-weight: 600; }
.lucid-rs-seg input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.lucid-rs-seg label:has(:focus-visible) { outline: 2px solid var(--accent); outline-offset: -2px; }
@media (forced-colors: active) { .lucid-rs-thumb { border-color: Highlight; } }
.lucid-ap-foot { padding: 10px 16px 6px; border-top: 1px solid var(--ui-border); margin-top: 6px; }
/* Content switched off in Appearance. */
.lucid-hide-images .lucid-body :is(img, picture, figure:has(img, picture, svg)) { display: none !important; }
.lucid-hide-videos .lucid-body :is(video, iframe, embed, object, figure:has(video, iframe)) { display: none !important; }
.lucid-hide-links .lucid-body a { color: inherit !important; text-decoration: none !important; pointer-events: none; cursor: text; }
.lucid-ap-colors { padding: 14px 16px 0; display: grid; gap: 10px; }
.lucid-ap-color { display: grid; grid-template-columns: 1fr 40px 92px; align-items: center; gap: 10px; font: 500 14px/1.3 var(--ui-font); }
.lucid-ap-color input[type=color] { width: 40px; height: 32px; padding: 2px; border: 1px solid var(--ui-border); border-radius: 16px; corner-shape: squircle; background: transparent; cursor: pointer; }
.lucid-panel .lucid-ap-color input.lucid-hex { box-sizing: border-box; width: 92px; font: 500 13px/1 ui-monospace, Menlo, monospace; padding: 8px; text-transform: lowercase; }
.lucid-panel input.lucid-hex.bad { border-color: var(--err); }
.lucid-panel.lucid-appearance > .lucid-ap-sub, .lucid-panel.lucid-appearance > .lucid-ap-verdict, .lucid-panel.lucid-appearance > .lucid-ap-save, .lucid-panel.lucid-appearance > .lucid-link { margin-left: 16px; margin-right: 16px; }
.lucid-appearance > .lucid-ap-sub { margin-top: 10px; }
.lucid-ap-verdict .lucid-msg { margin: 0; }
.lucid-ap-save { display: flex; gap: 8px; margin-top: 12px; }
.lucid-panel .lucid-ap-save .lucid-theme-name { flex: 1; min-width: 0; width: auto; box-sizing: border-box; }
.lucid-panel .lucid-ap-save .lucid-save { flex: none; width: auto; margin: 0; }
.lucid-panel.lucid-appearance > .lucid-link { display: inline-block; margin-top: 10px; margin-bottom: 8px; }
.lucid-panel .lucid-link.lucid-danger { color: var(--err); }
@media (max-width: 420px) {
  .lucid-themes-grid { grid-template-columns: repeat(4, 1fr); }
  .lucid-ap-size { flex-wrap: wrap; }
}

/* ---------- shared UI bits ---------- */
.lucid-ui-btn, .lucid-panel button:not(.lucid-x), .lucid-explain-card button:not(.lucid-x):not(.lucid-atool):not(.lucid-mic), .lucid-toast button {
  font: 500 13px/1 var(--ui-font); padding: 8px 12px; border-radius: 16px; corner-shape: squircle; cursor: pointer;
  border: 1px solid var(--ui-border); background: var(--ui-surface); color: var(--ui-fg);
  transition: background .15s ease, border-color .15s ease;
}
.lucid-panel button:hover:not(:disabled), .lucid-explain-card button:not(.lucid-x):not(.lucid-atool):not(.lucid-mic):hover { background: var(--ui-hover); }
.lucid-panel button.lucid-x { border: 0; background: transparent; padding: 0; width: 28px; height: 28px; border-radius: 50%; corner-shape: round; font-size: 18px; }
.lucid-panel button:disabled { opacity: .45; cursor: default; }
.lucid-x {
  all: unset; box-sizing: border-box; width: 28px; height: 28px; border-radius: 50%; corner-shape: round; display: grid; place-items: center;
  cursor: pointer; color: var(--ui-muted); font: 400 18px/1 var(--ui-font); transition: background .15s ease;
}
.lucid-x:hover, .lucid-x:focus-visible { background: var(--ui-hover); color: var(--ui-fg); }
.lucid-input, .lucid-panel input[type=text], .lucid-ap-cust input[type=text], .lucid-panel select, .lucid-ask-input, .lucid-note-input {
  font: 14px/1.3 var(--ui-font); padding: 8px 10px; border-radius: 16px; corner-shape: squircle; border: 1px solid var(--ui-border);
  background: var(--ui-surface); color: var(--ui-fg); outline: none; transition: border-color .15s ease, box-shadow .15s ease;
}
.lucid-input:focus, .lucid-panel input[type=text]:focus, .lucid-ap-cust input[type=text]:focus, .lucid-panel select:focus, .lucid-ask-input:focus, .lucid-note-input:focus {
  border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft);
}
@keyframes lucid-fade { from { opacity: 0; } to { opacity: 1; } }
/* Panels, flyouts, the selection toolbar and AI cards open and close with transitions (not
   keyframes), so closing one mid-open reverses smoothly from where it is. Open: fade in and glide
   down 8px from the header over 260ms (small bars and cards rise 5px in 200ms). Close: a shorter 150ms fade while [hidden] keeps
   them on screen (display flips at the end); they ignore the mouse meanwhile. No scale anywhere. */
.lucid-panel, .lucid-ap-fly {
  transition: opacity .22s cubic-bezier(.22,.61,.36,1), translate .26s cubic-bezier(.32,.72,0,1), display .26s allow-discrete;
}
.lucid-selbar, .lucid-explain-card {
  transition: opacity .18s cubic-bezier(.22,.61,.36,1), translate .2s cubic-bezier(.32,.72,0,1), display .2s allow-discrete;
}
.lucid-panel[hidden], .lucid-ap-fly[hidden], .lucid-selbar[hidden] {
  opacity: 0; pointer-events: none; transition-duration: .15s;
}
.lucid-panel[hidden] { translate: 0 -4px; }
.lucid-ap-fly[hidden] { translate: 4px 0; }
@starting-style {
  .lucid-panel:not([hidden]) { opacity: 0; translate: 0 -8px; }
  .lucid-ap-fly:not([hidden]) { opacity: 0; translate: 10px 0; } /* out of the panel it belongs to */
  .lucid-selbar:not([hidden]), .lucid-explain-card { opacity: 0; translate: 0 5px; }
}

/* ---------- text settings (Aa) ---------- */
.lucid-panel {
  position: fixed; top: 16px; left: 16px; z-index: 3; width: 340px; max-height: calc(100vh - 32px); overflow-y: auto;
  box-sizing: border-box; padding: 14px 16px 16px; border-radius: 16px;
  background: var(--ui-surface); color: var(--ui-fg); border: 1px solid var(--ui-border); box-shadow: var(--ui-shadow);
  font: 13px/1.35 var(--ui-font);
}
.lucid-panel[hidden] { display: none; }
.lucid-panel { max-width: calc(100vw - 16px); }
.lucid-panel.lucid-panel-docked { max-height: calc(100vh - 16px); }
.lucid-panel-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.lucid-panel-head strong { font-size: 14px; font-weight: 600; }
.lucid-row { display: flex; align-items: center; gap: 10px; margin: 10px 0; }
.lucid-row > span:first-child { width: 96px; flex: none; color: var(--ui-muted); }
.lucid-row input[type=range] { flex: 1; accent-color: var(--accent); }
.lucid-row output { width: 48px; text-align: right; font-variant-numeric: tabular-nums; color: var(--ui-muted); }
.lucid-row select { flex: 1; min-width: 0; }
.lucid-theme-row { flex-wrap: wrap; }
.lucid-themes { flex-wrap: wrap; }
.lucid-themes button { flex: 1 1 30%; white-space: nowrap; }
.lucid-preset-row { align-items: flex-start; }
.lucid-presets { display: flex; flex-wrap: wrap; gap: 6px; flex: 1; }
.lucid-presets button { font: inherit; font-size: 13px; padding: 5px 10px; border-radius: 999px; corner-shape: round; border: 1px solid var(--ui-border, var(--border)); background: transparent; color: inherit; cursor: pointer; }
.lucid-presets button.on { background: var(--accent); border-color: var(--accent); color: var(--bg); }
.lucid-line-hint { margin: -4px 0 4px 106px; font-size: 12px; }
.lucid-choices { display: flex; gap: 2px; padding: 3px; border-radius: 16px; corner-shape: squircle; background: var(--ui-soft); flex: 1; }
.lucid-panel .lucid-choices button { flex: 1; border: 0; background: transparent; padding: 6px 8px; border-radius: 16px; corner-shape: squircle; color: var(--ui-muted); }
.lucid-panel .lucid-choices button.on { background: var(--ui-surface); color: var(--ui-fg); box-shadow: 0 1px 3px rgba(15,23,42,.12); }
.lucid-actions { flex-wrap: wrap; }
.lucid-actions .lucid-name { flex: 1; min-width: 0; }
.lucid-check { cursor: pointer; }
.lucid-check > span:last-child { width: auto; }
/* Checkboxes as switches */
.lucid-panel input[type=checkbox] {
  appearance: none; -webkit-appearance: none; width: 34px; height: 20px; margin: 0; flex: none; border-radius: 999px; corner-shape: round; cursor: pointer;
  background: var(--ui-border); position: relative; transition: background-color .22s cubic-bezier(.22,.61,.36,1);
}
.lucid-panel input[type=checkbox]::after {
  content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; corner-shape: round;
  background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform .22s cubic-bezier(.22,.61,.36,1);
}
.lucid-panel input[type=checkbox]:checked { background: var(--accent); }
.lucid-panel input[type=checkbox]:checked::after { transform: translateX(14px); }
.lucid-panel input[type=checkbox]:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.lucid-note { color: var(--ui-muted); margin: 8px 0 0; }
.lucid-panel .lucid-danger { color: #dc2626; }
.lucid-panel hr { border: 0; border-top: 1px solid var(--ui-border); margin: 14px 0; }
/* Save these preferences: one button, then where. */
.lucid-panel .lucid-save { width: 100%; padding: 10px 12px; border-radius: 16px; corner-shape: squircle; border: 0; background: var(--accent); color: var(--bg); font: 600 14px/1.2 var(--ui-font); cursor: pointer; }
.lucid-panel .lucid-save:hover { filter: brightness(1.07); }
.lucid-save-q { margin: 0 0 8px; font-weight: 600; color: var(--ui-fg); }
.lucid-save-scopes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.lucid-panel .lucid-save-scopes button { padding: 9px 6px; border-radius: 16px; corner-shape: squircle; border: 1.5px solid var(--accent); background: transparent; color: var(--accent); font: 600 13px/1.2 var(--ui-font); cursor: pointer; }
.lucid-panel .lucid-save-scopes button:hover { background: var(--accent); color: var(--bg); }
.lucid-panel .lucid-link { all: unset; color: var(--accent); cursor: pointer; text-decoration: underline; text-underline-offset: 2px; margin-top: 8px; display: inline-block; }
.lucid-saved .lucid-link { margin-top: 0; display: inline; }
.lucid-saved .lucid-ico { vertical-align: -3px; margin-right: 6px; }

/* ---------- article ---------- */
.lucid-article {
  max-width: var(--lucid-width, 70ch); margin: 0 auto; padding: 32px 20px 45vh;
  font-family: var(--lucid-font); font-size: var(--lucid-size, 20px); line-height: var(--lucid-lh, 1.6);
  letter-spacing: var(--lucid-ls, 0); word-spacing: var(--lucid-ws, 0);
}
.lucid-title { font-size: 2em; line-height: 1.2; margin: 0 0 12px; }
/* Paragraph spacing (adjustable, up to twice the font size). */
.lucid-body p, .lucid-body ul, .lucid-body ol, .lucid-body blockquote, .lucid-body pre { margin-top: var(--lucid-ps, 1em); margin-bottom: var(--lucid-ps, 1em); }
/* Article header: headline, then one muted metadata line, then Summary, then the text (12 / 24 / 32). */
.lucid-info { margin: 0 0 32px; font: 400 14px/1.5 var(--ui-font); color: var(--muted); }
.lucid-info p { margin: 0; }
.lucid-stats, .lucid-time { white-space: nowrap; }
/* The reading time is what the reader acts on, so it's the one emphasized part. */
.lucid-time { color: var(--fg); font-weight: 600; }
.lucid-sep { margin: 0 .45em; opacity: .6; }
.lucid-body figure { margin: 1.8em 0; text-align: center; }
.lucid-body figure img, .lucid-body > div img, .lucid-body p > img { border-radius: 6px; }
.lucid-body img { cursor: zoom-in; display: block; margin: 1.2em auto; }
.lucid-body figure img { margin: 0 auto; }
.lucid-body img:focus-visible, .lucid-body a:focus-visible > img { outline: 2px solid var(--accent); outline-offset: 3px; }
.lucid-body figcaption { margin-top: .6em; font: 13px/1.45 var(--ui-font); color: var(--muted); text-align: center; }
.lucid-lightbox {
  position: fixed; inset: 0; z-index: 6; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
  padding: 72px 24px 24px; background: rgba(10,10,14,.88); /* clear of Reader View's header, which stays on top */ cursor: zoom-out; animation: lucid-fade .2s cubic-bezier(.22,.61,.36,1);
}
.lucid-lightbox img { max-width: 100%; max-height: calc(100% - 60px); object-fit: contain; border-radius: 6px; background: #fff; }
.lucid-lightbox p { margin: 0; max-width: 720px; color: #e5e7eb; font: 13px/1.45 var(--ui-font); text-align: center; }
.lucid-lightbox a { color: #c7d2fe; }
.lucid-lightbox .lucid-lightbox-x { all: unset; position: absolute; top: 72px; right: 14px; width: 36px; height: 36px; display: grid; place-items: center; border-radius: 16px; corner-shape: squircle; color: #f9fafb; cursor: pointer; transition: background .15s ease; }
.lucid-lightbox .lucid-lightbox-x:hover, .lucid-lightbox .lucid-lightbox-x:focus-visible { background: rgba(255,255,255,.14); }
.lucid-lightbox :focus-visible { outline: 2px solid #a5b4fc !important; outline-offset: 2px; }
.lucid-lightbox .lucid-lightbox-x svg { width: 20px; height: 20px; }
.lucid-body img, .lucid-body video, .lucid-body svg, .lucid-body iframe { max-width: 100%; height: auto; }
.lucid-body figure { margin: 1.5em 0; }
.lucid-body figcaption { font-size: 0.8em; color: var(--muted); }
.lucid-body pre { overflow-x: auto; font-size: 0.8em; background: var(--code); padding: 12px; line-height: 1.45; }
.lucid-body code { font-size: 0.9em; }
.lucid-body pre, .lucid-body pre code { tab-size: 4; }
.lucid-body pre p { margin: 0; }
/* Only pictures are centered in a figure. Text in one (code, a table, a quote, a list) and its caption start at the edge, like the rest of the article. */
.lucid-body :is(pre, table, blockquote, ul, ol, dl) { text-align: start; }
.lucid-body figure:has(:is(pre, table, blockquote, ul, ol, dl):not(figcaption *)), .lucid-body figure:has(:is(pre, table, blockquote, ul, ol, dl):not(figcaption *)) figcaption { text-align: start; }
.lucid-body figcaption:not(:last-child) { margin: 0 0 .6em; }
.lucid-body figure > :is(pre, table, blockquote):first-child { margin-top: 0; }
.lucid-body figcaption + pre { margin-top: 0; }
/* What each tab on the page held, one after another under the tab's name (blocks.ts). */
.lucid-body p[data-lucid-tab] { margin: 1.6em 0 .6em; padding-bottom: .4em; border-bottom: 1px solid var(--line); font: 600 .8em/1.4 var(--ui-font); }
.lucid-body p[data-lucid-tab-note] { font: .75em/1.5 var(--ui-font); color: var(--muted); }
.lucid-body blockquote { margin: 1em 0; padding-left: 1em; border-left: 3px solid var(--line); color: var(--muted); }
.lucid-body table { border-collapse: collapse; display: block; overflow-x: auto; font-size: 0.85em; }
.lucid-body td, .lucid-body th { border: 1px solid var(--line); padding: 4px 8px; text-align: start; }
.lucid-body [data-lucid-align=end] { text-align: end; font-variant-numeric: tabular-nums; }
.lucid-body [data-lucid-align=center] { text-align: center; }
.lucid-body caption { text-align: start; padding-bottom: .4em; font: .95em/1.45 var(--ui-font); color: var(--muted); }
.lucid-body a { color: var(--link); }
.lucid-plain-links .lucid-body a { text-decoration: none; }


/* ---------- progress + outline ---------- */
/* A thin line in the theme's accent on the window's top edge, growing as you read, with no track behind it
   (user, 2026-12-24). The header leaves room for it (dock.ts), so what's behind is the page's own color. */
.lucid-progress { position: sticky; top: 0; z-index: 2; height: 2px; background: var(--bg); }
.lucid-progress-fill { height: 100%; width: 0; background: var(--accent); border-radius: 0 2px 2px 0; transition: width .2s ease; }
.lucid-map { font: 13px/1.4 var(--ui-font); }
.lucid-map-head { display: flex; justify-content: space-between; align-items: baseline; margin: 2px 4px 8px; }
.lucid-map-head strong { font-weight: 600; }
.lucid-map-pct { color: var(--ui-muted); font-size: 12px; }
.lucid-map ol { list-style: none; margin: 0; padding: 0; }
.lucid-map button {
  all: unset; display: block; width: 100%; box-sizing: border-box; padding: 7px 10px; border-radius: 16px; corner-shape: squircle; cursor: pointer;
  position: relative; transition: background .15s ease;
}
.lucid-map button:hover, .lucid-map button:focus-visible { background: var(--ui-hover); }
.lucid-map li { position: relative; }
.lucid-map li.on > button:first-child { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.lucid-map-l3 button { padding-left: 22px; }
.lucid-map-l4 button { padding-left: 34px; font-size: 12px; }

/* Switching reading theme: every color changes at once, with no transition smearing. */
.lucid-scroller.lucid-swap, .lucid-scroller.lucid-swap *, .lucid-scroller.lucid-swap *::before, .lucid-scroller.lucid-swap *::after { transition: none !important; }

/* ---------- side panel: outline & notes ----------
   Same look as the original page's panel (pagepanel.ts): full height, flush with the
   left edge, no radius or shadow, tinted surface and a clear line on the article side.
   It floats over the article (user, 2026-12-14); the text doesn't move. Fixed Lucid
   colors: reading themes never restyle it. */
.lucid-side {
  /* Takes the reading theme's colors, custom themes too (user, 2026-12-17; colors.ts sidePanel). */
  --ui-surface: var(--side-surface, #ffffff); --ui-fg: var(--side-fg, #1e293b); --ui-muted: var(--side-muted, #5d6573);
  --ui-border: var(--side-border, #d1d5db); --ui-outline: var(--side-border, #7f8793);
  --ui-hover: var(--side-hover, #e7e9ee); --ui-soft: var(--side-hover, #e7e9ee); --accent: var(--side-accent, #4f46e5);
  position: fixed; top: 0; left: 0; bottom: 0; z-index: 4; width: min(300px, 100vw); box-sizing: border-box;
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--ui-surface); color: var(--ui-fg); border: 0; border-right: 1px solid var(--ui-border); box-shadow: 4px 0 12px -4px rgba(15,23,42,.12), 1px 0 3px rgba(15,23,42,.05); /* soft, low shadow on the article side (user) */ border-radius: 0;
  font: 14px/1.5 var(--ui-font); -webkit-font-smoothing: antialiased;
  transition: translate .32s cubic-bezier(.32,.72,0,1), opacity .15s ease, display .32s allow-discrete;
}
/* It slides in from the window's edge and back out; the header and the article move with it. */
.lucid-side[hidden] { translate: calc(-100% - 16px) 0; pointer-events: none; transition-duration: .24s; }
@starting-style { .lucid-side:not([hidden]) { translate: calc(-100% - 16px) 0; } }
:host([data-reduce-motion]) .lucid-side[hidden] { opacity: 0; }
@starting-style { :host([data-reduce-motion]) .lucid-side:not([hidden]) { opacity: 0; } }
.lucid-side.lucid-side-quiet { transition: none; }
/* Pushed aside: the article centers in the room beside the panel. Too narrow for that, the panel floats. */
@media (min-width: 1000px) { .lucid-side-push .lucid-main { margin-left: 300px; } }
@media (max-width: 999.98px) { .lucid-side-head .lucid-side-mode { display: none; } }
.lucid-side-handle {
  position: fixed; left: 12px; top: 50%; z-index: 4; width: 36px; height: 44px; margin-top: -22px; padding: 0; cursor: pointer;
  display: grid; place-items: center; border-radius: 18px; corner-shape: squircle; border: 1px solid var(--ui-border);
  background: var(--ui-surface); color: var(--ui-muted); box-shadow: var(--ui-shadow);
}
.lucid-side-handle:hover { color: var(--accent); }
/* Header bar at the top (reading view with the dock off). */
.lucid-has-header { scroll-padding-top: 64px; }
.lucid-has-header .lucid-article { padding-top: 76px; }
.lucid-has-header .lucid-side { top: 52px; } /* under the header (user, 2026-12-24) */
.lucid-has-header .lucid-panel:not(.lucid-panel-docked) { top: 64px; left: auto; right: 8px; max-height: calc(100vh - 72px); max-width: calc(100vw - 16px); }
.lucid-panel.lucid-appearance { z-index: 5; }
.lucid-panel.lucid-appearance:focus { outline: none; } /* focused only as it opens; its controls show their own ring */
/* In reading view the header's pill is the player; the bar only shows to say what went wrong. */
.lucid-has-header .lucid-player:not([data-error]) { display: none; }
.lucid-side-handle[hidden] { display: none; }
.lucid-side[hidden] { display: none; }
/* Compact header, the same as the page panel's: small capitals with an icon, a 2px underline on the open tab (slides between tabs). */
.lucid-side-head { display: flex; align-items: stretch; gap: 2px; height: 44px; padding: 0 6px 0 16px; border-bottom: 1px solid var(--ui-border); flex: none; box-sizing: border-box; }
.lucid-side-tabs { position: relative; display: flex; flex: 1; }
.lucid-side-btns { display: flex; gap: 14px; }
.lucid-side-btns svg { width: 14px; height: 14px; flex: none; }
.lucid-side-ind { position: absolute; left: 0; bottom: -1px; height: 2px; width: 0; background: var(--accent); opacity: 0; pointer-events: none; }
.lucid-side-ind.glide { transition: transform .26s cubic-bezier(.22,.61,.36,1), width .26s cubic-bezier(.22,.61,.36,1); }
.lucid-side-tabs button { all: unset; position: relative; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; white-space: nowrap;
  color: var(--ui-muted); font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; transition: color .18s cubic-bezier(.22,.61,.36,1); }
.lucid-side-tabs button:hover { color: var(--ui-fg); }
.lucid-side-tabs button.on { color: var(--ui-fg); }
.lucid-side-tabs .n { font-size: 11px; font-weight: 500; color: var(--ui-muted); font-variant-numeric: tabular-nums; }
.lucid-side-btn { all: unset; align-self: center; width: 28px; height: 28px; border-radius: 13px; corner-shape: squircle; display: grid; place-items: center; cursor: pointer; color: var(--ui-muted); flex: none; }
.lucid-side-btn:hover { background: var(--ui-hover); color: var(--ui-fg); }
.lucid-side-btn[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
.lucid-side-btn svg { width: 16px; height: 16px; }
.lucid-side-content { flex: 1; overflow-y: auto; padding: 12px 16px 20px; scrollbar-width: thin; scrollbar-color: var(--side-border, #c4c9d2) transparent; }
/* Outline: small, close rows, indented by level; the section you're in gets the accent and a square bar. */
.lucid-side .lucid-map { font: 12.5px/1.4 var(--ui-font); }
.lucid-side .lucid-map-head { display: none; }
.lucid-side .lucid-map ol { margin: 0 -16px; }
.lucid-side .lucid-map button { padding: 5px 16px; border-radius: 0; color: var(--ui-fg); box-shadow: inset 2px 0 0 transparent;
  transition: background-color .18s cubic-bezier(.22,.61,.36,1), color .18s cubic-bezier(.22,.61,.36,1); }
.lucid-side .lucid-map button:hover { background: var(--ui-hover); }
.lucid-side .lucid-map li.on > button:first-child { background: none; color: var(--accent); font-weight: 500; box-shadow: inset 2px 0 0 var(--accent); }
.lucid-side .lucid-map li.on > button:first-child:hover { background: var(--ui-hover); }
.lucid-side .lucid-map-l3 button { padding-left: 28px; }
.lucid-side .lucid-map-l4 button { padding-left: 38px; font-size: 12.5px; }
.lucid-side .lucid-map .lucid-note { margin: 0; color: var(--ui-muted); }
.lucid-side :focus-visible { outline-offset: -2px !important; }
mark.lucid-hl-flash { box-shadow: 0 0 0 3px var(--accent-soft); }

/* ---------- toasts ---------- */
.lucid-toast {
  position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%); z-index: 4;
  display: flex; gap: 8px; align-items: center; padding: 8px 8px 8px 16px; border-radius: 999px; corner-shape: round; max-width: calc(100vw - 32px);
  background: var(--bar); color: var(--bar-fg); font: 500 13px/1.3 var(--ui-font); box-shadow: 0 10px 30px rgba(0,0,0,.25);
  animation: lucid-toast .2s cubic-bezier(.22,.61,.36,1);
}
@keyframes lucid-toast { from { opacity: 0; transform: translate(-50%, 3px); } to { opacity: 1; transform: translate(-50%, 0); } }
.lucid-toast-msg { padding-right: 16px; }
.lucid-toast button, .lucid-toast select {
  font: 500 12px/1 var(--ui-font); padding: 7px 11px; border-radius: 999px; corner-shape: round; cursor: pointer;
  border: 0; background: var(--bar-hover); color: var(--bar-fg);
}
.lucid-toast button:hover, .lucid-toast select:hover { background: rgba(255,255,255,.2); }
.lucid-toast select option { color: #111; }

/* ---------- selection toolbar ---------- */
.lucid-selbar {
  position: fixed; z-index: 5; display: flex; align-items: center; gap: 2px; padding: 4px; border-radius: 18px; corner-shape: squircle;
  background: var(--bar); border: 1px solid var(--bar-edge, rgba(255,255,255,.12)); box-shadow: 0 10px 28px rgba(0,0,0,.24); font: 500 13px/1 var(--ui-font);
}
.lucid-selbar[hidden] { display: none; }
/* In reading view the toolbar follows the reading theme (theme vars from shared/colors.ts). */
.lucid-scroller .lucid-selbar { --bar: var(--sel-bar, #1e293b); --bar-fg: var(--sel-bar-fg, #f8fafc); --bar-hover: var(--sel-bar-hover, rgba(255,255,255,.12));
  --bar-edge: var(--sel-bar-edge, rgba(255,255,255,.12)); box-shadow: var(--sel-bar-shadow, 0 10px 28px rgba(0,0,0,.24)); }
.lucid-selbar { max-width: calc(100vw - 16px); flex-wrap: wrap; box-sizing: border-box; }
.lucid-selbar button {
  font: inherit; padding: 7px 9px; cursor: pointer; border: 0; border-radius: 16px; corner-shape: squircle;
  background: transparent; color: var(--bar-fg); white-space: nowrap; transition: background .12s ease;
}
.lucid-selbar button:hover, .lucid-selbar button:focus-visible { background: var(--bar-hover); outline: none; }
.lucid-selbar button { display: inline-flex; align-items: center; gap: 6px; }
.lucid-selbar button svg { flex: none; opacity: .85; }
.lucid-selbar button.lucid-ic { padding: 6px; }
.lucid-selbar button.lucid-ic svg { opacity: 1; }
/* The action whose answer is open (user, 2026-12-22). */
.lucid-selbar button.on { background: var(--bar-hover); box-shadow: inset 0 0 0 1px var(--bar-edge, rgba(255,255,255,.12)); }
.lucid-selbar button.on svg { opacity: 1; }
.lucid-selbar[data-away] { visibility: hidden; }
mark.lucid-hl { --hl: 255, 226, 90; background: var(--hl-c, rgba(var(--hl), var(--hl-a, .55))); color: inherit; cursor: pointer; border-radius: 2px; }
.lucid-scroller[data-tone="dark"] mark.lucid-hl { background: var(--hl-c, rgba(var(--hl), var(--hl-a, .32))); }
/* Each highlighter color as tuned for the current theme (colors.ts highlightTints). */
[data-color="yellow"] { --hl-c: var(--hl-yellow); } [data-color="green"] { --hl-c: var(--hl-green); }
[data-color="blue"] { --hl-c: var(--hl-blue); } [data-color="pink"] { --hl-c: var(--hl-pink); } [data-color="purple"] { --hl-c: var(--hl-purple); }
.lucid-swatches { display: inline-flex; align-items: center; gap: 8px; padding: 0 8px 0 6px; margin-right: 2px; border-right: 1px solid rgba(255,255,255,.16); }
.lucid-bar-group { position: relative; display: inline-flex; flex-wrap: wrap; align-items: center; gap: 2px; }
.lucid-selbar .lucid-sw { width: 18px; height: 18px; padding: 0; border-radius: 50%; corner-shape: round; background: rgb(var(--c)); box-shadow: inset 0 0 0 1px rgba(0,0,0,.15); }
.lucid-selbar .lucid-sw:hover, .lucid-selbar .lucid-sw.on, .lucid-selbar .lucid-sw:focus-visible { background: rgb(var(--c)); } /* the chosen one too, not .on's tint */
.lucid-selbar .lucid-sw.on { box-shadow: 0 0 0 2px var(--bar), 0 0 0 4px #fff; }
mark.lucid-hl-note { border-bottom: 2px dotted currentColor; }
.lucid-acts { display: flex; flex-wrap: wrap; gap: 8px; margin: -8px 0 32px; }
.lucid-body > :first-child { margin-top: 0; }
.lucid-acts .lucid-act {
  display: inline-flex; align-items: center; gap: 7px; padding: 7px 14px 7px 11px; border-radius: 999px; corner-shape: round; cursor: pointer;
  border: 1px solid var(--ui-border); background: var(--ui-surface); color: var(--ui-fg); font: 600 13px/1 var(--ui-font);
  transition: background .15s ease, border-color .15s ease, color .15s ease;
}
.lucid-acts .lucid-act svg { width: 16px; height: 16px; }
.lucid-acts .lucid-act:hover { background: var(--ui-hover); }
.lucid-acts .lucid-act.on { background: var(--accent-soft); border-color: transparent; color: var(--accent); }
.lucid-acts[hidden], .lucid-aihint[hidden] { display: none !important; }
.lucid-aihint {
  display: flex; align-items: center; gap: 8px; margin: -8px 0 32px; padding: 8px 8px 8px 12px; border-radius: 16px; corner-shape: squircle;
  background: var(--accent-soft); color: var(--ui-fg); font: 500 13px/1.4 var(--ui-font);
  animation: lucid-hint-in .24s cubic-bezier(.22,.61,.36,1) both;
}
.lucid-acts:not([hidden]) + .lucid-aihint { margin-top: -20px; }
.lucid-aihint > svg { width: 16px; height: 16px; flex: none; color: var(--accent); }
.lucid-aihint > span { flex: 1; }
.lucid-aihint .lucid-x { width: 24px; height: 24px; flex: none; }
.lucid-aihint .lucid-x svg { width: 14px; height: 14px; }
@keyframes lucid-hint-in { from { opacity: 0; transform: translateY(3px); } }
.lucid-keypoints {
  margin: 0 0 32px; padding: 16px 18px 12px; border-radius: 20px; corner-shape: squircle; background: var(--ui-surface); color: var(--ui-fg);
  border: 1px solid var(--ui-border); box-shadow: 0 6px 24px rgba(15,23,42,.06); font: 15px/1.55 var(--ui-font);
}
.lucid-keypoints[hidden] { display: none; }
.lucid-kp-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.lucid-kp-head strong { font-size: 11px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; color: var(--accent); }
.lucid-kp-brief { margin: 0 0 8px; }
.lucid-keypoints ul { margin: 0; padding-left: 1.1em; }
.lucid-keypoints li { margin: 4px 0; }
.lucid-kp-point { all: unset; display: block; text-align: left; cursor: pointer; border-radius: 4px; }
.lucid-kp-point:hover, .lucid-kp-point:focus-visible { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
.lucid-kp-foot { margin: 10px 0 0; font-size: 12px; color: var(--ui-muted); }
.lucid-kp-redo { all: unset; cursor: pointer; color: var(--accent); font-weight: 600; }
.lucid-keypoints .lucid-muted { color: var(--ui-muted); margin: 0; }
/* The Reader View header's pill (dock.ts .dock.rail .player), floating (user, 2026-12-21): the same lavender,
   indigo icons, sizes and corners, whatever the system or reading theme. An edge and a soft shadow lift it off the page. */
.lucid-toast.lucid-player { --accent: #4f46e5; --ui-fg: #1e293b; color-scheme: light; color: var(--ui-fg); background: #e0e7ff;
  gap: 4px; height: 38px; padding: 4px; box-sizing: border-box; border-radius: 16px; corner-shape: squircle; border: 1px solid #c7d2fe; box-shadow: 0 4px 14px rgba(15,23,42,.16), 0 1px 3px rgba(15,23,42,.10); }
.lucid-player .lucid-pbtn {
  display: inline-flex; align-items: center; justify-content: center; flex: none; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 13px; corner-shape: squircle;
  background: transparent; color: var(--accent); cursor: pointer;
}
.lucid-player .lucid-pbtn svg { width: 18px; height: 18px; }
.lucid-player .lucid-pbtn[data-act="toggle"] svg { width: 22px; height: 22px; }
.lucid-player .lucid-pbtn:hover { background: rgba(79,70,229,.12); }
.lucid-player .lucid-pbtn[aria-expanded="true"] { background: rgba(79,70,229,.16); }
.lucid-player > button:not(.lucid-pbtn), .lucid-player > select { height: 28px; padding-top: 0; padding-bottom: 0; box-sizing: border-box; border-radius: 13px; corner-shape: squircle; color: var(--accent); }
.lucid-toast.lucid-player > select { font: 600 13px/1 var(--ui-font); background-color: transparent; }
.lucid-toast.lucid-player > select:hover { background-color: rgba(79,70,229,.12); }
/* Speed looks like the header's: just "1x". */
.lucid-toast.lucid-player > .lucid-speed { width: 44px; padding: 0; background-image: none; text-align: center; text-align-last: center; font-variant-numeric: tabular-nums; }
.lucid-player .lucid-ptext { padding: 0 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 300px; }
.lucid-player .lucid-ptext[hidden] { display: none; }
/* An error stays readable: it wraps instead of being cut off, with its next step after it. */
.lucid-player[data-error] .lucid-ptext { white-space: normal; max-width: 340px; line-height: 1.35; }
.lucid-toast.lucid-player .lucid-plink { all: unset; display: inline; cursor: pointer; font-weight: 600; color: #3730a3; text-decoration: underline; text-underline-offset: 2px; white-space: nowrap; }
.lucid-toast.lucid-player .lucid-plink:hover { background: none; color: #1e1b4b; }
.lucid-toast.lucid-player .lucid-plink:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; border-radius: 2px; }
.lucid-player .lucid-pvoice { max-width: 220px; margin-left: 4px; text-overflow: ellipsis; }
/* The word being read aloud. */
::highlight(lucid-sentence) { background-color: color-mix(in srgb, var(--accent) 18%, transparent); }
::highlight(lucid-word) { background-color: color-mix(in srgb, var(--accent) 30%, transparent); }

/* ---------- AI cards ---------- */
.lucid-explain-card {
  position: fixed; z-index: 5; max-height: 72vh; overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box; padding: 12px 16px 16px; border-radius: 16px;
  background: var(--ui-surface); color: var(--ui-fg); border: 1px solid var(--ui-border); box-shadow: var(--ui-shadow);
  font: 14px/1.55 var(--ui-font);
}
.lucid-explain-head { display: flex; justify-content: space-between; align-items: center; }
.lucid-explain-head strong { font-size: 11px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; color: var(--accent); }
.lucid-explain-quote {
  /* The passage being answered: a plain bar and muted text, no box. */
  margin: 0 0 12px; padding: 0 0 0 12px; border-radius: 0; background: none; color: var(--ui-muted);
  font-size: 13px; line-height: 1.5; border-left: 2px solid var(--ui-border);
}
.lucid-explain-text { overflow-wrap: anywhere; }
.lucid-explain-text p { margin: 0 0 8px; white-space: pre-wrap; }
.lucid-explain-text p:last-child, .lucid-explain-text ul:last-child { margin-bottom: 0; }
.lucid-ai-h { margin: 12px 0 4px; font-size: 12px; font-weight: 700; color: var(--ui-fg); }
.lucid-explain-text > .lucid-ai-h:first-child { margin-top: 0; }
.lucid-ai-list { margin: 0 0 8px; padding-left: 18px; }
.lucid-ai-list li { margin: 2px 0; }
.lucid-thread > * + * { margin-top: 10px; }
.lucid-original > div { max-height: 30vh; overflow-y: auto; color: var(--ui-fg); white-space: pre-wrap; }
.lucid-quote-label { display: block; font-size: 11px; font-weight: 600; color: var(--ui-muted); margin-bottom: 2px; }
.lucid-explain-head .lucid-lang { margin-left: auto; margin-right: 6px; max-width: 46%; padding: 3px 6px; font: 12px var(--ui-font); border-radius: 16px; corner-shape: squircle;
  border: 1px solid var(--ui-border); background: var(--ui-surface); color: var(--ui-fg); }
.lucid-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.lucid-chips[hidden] { display: none; }
.lucid-explain-card .lucid-chip { padding: 5px 10px; border-radius: 999px; corner-shape: round; font-size: 12.5px; background: var(--ui-soft); border: 1px solid var(--ui-border); }
.lucid-loading { display: inline-flex; align-items: center; gap: 8px; color: var(--ui-muted); }
/* Thinking shimmer (after beUI's): pale text with a darker band sweeping across it, 1.6s a pass.
   (User: the first version, muted to text color, was barely noticeable.) */
.lucid-shimmer {
  --sh-base: color-mix(in srgb, var(--ui-muted) 45%, var(--ui-surface));
  font-weight: 500; color: transparent; -webkit-background-clip: text; background-clip: text;
  background-image: linear-gradient(90deg, var(--sh-base) 0%, var(--sh-base) 35%, var(--ui-fg) 50%, var(--sh-base) 65%, var(--sh-base) 100%);
  background-size: 250% 100%; animation: lucid-shimmer 1.6s linear infinite;
}
@keyframes lucid-shimmer { from { background-position: 100% 0; } to { background-position: 0% 0; } }
@media (prefers-reduced-motion: reduce) { .lucid-shimmer { animation: none; color: var(--ui-muted); background: none; } }
:host([data-reduce-motion]) .lucid-shimmer { color: var(--ui-muted); background: none; }
/* Bouncing dots before "Thinking": loading.dev Bouncing dots (Jakub Krehel, MIT), as published:
   500ms ease-in-out alternate, staggered by a third. User's pick (2026-12-13), an exception to the no-bounce rule. */
/* Dots in Lucid's indigo at 70% (user, 2026-12-18), light and dark. */
.lucid-dots { display: inline-flex; align-items: center; gap: 3px; color: color-mix(in srgb, var(--accent, #4f46e5) 70%, transparent); }
.lucid-dots i { display: block; width: 4px; height: 4px; border-radius: 50%; corner-shape: round; background: currentColor; animation: lucid-bounce 500ms ease-in-out infinite alternate; }
.lucid-dots i:nth-child(1) { animation-delay: -500ms; }
.lucid-dots i:nth-child(2) { animation-delay: -333ms; }
.lucid-dots i:nth-child(3) { animation-delay: -167ms; }
@keyframes lucid-bounce { from { transform: translateY(28%); } to { transform: translateY(-72%); } }
@media (prefers-reduced-motion: reduce) { .lucid-dots i { animation: none; } }
.lucid-stopped { color: var(--ui-muted); font-size: 13px; }
.lucid-explain-card .lucid-retry { margin-left: 4px; }
.lucid-explain-card .lucid-ask-form { margin: 12px 0 0; position: sticky; bottom: -16px; padding-bottom: 2px; background: var(--ui-surface); }
/* Conversation cards: header and question box stay put; only the answer scrolls. */
.lucid-explain-card.lucid-chat-card { display: flex; flex-direction: column; overflow: hidden; }
.lucid-chat-card > .lucid-explain-head, .lucid-chat-card > .lucid-ask-form { flex: none; }
.lucid-chat-card > .lucid-ask-form { position: static; margin-top: 10px; padding-bottom: 0; }
.lucid-card-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; margin: 0 -16px; padding: 0 16px 2px; }
/* The toolbar turns into the card: the card fades in and glides 3px (see the panel transitions). */
.lucid-explain-card[data-side="above"] { transform-origin: bottom left; }
.lucid-explain-card .lucid-send { width: 34px; padding: 0 !important; font-size: 16px; font-weight: 700; }
.lucid-explain-card .lucid-ask-form[hidden] { display: none; }
.lucid-ai-status { margin: 10px 0 0; padding: 10px 12px; border-radius: 18px; corner-shape: squircle; border: 1px solid var(--ui-border); display: flex; flex-direction: column; gap: 3px; }
.lucid-ai-status p { margin: 0; }
.lucid-ai-confirm { display: flex; align-items: center; gap: 6px; margin: 10px 0 0; font-size: 12.5px; color: var(--ui-muted); transition: opacity .35s ease; }
.lucid-ai-confirm .lucid-ai-link { all: unset; cursor: pointer; padding: 0 !important; border: 0 !important; background: none !important; box-shadow: none !important; min-height: 0 !important; height: auto !important; font: 500 12.5px/1.4 var(--ui-font) !important; color: var(--accent) !important; }
.lucid-ai-confirm .lucid-ai-link:hover { text-decoration: underline; }
.lucid-ai-confirm.lucid-gone { opacity: 0; }
.lucid-ai-title { display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--ui-fg); }
.lucid-ai-sub { font-size: 13px; color: var(--ui-muted); padding-left: 24px; }
.lucid-ai-status .lucid-ai-link { all: unset; align-self: flex-start; margin: 2px 0 0 24px !important; padding: 0 !important; border: 0 !important; background: none !important; box-shadow: none !important; min-height: 0 !important; height: auto !important; font: 500 13px/1.4 var(--ui-font) !important; color: var(--accent) !important; cursor: pointer; }
.lucid-ai-status .lucid-ai-link:hover, .lucid-ai-status .lucid-ai-link:focus-visible { text-decoration: underline; }
.lucid-explain-card .lucid-link, .lucid-keypoints .lucid-link { padding: 0 !important; border: 0 !important; background: none !important; color: var(--accent); font: inherit; cursor: pointer; text-decoration: underline; }
@keyframes lucid-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .lucid-ico .spin { animation: none; } }
::highlight(lucid-active) { background-color: color-mix(in srgb, var(--accent) 22%, transparent); }
.lucid-muted { color: var(--ui-muted); }
.lucid-error { color: var(--err); }
/* Message types: green done, blue in progress or info, amber needs you, red failed.
   Always an icon and words too, never color alone. */
.lucid-tone-ok { --tone: var(--ok); } .lucid-tone-info { --tone: var(--info); }
.lucid-tone-warn { --tone: var(--warn); } .lucid-tone-err { --tone: var(--err); }
.lucid-ico { display: inline-flex; flex: none; color: var(--tone, var(--ui-muted)); }
.lucid-ico .spin { animation: lucid-spin 1s linear infinite; }
.lucid-ai-status, .lucid-msg { border-color: color-mix(in srgb, var(--tone) 30%, var(--ui-border)) !important; background: color-mix(in srgb, var(--tone) 7%, var(--ui-surface)); }
.lucid-msg { display: flex; align-items: flex-start; gap: 8px; flex-wrap: wrap; padding: 9px 12px; border-radius: 18px; corner-shape: squircle; border: 1px solid; font-size: 13.5px; line-height: 1.45; color: var(--ui-fg); }
.lucid-msg .lucid-ico { margin-top: 1px; }
.lucid-msg-text { flex: 1; min-width: 0; }
.lucid-msg-actions { flex-basis: 100%; padding-left: 24px; display: flex; gap: 12px; }
.lucid-msg .lucid-retry, .lucid-msg .lucid-link { all: unset; cursor: pointer; color: var(--accent) !important; font-weight: 600; font-size: 13px; padding: 0 !important; border: 0 !important; background: none !important; }
.lucid-msg .lucid-retry:hover, .lucid-msg .lucid-link:hover { text-decoration: underline; }
.lucid-ask-form { display: flex; gap: 8px; margin: 8px 0; }
.lucid-ask-input { flex: 1; min-width: 0; }
.lucid-ask-form button[type=submit], .lucid-note-save { background: var(--accent-fill, var(--accent)) !important; color: #fff !important; border-color: transparent !important; }
.lucid-ask-q { font-weight: 600; margin: 8px 0 6px; }
.lucid-answer-tools { display: flex; justify-content: flex-start; gap: 4px; margin: 4px 0 4px -6px; }
.lucid-atool { display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 13px; corner-shape: squircle; background: transparent; color: var(--ui-muted); cursor: pointer; transition: background .12s ease, color .12s ease; }
.lucid-atool svg { width: 16px; height: 16px; }
.lucid-atool:hover, .lucid-atool:focus-visible { background: var(--ui-hover); color: var(--ui-fg); outline: none; }
.lucid-atool.on, .lucid-atool.done { color: var(--accent); }
.lucid-note-input { width: 100%; box-sizing: border-box; margin-top: 8px; resize: vertical; }
.lucid-note-actions { display: flex; justify-content: flex-end; margin-top: 8px; }

/* Word anchors: wrapped once, styled only while on. */
.lucid-anchor { font-weight: inherit; }
.lucid-anchors-on .lucid-anchor { font-weight: 700; }


/* Corners are smooth (squircle) and softer everywhere, not just on the selection toolbar (user, 2026-12-26):
   16px on full-size buttons and fields, 13px on small ones, 20px on panels. A squircle looks tighter than a
   circle of the same radius; older browsers draw the plain round one. */
/* ---------- Clean Slate layer: shape, outlines and focus for all of Lucid's own UI ----------
   20px popovers, 16px controls, Clean Slate shadow-md, outline gray for inputs and off switches (3:1),
   selected states filled, solid 2px indigo focus ring. */
.lucid-panel, .lucid-ap-fly, .lucid-explain-card { border-radius: 20px; corner-shape: squircle; box-shadow: var(--ui-shadow); border: 1px solid var(--ui-border); font-family: var(--ui-font); }
.lucid-side-handle { border-radius: 13px; corner-shape: squircle; }
.lucid-selbar { border-radius: 12px; font-family: var(--ui-font); padding: 5px; }
.lucid-selbar button { border-radius: 12px; corner-shape: squircle; }
/* Smooth (squircle) corners where the browser can draw them (user, 2026-12-15). */
@supports (corner-shape: squircle) {
  .lucid-selbar { border-radius: 18px; corner-shape: squircle; }
  .lucid-selbar button { border-radius: 12px; corner-shape: squircle; }
}
.lucid-toast { border-radius: 16px; corner-shape: squircle; font-family: var(--ui-font); }
.lucid-toast button, .lucid-toast select { border-radius: 13px; corner-shape: squircle; }
.lucid-keypoints, .lucid-ai-status, .lucid-msg { border-radius: 16px; corner-shape: squircle; }
.lucid-ui-btn, .lucid-panel button:not(.lucid-x), .lucid-explain-card button:not(.lucid-x):not(.lucid-atool):not(.lucid-mic), .lucid-toast button { border-radius: 16px; corner-shape: squircle; }
.lucid-panel button.lucid-x, .lucid-x { border-radius: 13px; corner-shape: squircle; }
.lucid-input, .lucid-panel input[type=text], .lucid-ap-cust input[type=text], .lucid-panel select, .lucid-ask-input, .lucid-note-input,
.lucid-explain-head .lucid-lang { border-radius: 16px; corner-shape: squircle; border-color: var(--ui-outline, var(--ui-border)); }
.lucid-panel input[type=checkbox] { background: var(--ui-outline, var(--ui-border)); }
.lucid-panel input[type=checkbox]:checked { background: var(--accent); }
.lucid-choices { border-radius: 16px; corner-shape: squircle; }
.lucid-panel .lucid-choices button { border-radius: 13px; corner-shape: squircle; }
.lucid-panel .lucid-choices button.on, .lucid-panel .lucid-choices button[aria-pressed=true] { background: var(--ui-surface); color: var(--accent); font-weight: 600; box-shadow: 0 0 0 1px var(--ui-outline, var(--ui-border)); }
.lucid-map button { border-radius: 13px; corner-shape: squircle; }
.lucid-explain-card .lucid-chip { border-radius: 13px; corner-shape: squircle; }
.lucid-atool { border-radius: 13px; corner-shape: squircle; }
.lucid-panel :focus-visible, .lucid-ap-fly :focus-visible, .lucid-side :focus-visible, .lucid-explain-card :focus-visible,
.lucid-keypoints :focus-visible, .lucid-aihint :focus-visible,
.lucid-side-handle:focus-visible, .lucid-player :focus-visible, .lucid-toast :focus-visible { outline: 2px solid var(--accent) !important; outline-offset: 2px; }
.lucid-selbar :focus-visible { outline: 2px solid #a5b4fc !important; outline-offset: 1px; }

/* ---------- Theme trial 2 (user's tweakcn CSS: orange primary, Inter), shadcn component looks ----------
   Applied to the Appearance panel and its flyouts only (class .lucid-t2). Light values only. */
.lucid-t2 {
  --t2-bg: oklch(0.9383 0.0042 236.4993); --t2-fg: oklch(0.3211 0 0); --t2-popover: oklch(1 0 0);
  --t2-primary: oklch(0.6397 0.1720 36.4421); --t2-primary-fg: oklch(1 0 0);
  --t2-secondary: oklch(0.9670 0.0029 264.5419); --t2-secondary-fg: oklch(0.4461 0.0263 256.8018);
  --t2-muted: oklch(0.9846 0.0017 247.8389); --t2-muted-fg: oklch(0.5510 0.0234 264.3637);
  --t2-accent: oklch(0.9119 0.0222 243.8174); --t2-accent-fg: oklch(0.3791 0.1378 265.5222);
  --t2-border: oklch(0.9022 0.0052 247.8822); --t2-input: oklch(0.9700 0.0029 264.5420); --t2-ring: oklch(0.6397 0.1720 36.4421);
  --t2-radius: 1.125rem; --t2-radius-md: calc(var(--t2-radius) - 2px); --t2-radius-sm: calc(var(--t2-radius) - 4px);
  --t2-shadow-xs: 0 1px 3px 0 hsl(0 0% 0% / .05);
  --t2-shadow-md: 0 1px 3px 0 hsl(0 0% 0% / .10), 0 2px 4px -1px hsl(0 0% 0% / .10);
  --t2-focus: 0 0 0 3px color-mix(in oklch, var(--t2-ring) 50%, transparent);
  /* Lucid's own UI tokens, mapped onto the theme */
  --ui-surface: var(--t2-popover); --ui-fg: var(--t2-fg); --ui-muted: var(--t2-muted-fg); --ui-border: var(--t2-border);
  --ui-hover: var(--t2-accent); --ui-soft: var(--t2-muted); --accent: var(--t2-primary); --accent-soft: color-mix(in oklch, var(--t2-primary) 14%, transparent);
  --ui-shadow: var(--t2-shadow-md); --fg: var(--t2-fg); --muted: var(--t2-muted-fg);
  --ui-font: 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif;
  color-scheme: light;
}
/* Popover: bg-popover, border, rounded-md, shadow-md */
.lucid-panel.lucid-t2, .lucid-ap-fly.lucid-t2 { border: 1px solid var(--t2-border); border-radius: var(--t2-radius-md); corner-shape: squircle; box-shadow: var(--t2-shadow-md); font-family: var(--ui-font); letter-spacing: 0; }
.lucid-t2 .lucid-ap-head strong { font-size: 16px !important; font-weight: 600 !important; letter-spacing: -0.01em; }
.lucid-t2 .lucid-ap-section h3, .lucid-t2 .lucid-ap-cust h3 { font-weight: 600; font-size: 14px; }
.lucid-t2 .lucid-ap-sub { color: var(--t2-muted-fg); font-size: 13px; }
/* Ghost icon buttons (close, back): size-8 rounded-md, hover bg-accent */
.lucid-panel.lucid-t2 button.lucid-x, .lucid-panel.lucid-t2 button.lucid-ap-back { width: 32px; height: 32px; border-radius: var(--t2-radius-md); corner-shape: squircle; color: var(--t2-fg); }
.lucid-panel.lucid-t2 button.lucid-x:hover, .lucid-panel.lucid-t2 button.lucid-ap-back:hover { background: var(--t2-accent); color: var(--t2-accent-fg); }
/* Shadows vanish in Windows high contrast; it draws the see-through outline instead. */
.lucid-t2 button:focus-visible, .lucid-t2 input:focus-visible { outline: 2px solid transparent !important; outline-offset: 2px; box-shadow: var(--t2-focus) !important; }
/* Theme choices: the chosen one gets a primary ring and check */
.lucid-t2 .lucid-sw-dot { border-color: var(--t2-border); }
.lucid-t2 .lucid-theme-sw:hover .lucid-sw-dot { box-shadow: 0 0 0 3px var(--t2-accent); }
.lucid-t2 .lucid-theme-sw.on .lucid-sw-dot { box-shadow: 0 0 0 2px var(--t2-popover), 0 0 0 4px var(--t2-primary); }
.lucid-panel.lucid-t2 button.lucid-theme-sw { border-radius: var(--t2-radius-md); corner-shape: squircle; }
.lucid-panel.lucid-t2 button.lucid-theme-sw:focus-visible { box-shadow: none !important; }
.lucid-panel.lucid-t2 button.lucid-theme-sw:focus-visible .lucid-sw-dot { box-shadow: 0 0 0 2px var(--t2-popover), 0 0 0 5px color-mix(in oklch, var(--t2-ring) 50%, transparent); }
.lucid-t2 .lucid-sw-name { color: var(--t2-muted-fg); font-size: 12px; }
/* Menu rows (Font, Line height…): like menu items, hover bg-accent text-accent-foreground */
.lucid-panel.lucid-t2 .lucid-ap-row { border-radius: var(--t2-radius-sm); corner-shape: squircle; padding-left: 8px; padding-right: 8px; margin: 0 -8px; width: calc(100% + 16px); transition: background .15s, color .15s; }
.lucid-panel.lucid-t2 .lucid-ap-row + .lucid-ap-row { border-top: 0; }
.lucid-panel.lucid-t2 button.lucid-ap-row:hover, .lucid-panel.lucid-t2 .lucid-ap-row.open { background: var(--t2-accent); }
.lucid-panel.lucid-t2 button.lucid-ap-row:hover .lucid-ap-label, .lucid-panel.lucid-t2 button.lucid-ap-row:hover .lucid-ap-chev, .lucid-panel.lucid-t2 .lucid-ap-row.open .lucid-ap-label { color: var(--t2-accent-fg); }
.lucid-panel.lucid-t2 .lucid-ap-row.open { margin: 0 -8px; padding-left: 8px; padding-right: 8px; width: calc(100% + 16px); }
.lucid-panel.lucid-t2 button.lucid-ap-row:focus-visible { border-radius: var(--t2-radius-sm); corner-shape: squircle; }
.lucid-t2 .lucid-ap-value { color: var(--t2-muted-fg); }
/* Text size: outline icon buttons (size-9 rounded-md border bg-background shadow-xs) and an outline Reset */
.lucid-panel.lucid-t2 .lucid-stepper { gap: 6px; }
.lucid-panel.lucid-t2 button.lucid-step, .lucid-panel.lucid-t2 button.lucid-reset { height: 36px; border: 1px solid var(--t2-border); border-radius: var(--t2-radius-md); corner-shape: squircle; background: var(--t2-bg); color: var(--t2-fg); box-shadow: var(--t2-shadow-xs); transition: background .15s, color .15s, box-shadow .15s; }
.lucid-panel.lucid-t2 button.lucid-step { width: 36px; font-size: 18px; }
.lucid-panel.lucid-t2 button.lucid-reset { padding: 0 16px; font: 500 14px/1 var(--ui-font); }
.lucid-panel.lucid-appearance.lucid-t2 button.lucid-reset-all { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; margin: 0; }
.lucid-reset-all svg { width: 16px; height: 16px; }
.lucid-panel.lucid-t2 button.lucid-step:hover:not(:disabled), .lucid-panel.lucid-t2 button.lucid-reset:hover:not(:disabled) { background: var(--t2-accent); color: var(--t2-accent-fg); }
.lucid-panel.lucid-t2 button.lucid-step:disabled, .lucid-panel.lucid-t2 button.lucid-reset:disabled { opacity: .5; background: var(--t2-bg); }
/* Flyout lists: dropdown menu items, rounded-sm, hover/focus bg-accent */
.lucid-ap-fly.lucid-t2 { padding: 4px; }
.lucid-ap-fly.lucid-t2 button.lucid-ap-choice { min-height: 36px; padding: 6px 8px; border-radius: var(--t2-radius-sm); corner-shape: squircle; font-size: 14px; }
.lucid-ap-fly.lucid-t2 button.lucid-ap-choice:hover, .lucid-ap-fly.lucid-t2 button.lucid-ap-choice:focus-visible { background: var(--t2-accent); color: var(--t2-accent-fg); box-shadow: none !important; }
.lucid-ap-fly.lucid-t2 button.lucid-ap-choice:focus-visible { outline: 2px solid color-mix(in oklch, var(--t2-ring) 50%, transparent) !important; outline-offset: -2px; }
/* Custom colors: swatches, Pick (outline button), Input, Save (default button), link buttons */
.lucid-t2 .lucid-ap-cfield { border-bottom-color: var(--t2-border); }
.lucid-t2 .lucid-cs { border-radius: 10px; corner-shape: squircle; border-color: var(--t2-border); }
.lucid-t2 .lucid-cs.on { outline: 2px solid var(--t2-primary); outline-offset: 2px; }
.lucid-t2 button.lucid-cs-pick, .lucid-panel.lucid-t2 .lucid-ap-cust button.lucid-cs-pick { border: 1px solid var(--t2-border) !important; border-radius: var(--t2-radius-sm); corner-shape: squircle; background: var(--t2-bg); color: var(--t2-fg); box-shadow: var(--t2-shadow-xs); font: 500 12.5px/1 var(--ui-font); }
.lucid-t2 button.lucid-cs-pick:hover { background: var(--t2-accent); color: var(--t2-accent-fg); transform: none; }
.lucid-t2 .lucid-ap-color input[type=color] { height: 36px; border: 1px solid var(--t2-border); border-radius: var(--t2-radius-md); corner-shape: squircle; box-shadow: var(--t2-shadow-xs); background: transparent; }
.lucid-t2 input[type=text], .lucid-t2 .lucid-input { height: 36px; padding: 4px 12px; border: 1px solid var(--t2-border); border-radius: var(--t2-radius-md); corner-shape: squircle; background: transparent; box-shadow: var(--t2-shadow-xs); font-size: 14px; color: var(--t2-fg); }
.lucid-t2 input[type=text]::placeholder { color: var(--t2-muted-fg); }
.lucid-t2 input[type=text]:focus, .lucid-t2 .lucid-input:focus { border-color: var(--t2-ring); box-shadow: var(--t2-focus); }
.lucid-t2 .lucid-ap-cust .lucid-ap-color input.lucid-hex, .lucid-panel.lucid-t2 .lucid-ap-color input.lucid-hex { font-family: 'JetBrains Mono', ui-monospace, Menlo, monospace; padding: 4px 10px; }
.lucid-t2 .lucid-ap-save .lucid-save, .lucid-t2 .lucid-save { height: 36px; padding: 0 16px; border-radius: var(--t2-radius-md); corner-shape: squircle; background: var(--t2-primary); color: var(--t2-primary-fg); font: 500 14px/1 var(--ui-font); box-shadow: var(--t2-shadow-xs); border: 0; }
.lucid-t2 .lucid-save:hover { background: color-mix(in oklch, var(--t2-primary) 90%, transparent); }
.lucid-t2 .lucid-link, .lucid-panel.lucid-t2 .lucid-ap-cust button.lucid-link { color: var(--t2-primary); text-decoration: none; font-weight: 500; }
.lucid-t2 .lucid-link:hover { text-decoration: underline; text-underline-offset: 4px; }
.lucid-t2 .lucid-msg { border-radius: var(--t2-radius-md); corner-shape: squircle; }

/* ---------- Clean Slate (user's tweakcn theme: slate grays, indigo, Inter, 0.5rem radius) ----------
   On the shared component styles above (.lucid-t2). WCAG AA fixes: indigo #4f46e5 for text and fills
   (the theme's #6366f1 is 4.47:1 with white), input outlines >= 3:1, selected states filled,
   solid 2px focus ring. Dark values follow the system's dark setting (user, 2026-12-16). */
.lucid-t2.lucid-slate {
  --t2-bg: oklch(0.9842 0.0034 247.8575); --t2-fg: oklch(0.2795 0.0368 260.0310); --t2-popover: oklch(1 0 0);
  --t2-primary: oklch(0.5106 0.2301 276.9656); --t2-primary-fg: oklch(1 0 0);
  --t2-secondary: oklch(0.9276 0.0058 264.5313); --t2-secondary-fg: oklch(0.3729 0.0306 259.7328);
  --t2-muted: oklch(0.9670 0.0029 264.5419); --t2-muted-fg: oklch(0.5510 0.0234 264.3637);
  --t2-accent: oklch(0.9299 0.0334 272.7879); --t2-accent-fg: oklch(0.3729 0.0306 259.7328);
  --t2-border: oklch(0.8717 0.0093 258.3382); --t2-input: oklch(0.62 0.02 260); --t2-ring: oklch(0.5106 0.2301 276.9656);
  --t2-text-primary: oklch(0.5106 0.2301 276.9656);
  --t2-radius-md: 6px; --t2-radius-sm: 4px;
  --t2-shadow-xs: 0 1px 2px hsl(0 0% 0% / .05);
  --t2-shadow-md: 0 4px 8px -1px hsl(0 0% 0% / .10), 0 2px 4px -2px hsl(0 0% 0% / .10);
  --t2-focus: 0 0 0 2px var(--t2-popover), 0 0 0 4px var(--t2-ring);
  --ui-font: 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif;
}
.lucid-panel.lucid-t2.lucid-slate, .lucid-ap-fly.lucid-t2.lucid-slate { border-radius: 20px; corner-shape: squircle; }
.lucid-slate .lucid-ap-head { background: var(--t2-popover); }
.lucid-slate .lucid-cs { border-color: color-mix(in oklch, var(--t2-fg) 22%, transparent); }
.lucid-slate input[type=text], .lucid-slate .lucid-input, .lucid-slate select, .lucid-slate .lucid-ap-color input[type=color] { border-color: var(--t2-input); }
.lucid-slate .lucid-link, .lucid-panel.lucid-slate .lucid-ap-cust button.lucid-link { color: var(--t2-text-primary); }
.lucid-panel.lucid-t2.lucid-slate button.lucid-theme-sw:focus-visible .lucid-sw-dot { box-shadow: 0 0 0 2px var(--t2-popover), 0 0 0 4px var(--t2-ring); }
.lucid-ap-fly.lucid-t2.lucid-slate button.lucid-ap-choice:focus-visible { outline: 2px solid var(--t2-ring) !important; outline-offset: -2px; }
.lucid-ap-fly.lucid-t2.lucid-slate button.lucid-ap-choice.on, .lucid-ap-fly.lucid-t2.lucid-slate button.lucid-ap-choice[aria-checked=true] { color: var(--t2-text-primary); font-weight: 600; }
@media (prefers-color-scheme: dark) { .lucid-t2.lucid-slate {
  --t2-bg: oklch(0.2077 0.0398 265.7549); --t2-fg: oklch(0.9288 0.0126 255.5078); --t2-popover: oklch(0.2795 0.0368 260.0310);
  --t2-primary: oklch(0.6801 0.1583 276.9349); --t2-primary-fg: oklch(0.2077 0.0398 265.7549);
  --t2-secondary: oklch(0.3351 0.0331 260.9120); --t2-secondary-fg: oklch(0.8717 0.0093 258.3382);
  --t2-muted: oklch(0.2427 0.0381 259.9437); --t2-muted-fg: oklch(0.7137 0.0192 261.3246);
  --t2-accent: oklch(0.3729 0.0306 259.7328); --t2-accent-fg: oklch(0.9288 0.0126 255.5078);
  --t2-border: oklch(0.4461 0.0263 256.8018); --t2-input: oklch(0.60 0.025 257); --t2-ring: oklch(0.6801 0.1583 276.9349);
  --t2-text-primary: oklch(0.6801 0.1583 276.9349);
  --t2-shadow-md: 0 4px 8px -1px hsl(0 0% 0% / .35), 0 2px 4px -2px hsl(0 0% 0% / .35);
  --ui-surface: var(--t2-popover); --ui-soft: var(--t2-muted); --ui-hover: var(--t2-accent);
  color-scheme: dark;
} }
@media (prefers-color-scheme: dark) { .lucid-slate .lucid-ap-icon, .lucid-slate .lucid-ap-fly-icon { color: var(--t2-fg); } }

/* ---------- Custom colors: a row per color, its picker and suggestions ---------- */
.lucid-ap-cust .lucid-ap-colors { display: grid; gap: 8px; padding: 0; }
.lucid-crow { display: grid; grid-template-columns: 1fr 132px; align-items: center; gap: 12px; }
.lucid-crow > label { font: 500 14px/1.3 var(--ui-font); color: var(--ui-fg); }
.lucid-cfield { display: flex; align-items: center; height: 32px; box-sizing: border-box; padding: 0 8px 0 7px; gap: 8px;
  border-radius: 13px; corner-shape: squircle; background: color-mix(in srgb, var(--ui-fg) 6%, var(--ui-surface)); transition: box-shadow .15s ease, background .15s ease; }
.lucid-cfield:hover { background: color-mix(in srgb, var(--ui-fg) 9%, var(--ui-surface)); }
.lucid-cfield:focus-within, .lucid-crow.open .lucid-cfield { box-shadow: inset 0 0 0 1px var(--accent); background: var(--ui-surface); }
.lucid-cfield:focus-within { outline: 2px solid transparent; }
.lucid-panel .lucid-ap-cust button.lucid-cchip, .lucid-ap-cust button.lucid-cchip { all: unset; flex: none; box-sizing: border-box; width: 18px; height: 18px; border-radius: 4px; cursor: pointer;
  background: var(--c); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ui-fg) 18%, transparent); transition: box-shadow .15s ease; }
.lucid-ap-cust button.lucid-cchip:hover { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ui-fg) 35%, transparent); }
.lucid-ap-cust button.lucid-cchip:focus-visible { outline: 2px solid var(--accent) !important; outline-offset: 2px; }
.lucid-panel .lucid-ap-cust .lucid-cfield input.lucid-hex, .lucid-ap-cust .lucid-cfield input.lucid-hex {
  all: unset; flex: 1; min-width: 0; height: 30px; padding: 0; font: 400 13px/1 var(--ui-font); font-variant-numeric: tabular-nums; letter-spacing: .02em; color: var(--ui-fg); text-transform: uppercase; }
.lucid-ap-cust .lucid-cfield input.lucid-hex:focus, .lucid-ap-cust .lucid-cfield input.lucid-hex:focus-visible { box-shadow: none !important; outline: none !important; border: 0 !important; }
.lucid-ap-cust .lucid-cfield:has(input.lucid-hex.bad) { box-shadow: inset 0 0 0 1px var(--err); }
.lucid-cpop { margin: 0 0 4px; padding: 12px; border-radius: 16px; corner-shape: squircle; border: 1px solid var(--ui-border); background: var(--ui-surface); box-shadow: var(--ui-shadow);
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.lucid-sv { position: relative; height: 140px; border-radius: 13px; corner-shape: squircle; cursor: crosshair; touch-action: none;
  background: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(var(--h, 0) 100% 50%)); box-shadow: inset 0 0 0 1px rgba(0,0,0,.08); }
.lucid-sv:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.lucid-sv-thumb { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; corner-shape: round; box-sizing: border-box; border: 2px solid #fff;
  box-shadow: 0 0 0 1px rgba(0,0,0,.35), 0 1px 3px rgba(0,0,0,.3); pointer-events: none; }
.lucid-sv.glide .lucid-sv-thumb { transition: left .2s cubic-bezier(.22,.61,.36,1), top .2s cubic-bezier(.22,.61,.36,1); }
.lucid-ap-cust input.lucid-hue { -webkit-appearance: none; appearance: none; width: 100%; height: 12px; margin: 0; border-radius: 999px; corner-shape: round; cursor: pointer; border: 0; padding: 0;
  background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00); box-shadow: inset 0 0 0 1px rgba(0,0,0,.08); }
.lucid-ap-cust input.lucid-hue::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; border-radius: 50%; corner-shape: round; border: 2px solid #fff;
  background: hsl(var(--h, 0) 100% 50%); box-shadow: 0 0 0 1px rgba(0,0,0,.35), 0 1px 3px rgba(0,0,0,.3); }
.lucid-ap-cust input.lucid-hue:focus-visible { outline: 2px solid var(--accent) !important; outline-offset: 3px; box-shadow: inset 0 0 0 1px rgba(0,0,0,.08) !important; }
.lucid-cpop-head { display: flex; justify-content: flex-end; margin: -6px -6px -6px 0; }
.lucid-panel .lucid-ap-cust button.lucid-cpop-x, .lucid-ap-cust button.lucid-cpop-x { all: unset; box-sizing: border-box; width: 24px; height: 24px; display: grid; place-items: center; border-radius: 13px; corner-shape: squircle; cursor: pointer; color: var(--ui-muted); transition: background .15s ease, color .15s ease; }
.lucid-ap-cust button.lucid-cpop-x:hover { background: var(--ui-hover); color: var(--ui-fg); }
.lucid-ap-cust button.lucid-cpop-x:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.lucid-ap-cust button.lucid-cpop-x svg { width: 16px; height: 16px; }
.lucid-cpop-sugg { display: grid; gap: 8px; padding-top: 12px; border-top: 1px solid var(--ui-border); }
.lucid-cpop .lucid-cs-row { display: grid; grid-template-columns: repeat(8, 1fr); gap: 6px; }
.lucid-panel .lucid-ap-cust .lucid-cpop button.lucid-cs, .lucid-ap-cust .lucid-cpop button.lucid-cs { width: 100%; height: auto; aspect-ratio: 1; padding: 0; border-radius: 50%; corner-shape: round !important;
  border: 0; outline: none; display: grid; place-items: center; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ui-fg) 22%, transparent); }
.lucid-ap-cust .lucid-cpop button.lucid-cs svg { width: 14px; height: 14px; }
.lucid-ap-cust .lucid-cpop button.lucid-cs:hover { transform: none; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ui-fg) 22%, transparent), 0 0 0 2px var(--ui-surface), 0 0 0 3px var(--ui-outline, #7f8793); }
.lucid-ap-cust .lucid-cpop button.lucid-cs.on { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ui-fg) 22%, transparent), 0 0 0 2px var(--ui-surface), 0 0 0 4px var(--accent) !important; }
.lucid-ap-cust .lucid-cpop button.lucid-cs:focus-visible { outline: 2px solid var(--accent) !important; outline-offset: 3px; }
.lucid-ap-cust .lucid-ap-verdict { margin-top: 2px; }
.lucid-ap-cust > .lucid-ap-sub { margin: 10px 0; }
.lucid-ap-cust .lucid-ap-save { margin-top: 12px; }
@media (prefers-color-scheme: dark) { .lucid-slate .lucid-ap-cust { --ui-outline: #77818f; } }

/* Phosphor icons inside close and send buttons */
.lucid-x, .lucid-send, .lucid-resume-x { display: inline-grid !important; place-items: center; }
.lucid-x svg { width: 18px; height: 18px; }
.lucid-send svg, .lucid-resume-x svg { width: 16px; height: 16px; }
/* ---------- Spacing system: one scale (4 / 8 / 12 / 16 / 24) for every Lucid panel ----------
   Head 52px (16px left inset, 32px ×, hairline under). Body insets 16px on both sides.
   Sections 16px above, 8px below; section titles 4px above their rows, 12px above a grid of swatches
   (user, 2026-12-21: the color theme title sat on top of its swatches). Rows 44px in panels,
   36px in lists. 12px between an icon and its label, 8px between buttons in a row. Every panel ends with at least 12px. */
.lucid-panel .lucid-ap-head, .lucid-ap-head { min-height: 52px; box-sizing: border-box; gap: 8px; padding: 10px 10px 10px 16px; }
.lucid-ap-section { padding: 16px 16px 8px; }
.lucid-ap-section.lucid-ap-type { padding-top: 8px; }
.lucid-panel.lucid-appearance { padding: 0 0 8px; }
.lucid-ap-section h3 { margin: 0 0 4px; }
.lucid-ap-section h3 + .lucid-themes-grid { margin: 12px 0 8px; row-gap: 12px; }
.lucid-ap-section h3.lucid-ap-h-icon { display: flex; align-items: center; gap: 12px; }
/* Auto's swatch is half Light, half Dark; its A flips to stay readable on both halves. */
.lucid-sw-auto .lucid-sw-a { color: #fff; mix-blend-mode: difference; }
.lucid-panel.lucid-t2 .lucid-stepper { gap: 8px; }
.lucid-panel.lucid-appearance .lucid-ap-size button.lucid-reset { margin-left: -4px; }
.lucid-panel.lucid-appearance .lucid-ap-row { min-height: 44px; padding-top: 4px; padding-bottom: 4px; gap: 12px; }
/* Rows with a subtext (user, 2026-12-16: they looked cramped): the same 12px above and below the text as a
   one-line row has, and the icon lines up with the title, not the middle of both lines. The switch stays centered. */
.lucid-panel.lucid-appearance .lucid-ap-row.lucid-rs-two { padding-top: 10px; padding-bottom: 10px; align-items: flex-start; }
.lucid-panel.lucid-appearance .lucid-rs-two .lucid-ap-icon { height: 18px; }
.lucid-panel.lucid-appearance .lucid-rs-two > input { align-self: center; }
/* Short lists beside a panel (font, line height, voices): 4px frame, 36px items. */
.lucid-ap-fly.lucid-t2, .lucid-ap-fly { padding: 4px; }
.lucid-ap-fly.lucid-t2 button.lucid-ap-choice { min-height: 36px; padding: 8px; gap: 12px; }
.lucid-ap-cust .lucid-ap-colors { gap: 8px; }
.lucid-crow { grid-template-columns: 88px minmax(0, 1fr); gap: 12px; }
.lucid-crow > .lucid-cpop-wrap, .lucid-ap-colors > .lucid-cpop-wrap { grid-column: 1 / -1; }
.lucid-cfield { height: 36px; padding: 0 12px 0 8px; }
.lucid-cpop { margin: 0; padding: 12px; gap: 12px; }
.lucid-ap-cust .lucid-ap-verdict { margin-top: 16px; }
.lucid-ap-cust > .lucid-ap-sub { margin: 12px 0 0; }
.lucid-ap-cust .lucid-ap-save { margin-top: 16px; gap: 8px; }
.lucid-ap-cust .lucid-link { margin-top: 12px; }
/* Custom (user, 2026-12-24): opens under the themes, on the panel itself. A row per color: name, code, swatch. */
.lucid-ap-cust { padding: 8px 0; }
.lucid-ap-cust[hidden] { display: none; }
.lucid-ap-cust .lucid-ap-colors { gap: 4px; }
.lucid-crow { grid-template-columns: minmax(0, 1fr) auto; min-height: 44px; }
.lucid-ap-cust .lucid-cfield, .lucid-ap-cust .lucid-cfield:hover, .lucid-ap-cust .lucid-crow.open .lucid-cfield { width: 148px; height: 44px; padding: 0; gap: 12px; background: none; box-shadow: none; }
.lucid-panel .lucid-ap-cust .lucid-cfield input.lucid-hex, .lucid-ap-cust .lucid-cfield input.lucid-hex { height: 32px; padding: 0 8px; box-sizing: border-box; text-align: right; border-radius: 13px; corner-shape: squircle; color: var(--ui-muted); transition: background .15s ease, color .15s ease; }
.lucid-panel .lucid-ap-cust .lucid-cfield input.lucid-hex:hover { background: var(--ui-hover); color: var(--ui-fg); }
.lucid-panel .lucid-ap-cust .lucid-cfield input.lucid-hex:focus, .lucid-panel .lucid-ap-cust .lucid-cfield input.lucid-hex:focus-visible { box-shadow: inset 0 0 0 2px var(--accent) !important; background: none; color: var(--ui-fg); }
.lucid-panel .lucid-ap-cust .lucid-cfield input.lucid-hex.bad { box-shadow: inset 0 0 0 2px var(--err) !important; }
.lucid-panel .lucid-ap-cust button.lucid-cchip, .lucid-ap-cust button.lucid-cchip { width: 48px; height: 32px; border-radius: 16px; corner-shape: squircle; border: 1px solid var(--t2-input, var(--ui-border)); padding: 3px; background: var(--c) content-box; box-shadow: none; transition: border-color .15s ease; }
.lucid-panel .lucid-ap-cust button.lucid-cchip:hover, .lucid-panel .lucid-ap-cust button.lucid-cchip.open { border-color: var(--accent); box-shadow: none; }
.lucid-ap-cust .lucid-ap-verdict { margin-top: 8px; display: grid; gap: 4px; }
.lucid-ap-verdict p { display: flex; gap: 8px; margin: 0; font: 400 13px/1.45 var(--ui-font); color: var(--ui-fg); }
.lucid-ap-verdict .lucid-ico { flex: none; margin-top: 1px; color: var(--tone); }
/* Custom before it has colors of its own. */
.lucid-sw-dot.lucid-sw-new { background: conic-gradient(#fecaca, #fde68a, #bbf7d0, #bfdbfe, #ddd6fe, #fecaca) !important; color: #1f1f1f !important; }
.lucid-msg { padding: 8px 12px; gap: 8px; }
/* AI and note cards: 16px all round, 12px between blocks. */
.lucid-explain-card { padding: 12px 16px 16px; }
.lucid-explain-head { min-height: 32px; gap: 8px; margin-bottom: 8px; }
.lucid-chips { gap: 8px; margin-top: 12px; }
.lucid-chat-card > .lucid-ask-form, .lucid-explain-card .lucid-ask-form { margin-top: 12px; }
/* Outline & highlights panel: 12px frame, 8px under the tabs. */
/* Scrolling panels keep their width, so nothing inside them resizes when they start to scroll
   (opening the color picker, a long answer). Flyouts, lists and card bodies reserve a thin
   scrollbar's gutter on both sides from the start, keeping left and right insets equal (their own
   side padding is trimmed to match). Panels whose dividers run edge to edge (Appearance, Reading
   settings) scroll with the wheel, keys or touch and show no scrollbar. */
.lucid-card-body, .lucid-explain-card:not(.lucid-chat-card), .lucid-original > div {
  scrollbar-gutter: stable both-edges; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--ui-fg) 25%, transparent) transparent;
}
.lucid-panel { scrollbar-width: none; }
.lucid-card-body { padding-left: 6px; padding-right: 6px; }
.lucid-explain-card:not(.lucid-chat-card) { padding-left: 6px; padding-right: 6px; }
/* Dropdowns: appearance off, equal text and caret insets, Lucid chevron (shared/chevron.ts). */
.lucid-explain-head .lucid-lang { appearance: none; -webkit-appearance: none; height: 28px; box-sizing: border-box; padding: 0 28px 0 8px; border-radius: 13px; corner-shape: squircle;
  font: 500 12px/1 var(--ui-font); cursor: pointer; text-overflow: ellipsis; white-space: nowrap; overflow: hidden;
  background: var(--ui-surface) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'%3E%3Cpath d='M18 9c0 0-4.42 6-6 6s-6-6-6-6' stroke='%235d6573' stroke-width='3.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") no-repeat right 8px center / 12px 12px; }
.lucid-toast select { appearance: none; -webkit-appearance: none; padding-right: 26px; background: transparent url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'%3E%3Cpath d='M18 9c0 0-4.42 6-6 6s-6-6-6-6' stroke='%234f46e5' stroke-width='3.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") no-repeat right 8px center / 12px 12px; }
/* One chevron everywhere (shared/chevron.ts): drawn at 12px so its 1.5px stroke matches Settings' fold arrow. */
svg.lucid-chev-svg { width: 12px !important; height: 12px !important; }
/* ---------- AI answer card polish (2026-12-11, user: "less like AI slop") ----------
   Clean Slate on the shared panel scale: a 48px head with the action's icon and a 14/600 title over a
   hairline, body 14/1.6, the passage as a plain bar, quiet outline chips, 36px composer. */
.lucid-explain-card { border-radius: 20px; corner-shape: squircle; font: 400 14px/1.6 var(--ui-font); }
.lucid-chat-card { padding: 0 16px 16px; }
.lucid-explain-head .lucid-card-icon { display: grid; place-items: center; flex: none; color: var(--ui-muted); }
.lucid-explain-head .lucid-card-icon svg { width: 18px; height: 18px; }
.lucid-explain-head strong { flex: 1; font-size: 14px; font-weight: 600; letter-spacing: 0; text-transform: none; color: var(--ui-fg); }
.lucid-chat-card > .lucid-explain-head { min-height: 48px; box-sizing: border-box; margin: 0 -16px 12px; padding: 8px 8px 8px 16px; gap: 8px; border-bottom: 1px solid var(--line); }
.lucid-explain-text { color: var(--ui-fg); }
.lucid-thread > * + * { margin-top: 8px; }
.lucid-ask-q { margin: 16px 0 4px; font-weight: 600; color: var(--ui-fg); }
.lucid-thread > .lucid-ask-q:first-child { margin-top: 0; }
.lucid-chips { gap: 8px; margin-top: 12px; }
.lucid-explain-card .lucid-chip { height: 28px; padding: 0 10px; border-radius: 13px; corner-shape: squircle; font: 500 13px/1 var(--ui-font); color: var(--ui-fg); background: transparent; border: 1px solid var(--ui-border); }
.lucid-explain-card .lucid-chip:hover { background: var(--ui-hover); }
/* One box holds the question, the microphone and Send or Stop (user, 2026-12-26). The text ends before the buttons. */
.lucid-chat-card > .lucid-ask-form { margin-top: 12px; gap: 4px; align-items: center; box-sizing: border-box; height: 44px; padding: 0 5px 0 14px; border: 1px solid var(--ui-outline, var(--ui-border)); border-radius: 18px; corner-shape: squircle; background: var(--ui-surface); cursor: text; transition: border-color .15s ease, box-shadow .15s ease; }
.lucid-chat-card > .lucid-ask-form:has(.lucid-ask-input:focus), .lucid-chat-card > .lucid-ask-form:has(.lucid-mic[aria-pressed="true"]) { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
.lucid-explain-card .lucid-ask-input, .lucid-explain-card .lucid-ask-input:focus { height: 100%; box-sizing: border-box; margin: 0 4px 0 0; padding: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none; font-size: 14px; text-overflow: ellipsis; }
.lucid-explain-card .lucid-ask-input:focus-visible { outline: none !important; } /* the box around it shows the focus */
.lucid-explain-card .lucid-send { width: 32px; height: 32px; flex: none; border-radius: 13px !important; corner-shape: squircle; }
/* The microphone: a plain icon, left out of the cards' general button style (its padding pushed the icon off center). While it listens it is Stop on a tint of the accent, with a slow pulse. */
.lucid-explain-card button.lucid-mic { all: unset; box-sizing: border-box; position: relative; flex: none; width: 32px; height: 32px; display: grid; place-items: center; border-radius: 13px; corner-shape: squircle; color: var(--ui-muted); cursor: pointer; transition: background-color .15s ease, color .15s ease; }
.lucid-explain-card button.lucid-mic:hover { background: var(--ui-hover); color: var(--ui-fg); }
.lucid-mic[aria-pressed="false"] svg { transform: translateX(.4px); } /* the drawing sits a little left in its square */
.lucid-explain-card button.lucid-mic[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); }
.lucid-mic[aria-pressed="true"]::after { content: ""; position: absolute; inset: 0; border-radius: inherit; corner-shape: inherit; border: 2px solid var(--accent); pointer-events: none; animation: lucid-mic 1.4s ease-out infinite; }
@keyframes lucid-mic { from { opacity: .7; } to { opacity: 0; transform: scale(1.25); } }
@media (prefers-reduced-motion: reduce) { .lucid-mic[aria-pressed="true"]::after { animation: none; content: none; } }
.lucid-voice-note { flex: none; margin: 8px 0 0; font-size: 13px; line-height: 18px; color: var(--ui-muted); }
.lucid-voice-note[hidden] { display: none; }
.lucid-explain-card .lucid-send[data-state="stop"] { background: var(--ui-fg) !important; }
.lucid-answer-tools { margin: 4px 0 0 -6px; } /* left, icons' glyphs line up with the text (user) */
`;
