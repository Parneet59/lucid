import { NO_ARTICLE, showNotice } from './undo';
import { voiceMenuButton } from './voicemenu';
import { BIG_CURSOR_CSS } from './bigcursor';
import { colorPicker, COLORPICK_CSS } from '../shared/colorpick';
import { GUIDE_LABELS, guideHint, guideRows, heightKey, widthKey, widthText, type GuideRow } from '../shared/guidespec';
import { showRow } from '../shared/rowmotion';
import { ph } from '../shared/hugeicons';
import { h, iconNode } from './dom';
import { markSvg } from '../shared/mark';
import { MOTION_CSS, scrollBehavior, watchMotion, reducedMotion } from './motion';
import { onPopupOpened, onUiChange, popupOpened } from './events';
import { ICONS } from './icons';
import { TONE_ICONS } from '../shared/tone';
import { extractArticle } from './extract';
import { keyText, type ReaderKey } from '../shared/readerkeys';
import { closeReaderSide, openReaderPanel, readerPanelTab, printReader, toggleRemoving, isFullScreen, toggleFullScreen, highlightCount, isHighlightsOpen, toggleHighlights, applyPreset, closeOverlay, listenSkip, listenRestart, currentPresetId, currentTypography, isOpen, lineLength, readerPalette, readingColumn, setHeaderSpace, isSideOpen, isTypographyOpen, listenState, openOverlay, setListenRate, toggleListen, toggleSide, toggleTypography, tweakTypography } from './overlay';
import { guideDim, isRulerOn, onGuideDim, raiseRuler, setRuler } from './ruler';
import { isPagePanelOpen, togglePagePanel } from './pagepanel';
import { pageListenState, toggleListenOnPage } from './pagetools';
import { COMFY_LINE, DEFAULT_DOCK, DOCK_EXPANDED_KEY, LIMITS, PAGE_WIDTHS, THEMES, TINTS, loadSettings, onSettingsChanged, presetForHost, RULER_LIMITS, guideRgb, isHex, updateSettings, type DockToolId, type RulerSettings, type Settings, type Theme } from '../shared/settings';
import { loadVoiceSettings, RATES, saveVoiceSettings } from '../shared/voices';
import { autoUpdate, computePosition, flip, offset, shift, size, type Placement } from '@floating-ui/dom';
import { radioGroup, slider, switchRow, SLATE_GUIDE_CSS, ZAG_CSS, type Control } from './zag';
import { toolbarTones, type ThemeColors } from '../shared/colors';
import { ensureFonts } from './fonts';

// The floating dock: a dot you can put anywhere in the window. It stays fully
// visible (no fading). Click the dot to
// expand or collapse the toolbar. It stands up near the sides and lies flat near
// the top or bottom edge, unfolding away from the edge; it remembers which. It remembers its spot.

interface DockPos { x: number; y: number } // center of the dot, in px

const KEY = 'dock';
const HOST_ID = 'lucid-dock-host';
const IDLE_FADE_MS = 3000;
const GAP = 12;
const SIZE = 50;      // dot and buttons are SIZE x SIZE
const PAD = 6;
const ITEM_GAP = 4;
const HEADER = 52;   // height of the reading-view header bar

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.dock {
  /* Style A, "Clean white" (user's pick, 2026-12-13): white, hairline border, the faintest lift; one icon color. */
  --surface: #ffffff; --border: #d1d5db; --fg: #334155; --muted: #6b7280;
  --hover: #f1f5f9; --accent: #4f46e5; --accent-fg: #fff; --accent-soft: #eef2ff;
  --shadow: 0 1px 3px rgba(15,23,42,.08);
  position: fixed; left: 0; top: 0; pointer-events: auto; display: flex; gap: ${ITEM_GAP}px; padding: ${PAD}px;
  font: 500 13px/1.2 'Lucid Inter', Inter, 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif; color: var(--fg);
  background: var(--surface); border: 1px solid var(--border); border-radius: 999px; corner-shape: round; box-shadow: var(--shadow);
  -webkit-backdrop-filter: blur(16px) saturate(1.4); backdrop-filter: blur(16px) saturate(1.4);
  transition: opacity .2s cubic-bezier(.22,.61,.36,1), gap .26s cubic-bezier(.22,.61,.36,1); user-select: none; flex-direction: column;
}
/* Collapsed: just the dot, so the dock is a true circle (no gap left over for the folded tools). */
.dock:not(.expanded):not(.rail) { gap: 0; }
.dock.up { flex-direction: column-reverse; }
/* Near the top or bottom edge the dock lies flat and unfolds sideways. */
.dock.h { flex-direction: row; }
.dock.h.left { flex-direction: row-reverse; }

/* Reading view: a fixed header across the top, in the reader's own colors: Lucid's logo on the left,
   the tools on the right, a thin line under it once the page is scrolled (user, 2026-12-24). The panels open below it. */
.brand { display: none; }
.dock.rail {
  left: 0 !important; right: 0 !important; top: 0 !important; bottom: auto !important; height: ${HEADER}px;
  padding: 0 16px; gap: 8px; align-items: center; justify-content: flex-end; border-radius: 0;
  border: 0; box-shadow: none; transform: none !important;
  /* For the panels that open from the bar. The bar's own tools take the page's tones (--t-*, toolbarTones). */
  --fg: #1e293b; --border: #d1d5db; --ring: #7f8793; --accent: #4f46e5; --accent-soft: #e0e7ff;
  --hover: #eef2ff; --btn-bg: #ffffff;
  background: none; isolation: isolate; -webkit-backdrop-filter: none; backdrop-filter: none;
}
/* The bar's color starts under the reading progress, which sits on the window's top edge (user, 2026-12-24). */
.dock.rail::before { content: ""; position: absolute; inset: 2px 0 0; z-index: -1; pointer-events: none; background: var(--bar-bg, var(--surface)); }
.dock.rail::after { content: ""; position: absolute; inset: auto 0 0; height: 1px; z-index: -1; pointer-events: none; background: var(--bar-line, var(--border)); opacity: 0; transition: opacity .2s ease; }
.dock.rail.scrolled::after { opacity: 1; }
/* Just the mark, no name (user, 2026-12-24); with no room for it, only the tools. */
.dock.rail .brand { display: block; flex: none; margin-right: auto; }
.dock.rail .brand svg { display: block; height: 24px; width: auto; }
.dock.rail.no-brand .brand { display: none; }
.dock.rail .dot { display: none; }
/* Only the player has a box; the tools are bare icons (user, 2026-12-24: the boxes were heavy next to the text).
   Every icon shows about 16px of drawing, 24px from the next, and all have the same 1.5px line. The player
   keeps the same 4px gap, so its ⋯ is 24px from Appearance too (user, 2026-12-24). The last one's
   36px button reaches 8px into the bar's padding, so the × itself sits near the edge like the logo does. */
.dock.rail .items { gap: 4px; overflow: visible; align-items: center; margin-right: -8px; }
.dock.rail .tool, .dock.rail .items button { width: 36px; height: 36px; }
/* Hover is a rounded square like the player's box (user, 2026-12-24). The clear border is an edge in Windows high contrast. */
.dock.rail .items button { position: relative; border-radius: 16px; corner-shape: squircle; border: 1px solid transparent; color: var(--t-bare); background: transparent; transition: background-color .15s ease, color .15s ease; }
.dock.rail .items button:hover, .dock.rail .items button:focus-visible { background: var(--t-fill); color: var(--t-accent-ink); }
.dock.rail .items > button:focus-visible { outline: 2px solid var(--t-accent); outline-offset: 0; }
/* A tool whose panel is open sits on a square of the accent, much stronger than the hover's tint (user, 2026-12-24).
   One that's only running (the guide, full screen) just takes the color, so nothing heavy stays up while reading. */
.dock.rail .items > button.on { color: var(--t-accent); }
.dock.rail .items > button.on:is(:hover, :focus-visible) { color: var(--t-accent-ink); }
.dock.rail .items > button.on:not([data-dock="ruler"], [data-dock="fullscreen"]), .dock.rail .items button[aria-expanded="true"] { background: var(--t-accent); color: var(--t-on-accent); }
.dock.rail .items > button.on:not([data-dock="ruler"], [data-dock="fullscreen"]):focus-visible, .dock.rail .items > button[aria-expanded="true"]:focus-visible { outline-offset: 2px; }
.dock.rail .items > button.on .badge { box-shadow: 0 0 0 2px var(--t-on-accent); } /* apart from the square */
.dock.rail .items button svg { width: 20px; height: 20px; }
.dock.rail .items button svg [stroke] { stroke-width: 1.5px; vector-effect: non-scaling-stroke; }
/* These are drawn smaller inside their 24px square than the others. */
.dock.rail .items > :is([data-dock="ruler"], [data-dock="fullscreen"], [data-dock="hide"]) svg { width: 22px; height: 22px; }
.dock.rail .sep { display: none; }
.dock.rail .tool > button.more { width: 14px; height: 14px; right: -4px; bottom: -4px; border: 1px solid var(--border); border-radius: 50%; corner-shape: round; background: var(--bar-bg, var(--surface)); color: var(--fg); box-shadow: none; }
.dock.rail .tool > button.more:hover, .dock.rail .tool > button.more.open { background: var(--accent); border-color: var(--accent); color: var(--accent-fg, #fff); }
.dock.rail .tool > button.more svg { width: 9px; height: 9px; }
.dock.rail .items .badge { position: absolute; top: -1px; right: -2px; min-width: 16px; height: 16px; padding: 0 4px; box-sizing: border-box; border-radius: 999px; corner-shape: round; background: #4f46e5; color: #fff; font: 600 10px/16px 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif; text-align: center; pointer-events: none; }
/* Read aloud as one pill: start over, previous, play/pause, next, speed. Same button, icon and gap throughout. */
.dock.rail .player { display: flex; align-items: center; gap: 4px; height: 36px; padding: 4px; box-sizing: border-box; border-radius: 16px; corner-shape: squircle; background: var(--t-fill); color: var(--t-ink); }
.dock.rail .player button { width: 28px; height: 28px; flex: none; border: 0; border-radius: 13px; corner-shape: squircle; color: inherit; background: transparent; }
.dock.rail .player button:hover, .dock.rail .player button:focus-visible { background: var(--t-hover); color: var(--t-hover-ink); }
.dock.rail .player button:disabled { opacity: .4; cursor: default; color: inherit; background: transparent; }
.dock.rail .player button[aria-expanded="true"] { background: var(--t-accent); color: var(--t-on-accent); }
/* Play/pause is the circled icon (user's pick); a touch larger, so its inner glyph matches the others. */
.dock.rail .player button[data-dock="listen-toggle"] svg { width: 22px; height: 22px; }
.dock.rail .player button.rate { width: 40px; padding: 0; font: 600 13px/1 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif; font-variant-numeric: tabular-nums; }
/* Focus window: the bar and its line darken by the same amount as the page around the window (ruler.ts),
   so the two read as one surface and only the window is lit. The tools' tones are made
   for the dimmed page (toolbarTones). */
.dock.rail::before, .dock.rail::after { box-shadow: inset 0 0 0 100px rgba(0,0,0,var(--dim, 0)); }
.dock.rail { transition: opacity .2s cubic-bezier(.22,.61,.36,1); }
.dock.rail::before { transition: box-shadow .22s ease; }
.dock.rail .player { transition: background-color .22s ease, color .22s ease; }
.dock.rail.dimmed {
  --fg: #e5e7eb; --border: rgba(255,255,255,.2); --ring: #a5b4fc; --accent: #c7d2fe; --accent-fg: #1e1b4b;
  --accent-soft: #3730a3; --hover: #312e81; --btn-bg: rgba(0,0,0,.45);
}
.dock.rail.dimmed .tool > button.more { background: #1f2937; }
.dock.rail.snap, .dock.rail.snap *, .dock.rail.snap::before, .dock.rail.snap::after { transition: none !important; }
.dock.dragging { transition: opacity .2s ease; cursor: grabbing; box-shadow: 0 10px 24px -4px rgba(0,0,0,.18); }
.dot {
  all: unset; box-sizing: border-box; width: ${SIZE - 2 * PAD + 0}px; height: ${SIZE - 2 * PAD + 0}px; flex: none; border-radius: 50%; corner-shape: round;
  display: grid; place-items: center; cursor: grab; touch-action: none; position: relative;
  background: transparent; color: #4f46e5; font: 700 14px/1 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif;
  /* the dock's own circle carries the two-tone mark; no second ring */
  transition: transform .15s ease;
}
.dot:hover { transform: none; }
.dot span { font-size: 17px; }
.dot svg.mark { width: 22px; height: 22px; display: block; }
/* Entrance: fades in (no overshoot), then a soft glow ring pulses once so you notice it. */
.dock.intro { animation: lucid-dock-in .24s cubic-bezier(.22,.61,.36,1) both; }
.dock.intro .dot::after {
  content: ""; position: absolute; inset: -2px; border-radius: 50%; corner-shape: round; pointer-events: none;
  box-shadow: 0 0 0 0 rgba(79,70,229,.5); animation: lucid-dock-glow 1.2s cubic-bezier(.22,.61,.36,1) .3s 1;
}
@keyframes lucid-dock-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes lucid-dock-glow { from { box-shadow: 0 0 0 0 rgba(79,70,229,.5); } to { box-shadow: 0 0 0 16px rgba(79,70,229,0); } }
.hello {
  position: fixed; left: 0; top: 0; pointer-events: none; padding: 9px 13px; border-radius: 16px; corner-shape: squircle; max-width: 240px;
  background: #1e293b; color: #fff; font: 500 13px/1.35 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif; box-shadow: 0 10px 28px rgba(0,0,0,.25);
  opacity: 0; transition: opacity .2s cubic-bezier(.22,.61,.36,1);
}
.hello.show { opacity: 1; }
.hello strong { display: block; font-weight: 600; }
.hello span { color: #c7d2fe; font-size: 12px; }
.dot:active { cursor: grabbing; }
.dot:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.items { display: flex; gap: ${ITEM_GAP}px; overflow: hidden; transition: max-height .26s cubic-bezier(.22,.61,.36,1), max-width .26s cubic-bezier(.22,.61,.36,1), opacity .18s ease; }
.items { flex-direction: column; max-height: 0; }
.dock.up .items { flex-direction: column-reverse; }
.dock.h .items { flex-direction: row; max-height: none; }
.dock.h.left .items { flex-direction: row-reverse; }
.dock.h .sep { width: 1px; height: auto; margin: 6px 2px; }
.dock.expanded .items { opacity: 1; }
.dock:not(.expanded) .items { opacity: 0; pointer-events: none; }
.tool { position: relative; flex: none; width: ${SIZE - 2 * PAD}px; height: ${SIZE - 2 * PAD}px; }
/* The arrow to a tool's settings sits inside the tool's square, so the dock's edge never cuts it. */
.tool > button.more {
  position: absolute; right: 0; bottom: 1px; width: 14px; height: 14px; border-radius: 50%; corner-shape: round;
  background: var(--surface); color: var(--fg); box-shadow: inset 0 0 0 1px var(--border); transition: background .15s ease, color .15s ease;
}
.tool > button.more svg { width: 8px; height: 8px; }
/* 24px to click (WCAG 2.5.8), though it's drawn at 14px. */
.tool > button.more::before { content: ''; position: absolute; inset: -5px 0 -5px -10px; border-radius: 18px; corner-shape: squircle; } /* grows inward: the toolbar's edge clips anything outside */
.tool > button.more.open { background: var(--accent); color: #fff; }
.tool > button.more:hover { background: var(--accent); color: #fff; }
.items button svg { width: 20px; height: 20px; }
.items button {
  all: unset; box-sizing: border-box; width: ${SIZE - 2 * PAD}px; height: ${SIZE - 2 * PAD}px; flex: none; border-radius: 50%; corner-shape: round;
  display: grid; place-items: center; cursor: pointer; color: var(--fg); transition: background .15s ease, color .15s ease;
}
.items button:hover, .items button:focus-visible { background: var(--hover); }
.items button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.items button.on { background: var(--accent-soft); color: var(--accent); }
.items button.close { color: var(--fg); }
.sep { flex: none; background: var(--border); }
.sep { height: 1px; margin: 2px 6px; }

.tip {
  position: fixed; left: 0; top: 0; pointer-events: none; white-space: nowrap; padding: 6px 10px; border-radius: 16px; corner-shape: squircle;
  background: #1e293b; color: #f9fafb; font: 500 12px/1.2 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif;
  box-shadow: 0 6px 20px rgba(0,0,0,.22); opacity: 0; transform: translate3d(0,0,0);
  transition: opacity .12s ease, transform .12s ease;
}
.tip.show { opacity: 1; }
.tip .key { color: #9ca3af; margin-left: 6px; }

.menu {
  position: fixed; left: 0; top: 0; pointer-events: auto; min-width: 200px; padding: 4px; border-radius: 18px; corner-shape: squircle;
  background: #ffffff; color: #1e293b; border: 1px solid #d1d5db;
  box-shadow: 0 4px 8px -1px rgba(0,0,0,.10), 0 2px 4px -2px rgba(0,0,0,.10); font: 500 13px/1.3 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif;
  -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px);
}
.menu[hidden] { display: none; }
/* Menus and the settings window fade in and out with a short glide (translate: their position is a transform).
   Opening takes 260ms; closing is quicker, 150ms. Transitions, so a close mid-open reverses smoothly. */
.menu, .settings { transition: opacity .2s cubic-bezier(.22,.61,.36,1), translate .26s cubic-bezier(.32,.72,0,1), display .26s allow-discrete; }
.menu[hidden], .settings[hidden] { opacity: 0; translate: 0 -4px; pointer-events: none; transition-duration: .15s; }
@starting-style { .menu:not([hidden]), .settings:not([hidden]) { opacity: 0; translate: 0 -8px; } }
.menu .title { padding: 6px 10px 4px; color: #5d6573; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; }
.menu .title.has-x { display: flex; align-items: center; justify-content: space-between; padding: 2px 2px 2px 10px; }
.menu .m-close { all: unset; width: 26px; height: 26px; display: grid; place-items: center; border-radius: 13px; corner-shape: squircle; color: #5d6573; cursor: pointer; transition: background .15s ease, color .15s ease; }
.menu .m-close:hover, .menu .m-close:focus-visible { background: #f1f5f9; color: #1e293b; }
.menu .m-close:focus-visible { outline: 2px solid #4f46e5; outline-offset: 1px; }
.menu .m-close svg { width: 16px; height: 16px; }
.menu button {
  all: unset; box-sizing: border-box; width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 8px 10px; border-radius: 13px; corner-shape: squircle; cursor: pointer;
}
.menu button:hover, .menu button:focus-visible { background: #eef2ff; }
.menu button:focus-visible { outline: 2px solid #4f46e5; outline-offset: -2px; }
.menu button.on { color: #4f46e5; font-weight: 600; }
.menu button svg { width: 16px; height: 16px; }
.menu.mini { width: 284px; padding: 8px 10px 10px; }
.mini .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 2px; }
.mini .row + .row { border-top: 1px solid #e5e7eb; }
.mini .row > span { color: inherit; }
.mini .row output { min-width: 42px; text-align: right; color: #5d6573; font-variant-numeric: tabular-nums; }
.mini input[type=range] { flex: 1; min-width: 0; accent-color: #4f46e5; }
.mini .seg { display: inline-flex; padding: 2px; border-radius: 13px; corner-shape: squircle; background: #f3f4f6; box-shadow: inset 0 0 0 1px #d1d5db; }
.mini .seg button { width: auto; padding: 5px 7px; border-radius: 4px; font-size: 12px; justify-content: center; }
.mini .seg button.on { background: #4f46e5; color: #fff; box-shadow: none; }
.mini .seg button.on:hover { background: #4338ca; }
.mini .step { display: inline-flex; align-items: center; gap: 4px; }
.mini .step button { width: 28px; height: 28px; padding: 0; justify-content: center; border-radius: 13px; corner-shape: squircle; background: #fff; box-shadow: inset 0 0 0 1px #7f8793; }
.mini .link { width: auto; padding: 8px 2px 2px; color: #4f46e5; font-weight: 600; justify-content: flex-start; }
.mini .link:hover { background: none; text-decoration: underline; }
.mini .swatches { display: inline-flex; gap: 6px; }
.mini .swatches .sw { width: 22px; height: 22px; padding: 0; border-radius: 50%; corner-shape: round; background: rgb(var(--c)); box-shadow: inset 0 0 0 1px rgba(0,0,0,.12); }
.mini .swatches .sw.on { box-shadow: 0 0 0 2px #fff, 0 0 0 4px #4f46e5; }
.mini .swatches .sw:hover { background: rgb(var(--c)); filter: brightness(.95); }
.mini .swatches .sw.none, .mini .swatches .sw.none:hover { background: linear-gradient(135deg, transparent 45%, #ef4444 45%, #ef4444 55%, transparent 55%), #fff; box-shadow: inset 0 0 0 1px rgba(0,0,0,.25); }
.mini .swatches .sw.none.on { box-shadow: inset 0 0 0 1px rgba(0,0,0,.25), 0 0 0 2px #fff, 0 0 0 4px #4f46e5; }
.mini .preview { position: relative; overflow: hidden; margin: 6px 2px 4px; padding: 10px 12px; border-radius: 13px; corner-shape: squircle; background: #f3f4f6; cursor: default; isolation: isolate; }
.mini .preview p { margin: 0; font: 400 13px/1.7 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif; color: #1e293b; position: relative; }
.mini .pv-guide { position: absolute; pointer-events: none; mix-blend-mode: multiply; transition: width .15s ease, height .15s ease; }
.mini .theme-select { appearance: none; -webkit-appearance: none; height: 32px; box-sizing: border-box; font: 500 13px/1 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif; padding: 0 32px 0 10px; border-radius: 13px; corner-shape: squircle; border: 1px solid #7f8793; background: #fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'%3E%3Cpath d='M18 9c0 0-4.42 6-6 6s-6-6-6-6' stroke='%235d6573' stroke-width='3.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") no-repeat right 10px center / 12px 12px; color: inherit; cursor: pointer; }
.mini .note { color: #5d6573; font-size: 12px; padding: 4px 2px; line-height: 1.4; }
.mini input[type=checkbox] { appearance: none; width: 32px; height: 19px; margin: 0; flex: none; border-radius: 999px; corner-shape: round; cursor: pointer; background: #7f8793; position: relative; transition: background-color .22s cubic-bezier(.22,.61,.36,1); }
.mini input[type=checkbox]::after { content: ""; position: absolute; top: 2px; left: 2px; width: 15px; height: 15px; border-radius: 50%; corner-shape: round; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform .22s cubic-bezier(.22,.61,.36,1); }
.mini input[type=checkbox]:checked { background: #4f46e5; }
.mini input[type=checkbox]:checked::after { transform: translateX(13px); }
.menu.mini.guide { width: 340px; max-width: calc(100vw - 16px); box-sizing: border-box; padding: 0 16px 12px; border-radius: 20px; corner-shape: squircle; background: #fff;
  font: 500 14px/1.3 'Lucid Inter', Inter, 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif; -webkit-backdrop-filter: none; backdrop-filter: none;
  max-height: calc(100vh - 72px); overflow-y: auto; }
.guide .g-head { display: flex; align-items: center; gap: 10px; margin: 0 -16px 4px; padding: 12px 12px 12px 16px; border-bottom: 1px solid #e5e7eb; }
.guide .g-head strong { flex: 1; font-size: 15px; font-weight: 600; }
.guide .g-icon { display: grid; place-items: center; }
.guide .g-icon svg { width: 20px; height: 20px; }
.menu.guide button.g-close { width: 28px; height: 28px; padding: 0; justify-content: center; border-radius: 13px; corner-shape: squircle; font-size: 20px; color: #5d6573; }
.guide .row { min-height: 40px; padding: 6px 0; }
.guide .row + .row { border-top: 1px solid #e5e7eb; }
.guide .seg button { font-size: 12.5px; padding: 6px 9px; }
.guide .g-kind .seg { display: flex; flex: 1; }
.guide .g-kind .seg button { flex: 1; }
.guide .preview { margin: 8px 0 4px; }
.guide .link { padding: 10px 0 4px; }
/* Settings: a panel in the middle, over the dimmed page or article (user's reference, 2026-12-24). Its tabs and
   content are Lucid's own page in a frame (static/options.html); the two buttons sit over its top right corner. */
.scrim { position: fixed; inset: 0; pointer-events: auto; background: rgba(15,23,42,.5); transition: opacity .2s cubic-bezier(.22,.61,.36,1), display .2s allow-discrete; }
.scrim[hidden] { display: none; opacity: 0; pointer-events: none; transition-duration: .15s; }
@starting-style { .scrim:not([hidden]) { opacity: 0; } }
.settings {
  position: fixed; inset: 0; margin: auto; pointer-events: auto; width: min(960px, calc(100vw - 48px)); height: min(720px, calc(100vh - 64px));
  box-sizing: border-box; overflow: hidden; border-radius: 20px; corner-shape: squircle;
  --s-side: #f3f4f6; --s-line: #e5e7eb; --s-card: #fff; --s-w: 243px; /* the frame's own columns, so nothing flashes while it loads */
  background: linear-gradient(to right, var(--s-side) var(--s-w), var(--s-line) var(--s-w) calc(var(--s-w) + 1px), var(--s-card) 0);
  border: 1px solid #d1d5db; box-shadow: 0 24px 48px -12px rgba(0,0,0,.35);
  font: 500 13px/1.2 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif; color: #1e293b;
}
@media (max-width: 730px) { .settings { --s-w: 56px; width: calc(100vw - 24px); height: calc(100vh - 24px); } }
.settings[hidden] { display: none; }
.settings header { position: absolute; z-index: 1; top: 18px; right: 24px; display: flex; gap: 4px; }
.settings header button { all: unset; width: 32px; height: 32px; border-radius: 13px; corner-shape: squircle; display: grid; place-items: center; cursor: pointer; color: #5d6573; }
.settings header button:focus-visible { outline: 2px solid #4f46e5; outline-offset: 1px; }
.settings header button:hover { background: #eef2ff; color: #1e293b; }
.settings iframe { display: block; width: 100%; height: 100%; border: 0; background: transparent; color-scheme: normal; }
@media (prefers-color-scheme: dark) {
  .settings { --s-side: #172033; --s-line: #334155; --s-card: #1e293b; border-color: #4b5563; color: #e2e8f0; }
  .settings header button:hover { background: #334155; color: #e2e8f0; }
}
.msg {
  position: fixed; left: 0; top: 0; pointer-events: none; max-width: 260px; padding: 8px 12px; border-radius: 16px; corner-shape: squircle;
  background: #1e293b; color: #fff; font: 500 12px/1.35 'Lucid Inter', Inter, ui-sans-serif, system-ui, sans-serif; box-shadow: 0 8px 24px rgba(0,0,0,.25);
}
.msg[hidden] { display: none; }
.msg { display: flex; align-items: flex-start; gap: 7px; }
.msg .ico { display: inline-flex; flex: none; margin-top: -1px; color: #fca5a5; }
@media (prefers-color-scheme: dark) {
  .dock { --surface: #1e293b; --border: #4b5563; --fg: #e2e8f0; --muted: #9ca3af;
    --hover: rgba(255,255,255,.08); --accent: #818cf8; --accent-fg: #0f172a; --accent-soft: #334155; --shadow: 0 4px 8px -1px rgba(0,0,0,.4), 0 2px 4px -2px rgba(0,0,0,.4); }
  .menu { background: #1e293b; color: #e2e8f0; border-color: #4b5563; }
  .menu button:hover, .menu button:focus-visible { background: #334155; }
  .menu button:focus-visible { outline-color: #818cf8; }
  .menu button.on { color: #818cf8; }
  .mini .row + .row { border-color: #334155; }
  .mini .seg, .mini .step button { background: #0f172a; box-shadow: inset 0 0 0 1px #77818f; }
  .mini input[type=checkbox] { background: #77818f; }
  .mini input[type=checkbox]:checked { background: #818cf8; }
  .mini .seg button.on { background: #818cf8; color: #0f172a; }
  .mini .seg button.on:hover { background: #a5b4fc; }
  .mini .link { color: #818cf8; }
}
/* ---------- Spacing system (4 / 8 / 12 / 16 / 24) ----------
   Every dock menu: a 52px head (title left, × right, hairline under it), 16px side insets,
   rows at least 40px with 12px between label and control, 12px under the last row. */
.menu.mini { --pad: 16px; width: 300px; padding: 0 var(--pad) 12px; box-sizing: border-box; }
.menu:has(> .m-head) { padding-top: 0; }
svg.lucid-chev-svg { width: 12px !important; height: 12px !important; }
.tool > button.more svg.lucid-chev-svg { width: 8px !important; height: 8px !important; }
.menu .title.m-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 52px; box-sizing: border-box;
  margin: 0 calc(-1 * var(--pad, 4px)) 8px; padding: 10px 10px 10px var(--pad, 12px); border-bottom: 1px solid #e5e7eb;
  color: #1e293b; font-size: 15px; font-weight: 600; text-transform: none; letter-spacing: normal; }
.menu .m-head .m-close { width: 32px; height: 32px; }
.mini .row { min-height: 40px; padding: 4px 0; gap: 12px; }
.mini .row + .row { border-top: 0; }
.mini .note { padding: 0; }
.mini .link { padding: 8px 0 0; }
.menu.mini.guide { scrollbar-width: none; } /* dividers run edge to edge: scrolls without a bar, so nothing shifts */
.menu.mini.guide .g-head { min-height: 52px; box-sizing: border-box; gap: 8px; margin: 0 -16px 8px; padding: 10px 10px 10px 16px; }
.menu.mini.guide button.g-close { width: 32px; height: 32px; }
.guide .row { min-height: 40px; padding: 4px 0; }
.guide .g-kind { padding: 4px 0 8px; }
.settings header button svg { width: 18px; height: 18px; }
@media (prefers-color-scheme: dark) {
  .menu .title.m-head { color: #e2e8f0; border-color: #334155; }
}
@media (prefers-reduced-motion: reduce) {
  .dock, .items, .tip, .dot { transition: none !important; }
  .dock.intro, .dock.intro .dot::after { animation: none !important; }
}
.menu.guide button.g-close svg { width: 18px; height: 18px; }
/* One type scale with the reader panels: head 16/600 with a 20px icon, labels 14/500, values and notes 13/400 muted,
   rows 44px, links 13/500. */
.menu .title.m-head, .menu.mini.guide .g-head strong { font-size: 16px; font-weight: 600; }
.menu .m-head strong { flex: 1; font-weight: inherit; }
.menu .m-head .m-icon { display: grid; place-items: center; color: #1e293b; }
.menu .m-head .m-icon svg { width: 20px; height: 20px; }
.mini .row, .guide .row { min-height: 44px; font-size: 14px; font-weight: 500; }
.mini .row output, .mini .note { font-size: 13px; font-weight: 400; color: #5d6573; }
.mini .link { font-size: 13px; font-weight: 500; }
@media (prefers-color-scheme: dark) { .menu .m-head .m-icon { color: #e2e8f0; } .mini .row output, .mini .note { color: #9ca3af; } }
.dock.rail .items button[data-dock="more"] svg { width: 20px; height: 20px; }
`;

interface Item { key: string; name: string; hint?: string; icon: string; badge?: number; on?: () => boolean; run: () => void | Promise<void> }

let host: HTMLElement | null = null;
let root: ShadowRoot;
let dock: HTMLElement;
let dot: HTMLButtonElement;
let items: HTMLElement;
let tip: HTMLElement;
let menu: HTMLElement;
let msg: HTMLElement;
let hello: HTMLElement;
let helloTimer = 0;
let introTimer = 0;
let pendingHello = false;
let saidHello = false;
let miniFor: string | null = null;
let settingsBox: HTMLElement;
let scrim: HTMLElement;
let settingsFrame: HTMLIFrameElement | null = null;
// Esc inside the settings window (focus is in its frame) closes it, like the other panels.
window.addEventListener('message', (e) => {
  if (settingsFrame && e.source === settingsFrame.contentWindow && e.data === 'lucid:close-settings') dismissSettings();
  if (settingsFrame && e.source === settingsFrame.contentWindow && e.data?.type === 'lucid:settings-dirty') settingsDirty = !!e.data.dirty;
  if (settingsFrame && e.source === settingsFrame.contentWindow && e.data === 'lucid:reload-settings') void reloadSettings();
});
let pos: DockPos = defaultPos();
let settings: Settings | null = null;
let expanded = false;
let hovering = false;
let dragging = false;
let idleTimer = 0;
let msgTimer = 0;
let wired = false;
let showing = false;
let rail = false;

// The host is up: either the floating dock or, in reading view with the dock
// turned off, the slim rail.
function isUp(): boolean {
  return host !== null && host.isConnected;
}

export function isDockShown(): boolean {
  return isUp() && !rail && !solo;
}

export function isRailShown(): boolean {
  return isUp() && rail;
}

// announce: the user just asked for Lucid (toolbar icon, shortcut), so the dock
// pops in with a glow, and says hello the first time on a page.
export async function showDock(announce = false): Promise<void> {
  if (solo && isUp()) { endSolo(); if (isOpen()) { setRail(true); return; } render(); place(); if (announce) announceDock(); return; }
  // In reading view the header holds the tools; the dock comes back on close.
  if (isOpen()) { dockAfterReader = true; if (!isUp()) await showRail(); return; }
  if (isUp() && rail) { setRail(false); if (announce) announceDock(); return; }
  if (isUp() || showing || document.getElementById(HOST_ID)) {
    if (announce) { if (showing) pendingHello = true; else announceDock(); }
    return;
  }
  await build(false);
  if (announce || pendingHello) { pendingHello = false; announceDock(); }
}

// Reading view: no floating dock. A header bar across the top holds every
// tool, in the reader's colors. It slides away while you scroll down and comes
// back when you scroll up or move the mouse. The dock returns when you leave.
let dockAfterReader = false;

export async function showRail(): Promise<void> {
  if (solo && isUp()) { endSolo(); setRail(true); return; }
  if (isUp() && !rail) { dockAfterReader = true; setRail(true); return; }
  if (isUp() || showing || document.getElementById(HOST_ID)) return;
  await build(true);
  setHeaderSpace(true);
}

// The text column moved or changed width.
export function railFollow(): void {
  if (isUp() && rail) place();
}

// The line under the header shows only while the article is scrolled under it.
let scrolled = false;
export function headerLine(on: boolean): void {
  scrolled = on;
  dock?.classList.toggle('scrolled', on);
}

// Reading view closed: the header goes, and the dock comes back if it was up.
export function readerGone(): void {
  if (!isUp() || !rail) return;
  if (dockAfterReader || settings?.pageToolbar) setRail(false); else removeHost();
  dockAfterReader = false;
}

function setRail(on: boolean): void {
  rail = on;
  hovering = false; // the dock just moved out from under the mouse
  dock.classList.toggle('rail', on);
  dock.classList.toggle('scrolled', on && scrolled);
  if (on) hello?.classList.remove('show'); // the dock's hello doesn't belong to the header
  setHeaderSpace(on);
  showDim(guideDim(), false);
  if (!on) for (const v of ['--pad-l', '--pad-r', '--bar-bg', '--bar-line', ...TONES, '--fg', '--border', '--ring', '--accent', '--accent-soft', 'left']) dock.style.removeProperty(v);
  closeMenu();
  closeSettings();
  hideTip();
  render();
  expand(on ? true : expanded);
  if (on) dock.style.removeProperty('right');
  place();
  if (on) armIdle();
}

async function build(asRail: boolean): Promise<void> {
  showing = true;
  rail = asRail;
  host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
  root = host.attachShadow({ mode: 'open' });
  watchMotion(host);
  root.append(Object.assign(document.createElement('style'), { textContent: CSS + ZAG_CSS + COLORPICK_CSS + SLATE_GUIDE_CSS + MOTION_CSS + BIG_CURSOR_CSS }));

  dot = h('button', { type: 'button', class: 'dot', 'aria-label': 'Lucid', 'aria-expanded': 'false' }) as HTMLButtonElement;
  dot.innerHTML = markSvg(22, 'mark'); // Lucid's mark
  items = h('div', { class: 'items', role: 'toolbar', 'aria-label': 'Lucid' });
  items.addEventListener('click', quietTips, true);
  const brand = h('span', { class: 'brand', role: 'img', 'aria-label': 'Lucid' });
  brand.innerHTML = markSvg(24).replace(/viewBox="[^"]*"/, 'viewBox="87 77 317 336"'); // trimmed to the mark, as in the popup
  dock = h('div', { class: asRail ? 'dock rail' : 'dock' }, dot, brand, items);
  tip = h('div', { class: 'tip', role: 'tooltip' });
  menu = h('div', { class: 'menu', id: 'lucid-dock-menu', role: 'menu', hidden: true });
  menu.addEventListener('keydown', onGuideKey);
  msg = h('div', { class: 'msg', role: 'status', hidden: true });
  hello = h('div', { class: 'hello', role: 'status', 'aria-live': 'polite' });
  settingsBox = h('div', { class: 'settings', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Lucid settings', hidden: true });
  scrim = h('div', { class: 'scrim', hidden: true });
  // Settings with a key or address typed but not saved stay open (× and Esc still close).
  scrim.addEventListener('click', () => { if (!settingsDirty) dismissSettings(); });
  scrim.addEventListener('wheel', (e) => e.preventDefault(), { passive: false }); // what's behind stays put
  root.append(dock, menu, scrim, settingsBox, tip, msg, hello);
  // Keep the page from reacting to clicks and keys aimed at the dock.
  for (const type of ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'click', 'pointerdown', 'pointerup']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  const enter = () => { hovering = true; unfade(); };
  const leave = () => { hovering = false; };
  dock.addEventListener('mouseenter', enter);
  dock.addEventListener('mouseleave', leave);
  menu.addEventListener('mouseenter', enter);
  menu.addEventListener('mouseleave', leave);
  dot.addEventListener('mouseenter', () => { if (!dragging) dotTip(); });
  dot.addEventListener('mouseleave', () => hideTip());
  dragBehavior();

  document.documentElement.appendChild(host);
  pos = await loadPos();
  expanded = !!(await chrome.storage.local.get(DOCK_EXPANDED_KEY))[DOCK_EXPANDED_KEY];
  settings = await loadSettings();
  showing = false;
  showDim(guideDim(), false);
  render();
  expand(rail || expanded);
  place();
  addWindowListeners();
  if (wired) return;
  wired = true;

  // The rail follows the text column (side panel, width changes).
  onUiChange(() => { if (isUp()) { render(); if (menu && !menu.hidden && miniFor === 'ruler') renderRulerMini(); if (rail) { place(); window.setTimeout(place, 260); } } });
  onSettingsChanged((s) => {
    settings = s;
    if (isUp()) render();
    // The guide's options changed somewhere else (Settings, the popup, another tab): an open panel follows,
    // so it can't show, or write back, older ones. Its own changes are already in place.
    const was = panelRuler;
    if (!was || rulerSaving || !menu || menu.hidden || miniFor !== 'ruler') return;
    if ((Object.keys({ ...was, ...s.ruler }) as (keyof RulerSettings)[]).some((k) => was[k] !== s.ruler[k])) renderRulerMini();
  });
  onGuideDim(showDim);
  chrome.storage.onChanged.addListener((changes, area) => {
    const v = changes[KEY]?.newValue as DockPos | undefined;
    if (area === 'local' && v && typeof v.x === 'number' && !dragging) { pos = v; place(); }
    // Turned on or folded elsewhere while Reader View is open here: the toolbar comes back that way.
    if (area === 'local' && changes[DOCK_EXPANDED_KEY] && rail) expanded = !!changes[DOCK_EXPANDED_KEY].newValue;
  });
}

// Turned on from the popup, the toolbar opens in full, not as the circle (user, 2026-12-26). Folding it
// still works and is remembered on other pages until the popup's button is used again.
function announceDock(): void {
  expanded = true;
  if (!host || rail) return; // reading view's header needs no introduction
  expand(true);
  dock.classList.remove('intro', 'faded');
  void dock.offsetWidth; // restart the animation
  dock.classList.add('intro');
  window.clearTimeout(introTimer);
  introTimer = window.setTimeout(() => dock.classList.remove('intro'), 2600);
  armIdle();
  if (saidHello) return;
  saidHello = true;
  hello.replaceChildren(h('strong', {}, 'Your floating toolbar is here'), h('span', {}, 'Drag the Lucid button to move it. Click it to fold the tools away.'));
  window.setTimeout(() => { if (!host || rail) return; placeBeside(hello, dot); hello.classList.add('show'); }, 350);
  window.clearTimeout(helloTimer);
  helloTimer = window.setTimeout(() => hello.classList.remove('show'), 3600);
}

function addWindowListeners(): void {
  window.addEventListener('resize', onResize);
  window.addEventListener('mousemove', onMouseMove, { capture: true, passive: true });
  for (const t of ['wheel', 'scroll', 'touchmove']) window.addEventListener(t, onReading, { capture: true, passive: true });
  window.addEventListener('keydown', onKeyReading, true);
  window.addEventListener('pointerdown', onOutside, true);
  armIdle();
}

// Hide the dock on this page. (In reading view the header stays; the dock
// just won't come back when reading view closes.)
export function hideDock(): void {
  dockAfterReader = false;
  if (isUp() && rail) return;
  removeHost();
}

function removeHost(): void {
  if (inerted.length) modal(false);
  solo = false;
  if (rail) setHeaderSpace(false);
  rail = false;
  host?.remove();
  host = null;
  window.removeEventListener('resize', onResize);
  window.removeEventListener('mousemove', onMouseMove, true);
  for (const t of ['wheel', 'scroll', 'touchmove']) window.removeEventListener(t, onReading, true);
  window.removeEventListener('keydown', onKeyReading, true);
  window.removeEventListener('pointerdown', onOutside, true);
}

// The reading view and reading guide are appended later; keep the dock on top.
export function raiseDock(): void {
  if (isSettingsOpen()) return; // it's on top already, and moving it would reload Settings
  // Only when something sits above it: moving the host restarts its styles (a switch mid-glide would snap).
  const after = (id: string) => { const el = document.getElementById(id); return !!el && !!host && !!(host.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING); };
  if (host && host.isConnected && (after('lucid-ruler-host') || after('lucid-reader-host'))) document.documentElement.appendChild(host);
  // The guide's "Turn off" button stays reachable above the header bar.
  const off = document.getElementById('lucid-guide-off-host');
  if (off) document.documentElement.appendChild(off);
}

const onResize = () => { if (rail) render(); place(); };

function expand(on: boolean): void {
  if (rail) on = true; // the rail is always open
  if (dock.classList.contains('expanded') === on) return;
  dock.classList.toggle('expanded', on);
  dot.setAttribute('aria-expanded', String(on));
  sizeItems();
  place();
  if (!on) closeMenu();
}

// Animate the unfold by giving the item strip its natural length.
function sizeItems(): void {
  if (rail) { items.style.maxHeight = 'none'; items.style.maxWidth = ''; return; }
  const len = dock.classList.contains('expanded') ? `${itemsLength()}px` : '0px';
  const flat = dock.classList.contains('h');
  items.style.maxHeight = flat ? '' : len;
  items.style.maxWidth = flat ? len : '';
}

function itemsLength(): number {
  let n = 0;
  for (const el of items.children) n += (el as HTMLElement).classList.contains('sep') ? 5 : SIZE - 2 * PAD;
  return n + ITEM_GAP * Math.max(0, items.children.length - 1) + ITEM_GAP;
}

// ---------- contents ----------

function currentPreset(): string {
  return currentPresetId() ?? presetForHost(settings!, location.hostname).id;
}

// On the page: the tools that work there (Reading view first, as the way in).
// In reading view's header: the same tools and Appearance; Reading view itself is the header's close button.
function list(): Item[] {
  const all = allItems();
  const cfg = settings!.dock;
  const byKey = new Map(all.map((it) => [it.key, it]));
  // Reading view's header always has the same four, as designed: the read-aloud
  // player, Appearance, Reading guide (user's order, 2026-12-24), Highlights, Print, Full screen, Settings (then ×). Outline & notes has its own handle.
  if (rail) {
    const guide = byKey.get('ruler')!;
    const aa = byKey.get('aa')!;
    // Highlights & notes shows once this article has one, so marked text is always one click away.
    const n = highlightCount();
    const notes: Item[] = n ? [{ key: 'notes', name: `Highlights & notes (${n})`, hint: keyText('highlights'), icon: ICONS.highlighter, badge: n, on: () => isHighlightsOpen(), run: () => toggleHighlights() }] : [];
    const full: Item[] = document.fullscreenEnabled ? [{ key: 'fullscreen', name: isFullScreen() ? 'Exit full screen' : 'Full screen', hint: keyText('fullscreen'),
      icon: isFullScreen() ? ICONS.exitFullScreen : ICONS.fullScreen, on: () => isFullScreen(), run: () => toggleFullScreen() }] : [];
    const print: Item = { key: 'print', name: 'Print or save as PDF', icon: ICONS.print, on: () => false, run: () => printReader() };
    return [byKey.get('listen')!, { ...aa, name: 'Appearance', hint: keyText('appearance'), icon: ICONS.sun }, { ...guide, icon: ICONS.lineGuide }, ...notes, print, ...full, byKey.get('settings')!];
  }
  // Dock settings were removed from Settings: every tool shows, in the standard order.
  void cfg;
  const shown = DEFAULT_DOCK.order.map((k) => byKey.get(k)).filter((x): x is Item => !!x);
  return [...shown, byKey.get('settings')!];
}

// Tools with a mini panel of their own settings, opened from the small arrow
// on the tool. (No right-click: it was hidden, and it took over the browser's menu.)
// Read aloud has none: its player bar holds every control (user, 2026-12-16).
const MINI: Record<string, string> = { ruler: 'Reading guide', aa: 'Text' };

// Read aloud works in both: the article in reading view, or on the page itself.
function lState(): 'playing' | 'paused' | null {
  return isOpen() ? listenState() : pageListenState();
}
async function listenNow(): Promise<void> {
  if (isOpen()) toggleListen(); else await toggleListenOnPage();
  render();
}

function allItems(): Item[] {
  const st = lState();
  return [
    { key: 'read', name: isOpen() ? 'Back to the original page' : 'Reader View', hint: 'Alt+Shift+V', icon: ICONS.read, on: () => isOpen(),
      run: async () => { if (isOpen()) closeOverlay(); else await openWith(); } },
    { key: 'listen', name: st === 'playing' ? 'Pause reading aloud' : st === 'paused' ? 'Resume reading aloud' : 'Read aloud',
      icon: st === 'playing' ? ICONS.pause : ICONS.listen, on: () => lState() !== null, run: () => listenNow() },
    { key: 'ruler', name: isRulerOn() && !rail ? 'Turn reading guide off' : 'Reading guide', hint: 'Alt+Shift+L', icon: ICONS.guide, on: () => isRulerOn(),
      run: () => (rail ? openGuidePanel() : setRuler(!isRulerOn())) },
    { key: 'panel', name: 'Outline', hint: 'M', icon: ICONS.outline, on: () => (isOpen() && isSideOpen()) || isPagePanelOpen(),
      // In reading view it's the docked side panel; on the page itself, a panel that moves the page over.
      run: async () => { if (isOpen()) toggleSide(); else await togglePagePanel(); } },
    { key: 'aa', name: 'Text settings & presets', icon: ICONS.text, on: () => isOpen() && isTypographyOpen(),
      run: () => toggleTypography() },
    // Lucid's Settings, everywhere (user, 2026-12-24: Reader View had a panel of its own here first).
    { key: 'settings', name: 'Settings', hint: rail ? keyText('settings') : 'AI, voices, translate', icon: ICONS.settings,
      on: () => !settingsBox.hidden, run: () => toggleSettings() },
  ];
}

// In a narrow window (or zoomed in) the header can't fit every tool: the
// last ones fold into a More menu. Settings and close always stay.
function foldForHeader(all: Item[]): { shown: Item[]; folded: Item[] } {
  if (!rail) return { shown: all, folded: [] };
  // 40px a button (with its gap); the read-aloud pill, 208px and its margin, is 5½ of those.
  const need = (xs: Item[]) => xs.reduce((n, x) => n + (x.key === 'listen' ? 5.5 : 1), 0);
  const slots = (window.innerWidth - 20) / 40 - 1; // minus close
  if (need(all) <= slots) return { shown: all, folded: [] };
  // Full screen is the first to go, then Print (Ctrl+P
  // still prints), so a window just too narrow for them keeps every reading tool in view.
  const but = (...keys: string[]) => all.filter((x) => !keys.includes(x.key));
  if (need(but('fullscreen')) <= slots) return { shown: but('fullscreen'), folded: [] };
  const reading = but('fullscreen', 'print');
  if (need(reading) <= slots) return { shown: reading, folded: [] };
  const tools = all.filter((x) => x.key !== 'settings');
  let room = Math.max(0, slots - 2); // room for Settings and More
  let keep = 0;
  while (keep < tools.length && need([tools[keep]]) <= room) { room -= need([tools[keep]]); keep++; }
  return { shown: [...tools.slice(0, keep), ...all.filter((x) => x.key === 'settings')], folded: tools.slice(keep) };
}

let folded: Item[] = [];

function toggleFoldMenu(anchor: HTMLElement): void {
  if (!menu.hidden && menu.dataset.kind === 'fold') { closeMenu(); return; }
  closeMenu();
  tidyMenu();
  menu.dataset.kind = 'fold';
  menu.replaceChildren(h('div', { class: 'title' }, 'More tools'), ...folded.map((it) => {
    const b = h('button', { type: 'button', role: 'menuitem', 'data-fold': it.key, class: it.on?.() ? 'on' : '' }, h('span', {}, it.name));
    b.insertAdjacentHTML('afterbegin', it.icon);
    b.style.justifyContent = 'flex-start';
    b.addEventListener('click', () => { closeMenu(); void run(it.run); });
    return b;
  }));
  closeOthers();
  menu.hidden = false;
  anchor.setAttribute('aria-expanded', 'true');
  placeBeside(menu, anchor);
  hideTip();
}

// The header's read-aloud pill: start over, previous, play/pause, next, speed.
// One icon family (Phosphor Regular, 18px), 28px buttons, 4px padding on every side.
function playerPill(): HTMLElement {
  const st = lState();
  const btn = (key: string, label: string, icon: string, fn: () => void, disabled = false, hint?: string) => {
    const b = h('button', { type: 'button', 'data-dock': key, 'aria-label': label }) as HTMLButtonElement;
    b.innerHTML = icon;
    b.disabled = disabled;
    b.addEventListener('click', fn);
    b.addEventListener('mouseenter', () => showTip(b, label, hint));
    b.addEventListener('mouseleave', () => hideTip());
    return b;
  };
  const toggleLabel = st === 'playing' ? 'Pause reading aloud' : st === 'paused' ? 'Resume reading aloud' : 'Read aloud';
  const rate = h('button', { type: 'button', class: 'rate', 'data-dock': 'rate', 'aria-label': `Reading speed ${railRate}×` }, `${railRate}x`) as HTMLButtonElement;
  rate.addEventListener('click', () => {
    const i = RATES.indexOf(railRate);
    railRate = RATES[(i + 1) % RATES.length];
    setListenRate(railRate);
    void saveVoiceSettings({ rate: railRate });
    render();
  });
  rate.addEventListener('mouseenter', () => showTip(rate, 'Reading speed'));
  rate.addEventListener('mouseleave', () => hideTip());
  // Voice, highlighting and your own voice key (user, 2026-12-22; voicemenu.ts).
  const more = voiceMenuButton('vmore', { 'data-dock': 'listen-more' }, () => document.documentElement.lang || navigator.language,
    () => document.getElementById('lucid-reader-host')?.shadowRoot); // over Reader View, not under it
  more.addEventListener('mouseenter', () => showTip(more, 'Voice and highlighting'));
  more.addEventListener('mouseleave', () => hideTip());
  return h('div', { class: 'player', role: 'group', 'aria-label': 'Read aloud', 'data-dock': 'listen', 'data-state': st ?? 'stopped' },
    btn('listen-restart', 'Start from the beginning', ICONS.restart, () => { listenRestart(); render(); }),
    btn('listen-prev', 'Previous paragraph', ICONS.prev, () => { listenSkip(-1); }, st === null, keyText('previous')),
    btn('listen-toggle', toggleLabel, st === 'playing' ? ICONS.pauseCircle : ICONS.playCircle, () => void listenNow(), false, keyText('listen')),
    btn('listen-next', 'Next paragraph', ICONS.next, () => { listenSkip(1); }, st === null, keyText('next')),
    rate,
    more);
}

let railRate = 1;
const syncRate = () => void loadVoiceSettings().then((v) => {
  const r = RATES.includes(v.rate) ? v.rate : 1;
  if (r !== railRate) { railRate = r; if (isUp() && rail) render(); }
}).catch(() => {});
syncRate();
// Speed changed elsewhere (Settings, the page player): the pill follows.
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.voice) syncRate(); });

function render(): void {
  if (!settings) return;
  const fold = foldForHeader(list());
  folded = fold.folded;
  const buttons: HTMLElement[] = fold.shown.map((it) => {
    if (rail && it.key === 'listen') return playerPill();
    const on = !!it.on?.();
    const b = h('button', { type: 'button', 'data-dock': it.key, 'aria-label': it.name, 'aria-pressed': String(on), class: on ? 'on' : '' });
    b.innerHTML = it.icon;
    if (it.badge) b.append(h('span', { class: 'badge', 'aria-hidden': 'true' }, it.badge > 99 ? '99+' : String(it.badge)));
    b.addEventListener('click', () => { hideTip(); void run(it.run); });
    const mini = rail ? undefined : MINI[it.key]; // the header has no option arrows
    const hint = it.hint;
    b.addEventListener('mouseenter', () => showTip(b, it.name, hint));
    b.addEventListener('mouseleave', () => hideTip());
    b.addEventListener('focus', () => showTip(b, it.name, hint));
    b.addEventListener('blur', () => hideTip());
    if (!mini) return b;
    const more = h('button', { type: 'button', class: `more${miniFor === it.key ? ' open' : ''}`, 'data-more': it.key, 'aria-label': `${mini} options`, 'aria-haspopup': 'dialog' });
    more.innerHTML = ICONS.chevron;
    more.addEventListener('click', (e) => { e.stopPropagation(); toggleMini(it.key, b); });
    more.addEventListener('mouseenter', () => showTip(more, `${mini} options`));
    more.addEventListener('mouseleave', () => hideTip());
    return h('div', { class: 'tool' }, b, more);
  });
  const hideLabel = rail ? 'Close Reader View' : 'Close floating toolbar';
  const hide = h('button', { type: 'button', 'data-dock': 'hide', 'aria-label': hideLabel, class: 'close' });
  hide.innerHTML = ICONS.close;
  hide.addEventListener('click', () => {
    if (rail) { closeOverlay(); return; }
    // Same as the popup's Floating toolbar button: off on every page.
    hideDock();
    void updateSettings((s) => { s.pageToolbar = false; });
  });
  hide.addEventListener('mouseenter', () => showTip(hide, hideLabel));
  hide.addEventListener('mouseleave', () => hideTip());
  if (folded.length) {
    const more = h('button', { type: 'button', 'data-dock': 'more', 'aria-label': 'More tools', 'aria-haspopup': 'menu', 'aria-expanded': String(!menu.hidden && menu.dataset.kind === 'fold') }, iconNode(ph('dots-three', 20)));
    more.style.fontSize = '20px';
    more.addEventListener('click', () => toggleFoldMenu(more));
    more.addEventListener('mouseenter', () => showTip(more, 'More tools'));
    more.addEventListener('mouseleave', () => hideTip());
    buttons.push(more);
  }
  items.replaceChildren(...buttons, h('div', { class: 'sep' }), hide);
  for (const b of items.querySelectorAll('button')) b.addEventListener('mouseleave', leftTip);
  markGuideTrigger();
  floatUpdate?.(); // the buttons were redrawn: keep the guide panel on its (new) button
  // (Not the reading guide's: re-rendering would interrupt a slider drag.)
  if (!menu.hidden && miniFor && miniFor !== 'ruler') renderMini(miniFor);
  sizeItems();
}

// Only one popup at a time: opening one of the dock's closes the others.
function closeOthers(): void {
  popupOpened('dock');
}

// Another popup opened (the full text panel, a selection card): put the dock's away.
onPopupOpened((who) => {
  if (who === 'dock' || !host) return;
  if (menu && !menu.hidden) closeMenu();
  if (settingsBox && !settingsBox.hidden) { closeSettings(); render(); }
});

function closeMenu(): void {
  if (!menu.hidden && miniFor === 'ruler' && rail) lowerDockUnderGuide();
  unfloat();
  destroyGuideControls();
  guidePicking = false;
  guideTrigger()?.setAttribute('aria-expanded', 'false');
  items.querySelector('[data-dock="more"]')?.setAttribute('aria-expanded', 'false');
  const open = !menu.hidden;
  menu.hidden = true;
  if (miniFor) { miniFor = null; items.querySelectorAll('.more.open').forEach((m) => m.classList.remove('open')); }
  // It keeps its look until it has faded out.
  window.clearTimeout(tidyTimer);
  if (open) tidyTimer = window.setTimeout(tidyMenu, 180); else tidyMenu();
}

// The menu ready for its next use: whoever opens it calls this first.
let tidyTimer = 0;
function tidyMenu(): void {
  window.clearTimeout(tidyTimer);
  menu.classList.remove('guide', 'sp', 'slate');
  menu.removeAttribute('role');
  menu.removeAttribute('aria-label');
  menu.removeAttribute('aria-labelledby');
  delete menu.dataset.kind;
  menu.classList.remove('mini');
}

// ---------- mini panels: each tool's own settings, beside the dock ----------

function toggleMini(key: string, anchor: HTMLElement): void {
  if (!menu.hidden && miniFor === key) { closeMenu(); return; }
  closeMenu();
  tidyMenu();
  closeSettings();
  hideTip();
  miniFor = key;
  miniAnchor = anchor;
  menu.classList.add('mini');
  renderMini(key);
  closeOthers();
  menu.hidden = false;
  items.querySelector(`[data-more="${key}"]`)?.classList.add('open');
  // Closing another popup may have redrawn the buttons: place against the one on screen now.
  const now = anchor.isConnected ? anchor : rail && key === 'ruler' ? guideAnchor() : items.querySelector<HTMLElement>(`[data-dock="${key}"]`) ?? anchor;
  if (key === 'ruler') { floatGuide(); markGuideTrigger(); focusGuidePanel(); } else placeBeside(menu, now);
  dock.classList.remove('faded');
}

function row(label: string, ...controls: (Node | string)[]): HTMLElement {
  return h('div', { class: 'row' }, h('span', {}, label), ...controls);
}

function seg<T extends string | number>(name: string, options: [T, string][], value: T, pick: (v: T) => void): HTMLElement {
  return h('div', { class: 'seg', role: 'radiogroup', 'aria-label': name }, ...options.map(([v, text]) => {
    const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === value), class: v === value ? 'on' : '', 'data-value': String(v) }, text);
    b.addEventListener('click', () => pick(v));
    return b;
  }));
}

function swatches<T extends string>(name: string, value: string, pick: (c: T) => void, withNone = false): HTMLElement {
  const opts: { id: string; name: string; rgb?: string }[] = [...TINTS, ...(withNone ? [{ id: 'none', name: 'None (dim the rest of the page)' }] : [])];
  return h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': name }, ...opts.map((t) => {
    const b = h('button', { type: 'button', role: 'radio', class: `sw${t.id === value ? ' on' : ''}${t.rgb ? '' : ' none'}`, 'data-color': t.id, 'aria-label': t.name, 'aria-checked': String(t.id === value), title: t.name });
    if (t.rgb) b.style.setProperty('--c', t.rgb);
    b.addEventListener('click', () => pick(t.id as T));
    return b;
  }));
}

function switchInput(name: string, on: boolean, change: (on: boolean) => void): HTMLInputElement {
  const c = h('input', { type: 'checkbox', 'aria-label': name }) as HTMLInputElement;
  c.checked = on;
  c.addEventListener('change', () => change(c.checked));
  return c;
}

let miniAnchor: HTMLElement | null = null;

function renderMini(key: string): void {
  if (key === 'ruler') renderRulerMini();
  else if (key === 'aa') renderTextMini();
}


// In reading view's header the Reading guide button opens its panel (turning the guide on if it's off).
async function openGuidePanel(): Promise<void> {
  if (!menu.hidden && miniFor === 'ruler') { closeMenu(); return; }
  if (!isRulerOn()) await setRuler(true);
  toggleMini('ruler', guideAnchor());
  render();
  raiseDock(); // above the guide while you adjust it, so the dimming doesn't cover the panel
  focusGuidePanel();
}

// The guide goes back on top of everything once its panel closes.
function lowerDockUnderGuide(): void {
  raiseRuler();
}

function guideAnchor(): HTMLElement {
  return items.querySelector<HTMLElement>('[data-dock="ruler"]') ?? items.querySelector<HTMLElement>('[data-dock="more"]') ?? dock;
}

// Esc in reading view: closes the header's open menu or panel first (true if it did).
export function closeHeaderPopup(): boolean {
  if (!host || !rail) return false;
  if (menu && !menu.hidden) { const guide = miniFor === 'ruler'; closeMenu(); render(); if (guide) guideAnchor().focus({ preventScroll: true }); return true; }
  if (isSettingsOpen()) { dismissSettings(); return true; }
  return false;
}

// A redraw replaces the switches: one that lands mid-glide would snap. So a redraw right
// after a switch flips waits until its thumb has arrived (user, 2026-12-13: toggles snapped).
const SWITCH_MS = 240;
let switchAt = 0;
let rulerRedraw = 0;
let guidePicking = false; // the any-color picker is open
let panelRuler: RulerSettings | null = null; // the options the panel is showing
let rulerSaving = 0; // changes made in it that are still being stored
function renderRulerMini(): void {
  const left = switchAt + SWITCH_MS - performance.now();
  if (left > 0) {
    window.clearTimeout(rulerRedraw);
    rulerRedraw = window.setTimeout(() => { if (menu && !menu.hidden && miniFor === 'ruler') renderRulerMini(); }, left);
    return;
  }
  window.clearTimeout(rulerRedraw);
  const r = panelRuler = settings!.ruler;
  // Redrawing replaces the controls: keep keyboard focus on the same one.
  const had = (root.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-ctl]')?.dataset.ctl;
  destroyGuideControls();
  // Saves (the guide on screen follows). The rows stay in place: a change that needs others shows and folds them (sync).
  const set = (patch: Partial<RulerSettings>) => {
    Object.assign(r, patch);
    sync(true);
    // Write the panel's whole state, so quick changes in a row can't undo each other.
    rulerSaving++;
    void updateSettings((s) => { s.ruler = { ...s.ruler, ...r }; }).then((s) => { settings = s; }).finally(() => { rulerSaving--; });
  };
  const rootNode = () => root;
  const use = <C extends Control>(c: C): C => { guideControls.push(c); return c; };
  const rows = new Map<GuideRow, HTMLElement>();
  const add = (id: GuideRow, el: HTMLElement) => { rows.set(id, el); return el; };
  const range = (id: string, name: string, lim: { min: number; max: number; step: number }, value: number, unit: string, apply: (v: number) => void, text?: (v: number) => string) =>
    use(slider(id, name, lim, value, unit, rootNode, apply, text));
  const toggle = (id: string, label: string, on: boolean, change: (on: boolean) => void) => use(switchRow(id, label, on, rootNode, (v) => { switchAt = performance.now(); change(v); })).el;
  // Everything upfront: the guide itself is the preview.
  const L = GUIDE_LABELS; // one spec with the popup's Reading guide card
  const close = h('button', { type: 'button', class: 'g-close', 'aria-label': 'Close', title: 'Close (Esc)' }, iconNode(ICONS.close));
  close.addEventListener('click', () => { closeMenu(); render(); guideTrigger()?.focus({ preventScroll: true }); });
  const icon = h('span', { class: 'g-icon', 'aria-hidden': 'true' });
  icon.innerHTML = ICONS.lineGuide;
  menu.classList.add('guide'); // one layout for the guide panel, from the dock or the header
  menu.classList.add('sp', 'slate'); // shadcn-style components, Clean Slate tokens
  ensureFonts();
  menu.setAttribute('role', 'dialog');
  menu.removeAttribute('aria-label');
  menu.setAttribute('aria-labelledby', 'lucid-guide-title');
  const title = h('strong', { id: 'lucid-guide-title' }, 'Reading guide');
  const hint = h('p', { class: 'g-hint' }, guideHint(r));
  // Width and Height belong to the mode: each remembers its own.
  const width = range('lg-width', L.width, RULER_LIMITS.width, r[widthKey(r)], 'px', (v) => { if (v !== r[widthKey(r)]) set({ [widthKey(r)]: v }); }, widthText);
  const height = range('lg-height', L.height, RULER_LIMITS.height, r[heightKey(r)], 'px', (v) => { if (v !== r[heightKey(r)]) set({ [heightKey(r)]: v }); });
  const tints = use(radioGroup<string>('lg-color', 'Tint color', TINTS.map((t) => ({ value: t.id, title: t.name, css: { '--c': t.rgb } })), isHex(r.color) ? null : r.color, rootNode,
    (color) => { if (color === r.color) return; guidePicking = false; set({ color: color as RulerSettings['color'] }); }, 'swatches', 'sw'));
  // Any color: the first click uses the last color picked (or starts from the current tint) and opens the picker.
  const hexNow = () => (isHex(r.color) ? r.color : r.customColor ?? (`#${guideRgb(r.color).split(', ').map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` as const));
  const picker = colorPicker('Tint color', hexNow(), (hex) => set({ color: hex as RulerSettings['color'], customColor: hex as `#${string}` }));
  const any = h('button', { type: 'button', class: 'cp-any', 'data-ctl': 'lg-any', title: L.any, 'aria-label': L.any, 'aria-controls': 'lucid-guide-pick' });
  any.addEventListener('click', () => {
    guidePicking = !(guidePicking && isHex(r.color));
    const color = hexNow();
    picker.set(color);
    set({ color, customColor: color });
  });
  const pick = h('div', { class: 'g-pick', id: 'lucid-guide-pick' }, picker.el);
  menu.replaceChildren(
    h('div', { class: 'g-head' }, icon, title, close),
    // By priority: on/off, the mode, its size, how it looks, then how it moves.
    toggle('lg-show', L.show, isRulerOn(), (on) => void run(async () => { await setRuler(on); if (rail) raiseDock(); })),
    h('div', { class: 'row g-kind' }, use(radioGroup<RulerSettings['style']>('lg-kind', L.kind, [{ value: 'ruler', text: L.line }, { value: 'focus', text: L.focus }], r.style, rootNode, (style) => { if (style !== r.style) set({ style }); }, 'seg', 'seg-item')).el),
    hint,
    row(L.width, width.el),
    row(L.height, height.el),
    add('color', row(L.color, h('div', { class: 'g-tints' }, tints.el, any))),
    add('pick', pick),
    add('strength', row(L.strength, range('lg-strength', L.strength, RULER_LIMITS.opacity, r.opacity, '%', (opacity) => set({ opacity })).el)),
    add('dimming', row(L.dimming, range('lg-dimming', L.dimming, RULER_LIMITS.dimness, r.dimness, '%', (dimness) => set({ dimness })).el)),
    toggle('lg-follow', L.follow, r.mode === 'follow', (on) => set({ mode: on ? 'follow' : 'fixed' })),
    add('position', row(L.position, range('lg-position', L.position, RULER_LIMITS.position, r.position, '%', (position) => set({ position })).el)),
  );
  // Shows the rows these settings need; animated, the panel's height glides with them.
  function sync(animate: boolean): void {
    const move = animate && !reducedMotion();
    const shown = new Set(guideRows(r, guidePicking));
    for (const [id, el] of rows) showRow(el, shown.has(id), move);
    const text = guideHint(r);
    if (hint.textContent !== text) { hint.textContent = text; if (animate) hint.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' }); }
    width.set(r[widthKey(r)]);
    height.set(r[heightKey(r)]);
    const own = isHex(r.color);
    if (own) { tints.set(null); any.style.setProperty('--any', r.color); }
    any.classList.toggle('on', own);
    any.setAttribute('aria-pressed', String(own));
    any.setAttribute('aria-expanded', String(shown.has('pick')));
  }
  sync(false);
  if (had) focusControl(had);
}

// ---------- Reading guide panel: keyboard, focus and placement (pilot: Zag.js + Floating UI) ----------

let guideControls: Control[] = [];
let floatUpdate: (() => void) | null = null;
let floatStop: (() => void) | null = null;

function destroyGuideControls(): void {
  for (const c of guideControls) c.destroy();
  guideControls = [];
}

// Puts the keyboard on one of the header's buttons (a panel it opened has just closed).
// Reader View's shortcuts (shared/readerkeys.ts): the same as clicking each tool.
export async function runReaderKey(k: ReaderKey): Promise<void> {
  const panel = (tab: 'contents' | 'highlights') => (readerPanelTab() === tab ? closeReaderSide() : openReaderPanel(tab));
  switch (k) {
    case 'help': return openSettingsWindow('shortcuts');
    case 'outline': return panel('contents');
    case 'highlights': return panel('highlights');
    case 'appearance': toggleTypography(); if (!isTypographyOpen()) focusHeaderTool('aa'); return;
    case 'settings': return run(() => toggleSettings());
    case 'remove': return toggleRemoving();
    case 'fullscreen': return toggleFullScreen();
    case 'listen': return listenNow();
    case 'next': return listenSkip(1);
    case 'previous': return listenSkip(-1);
  }
}

export function focusHeaderTool(key: string): void {
  if (!isUp()) return;
  (items.querySelector<HTMLElement>(`[data-dock="${key}"]`) ?? items.querySelector<HTMLElement>('[data-dock="more"]'))?.focus({ preventScroll: true });
  hideTip(); // it would cover what's under the button
}

// The button that opens the guide panel: the header's Reading guide button, or the dock arrow.
function guideTrigger(): HTMLElement | null {
  if (!items) return null;
  return rail ? guideAnchor() : items.querySelector<HTMLElement>('[data-more="ruler"]');
}

function markGuideTrigger(): void {
  const t = guideTrigger();
  if (!t || t === dock) return;
  const open = !!menu && !menu.hidden && miniFor === 'ruler';
  t.setAttribute('aria-haspopup', 'dialog');
  // In the header it opens a panel (aria-expanded); "on" is shown by the panel's own switch.
  if (rail) t.removeAttribute('aria-pressed');
  t.setAttribute('aria-expanded', String(open));
  if (open) t.setAttribute('aria-controls', menu.id); else t.removeAttribute('aria-controls');
}

// The focusable part of a control: a switch or radio's input, a slider's thumb.
function focusControl(id: string): void {
  const box = menu.querySelector<HTMLElement>(`[data-ctl="${id}"]`);
  const radio = box?.querySelector<HTMLInputElement>('input[type=radio]:checked') ?? box?.querySelector<HTMLInputElement>('input[type=radio]');
  (radio ?? (box instanceof HTMLButtonElement ? box : box?.querySelector<HTMLElement>('[role=slider], input')))?.focus({ preventScroll: true });
}

function focusGuidePanel(): void {
  if (menu.hidden || miniFor !== 'ruler') return;
  focusControl('lg-show');
}

function guideFocusables(): HTMLElement[] {
  // One stop per control: radio groups are entered at their checked option.
  return [...menu.querySelectorAll<HTMLElement>('button, input, [role=slider]')].filter((el) => {
    if (el.closest('[hidden], [inert]')) return false; // rows of the other mode
    if (el instanceof HTMLInputElement && el.type === 'radio') {
      const group = [...el.closest('[data-ctl]')!.querySelectorAll<HTMLInputElement>('input[type=radio]')];
      return el.checked || (el === group[0] && !group.some((o) => o.checked)); // no tint chosen (any color is): its first
    }
    if (el.hidden || (el instanceof HTMLInputElement && el.type === 'hidden')) return false; // a slider's form value
    return !(el as HTMLButtonElement).disabled && el.tabIndex >= 0;
  });
}

// Tab stays inside the open panel; Esc closes it and returns to its button.
function onGuideKey(e: KeyboardEvent): void {
  if (menu.hidden || miniFor !== 'ruler') return;
  if (e.key === 'Escape') {
    if (rail) return; // reading view's own Esc handling closes it (closeHeaderPopup)
    e.preventDefault();
    closeMenu();
    guideTrigger()?.focus({ preventScroll: true });
    return;
  }
  if (e.key !== 'Tab') return;
  const list = guideFocusables();
  if (!list.length) return;
  const i = list.indexOf(root.activeElement as HTMLElement);
  const next = e.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : (i === -1 || i === list.length - 1 ? 0 : i + 1);
  e.preventDefault();
  list[next].focus({ preventScroll: true });
}

// Floating UI keeps the panel attached to its button: below the header button
// in reading view; beside the dock (facing the middle of the window) on a page.
// It follows resizes and scrolling, flips when there's no room, stays 8px inside
// the window and scrolls inside when the window is too short.
function guidePlacement(r: DOMRect): Placement {
  if (rail) return 'bottom';
  if (isFlat()) return r.top + r.height / 2 > window.innerHeight / 2 ? 'top' : 'bottom';
  return r.left + r.width / 2 > window.innerWidth / 2 ? 'left' : 'right';
}

function floatGuide(): void {
  unfloat();
  // The header redraws its buttons (resize, theme): always measure the one on screen now.
  const reference = {
    getBoundingClientRect: () => (rail ? guideAnchor() : guideTrigger()?.closest<HTMLElement>('.tool') ?? guideTrigger() ?? dock).getBoundingClientRect(),
    contextElement: dock,
  };
  const update = () => {
    if (menu.hidden || miniFor !== 'ruler') return;
    void computePosition(reference, menu, {
      strategy: 'fixed',
      placement: guidePlacement(reference.getBoundingClientRect()),
      middleware: [
        offset(10),
        flip({ padding: 8 }),
        shift({ padding: 8 }),
        size({ padding: 8, apply: ({ availableHeight }) => { menu.style.maxHeight = `${Math.max(160, Math.floor(availableHeight))}px`; } }),
      ],
    }).then(({ x, y }) => { menu.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`; });
  };
  floatUpdate = update;
  floatStop = autoUpdate(reference, menu, update);
}

function unfloat(): void {
  floatStop?.();
  floatStop = null;
  floatUpdate = null;
  if (menu) menu.style.maxHeight = '';
}

function themeSelect(value: Theme, pick: (t: Theme) => void): HTMLElement {
  const sel = h('select', { class: 'theme-select', 'aria-label': 'Theme' }) as HTMLSelectElement;
  for (const [v, label] of THEMES) sel.append(new Option(label, v, false, v === value));
  sel.addEventListener('change', () => pick(sel.value as Theme));
  return sel;
}

function presetSelect(): HTMLElement {
  const sel = h('select', { class: 'theme-select', 'aria-label': 'Preset', 'data-preset-select': '' }) as HTMLSelectElement;
  const cur = currentPreset();
  for (const p of settings!.presets) sel.append(new Option(p.name, p.id, false, p.id === cur));
  sel.addEventListener('change', () => void run(async () => { await openWith(sel.value); renderTextMini(); }));
  return sel;
}

function renderTextMini(): void {
  const t = currentTypography();
  if (!t) {
    const b = h('button', { type: 'button', class: 'link' }, 'Open Reader View');
    b.addEventListener('click', () => void run(async () => { await openWith(); renderMini('aa'); }));
    menu.replaceChildren(menuTitle('Text'), h('div', { class: 'note' }, 'Text settings apply in Reader View.'), b);
    return;
  }
  const step = (name: string, value: string, dec: () => void, inc: () => void) => {
    const minus = h('button', { type: 'button', 'aria-label': `Smaller ${name}`, 'data-step': `${name}-` }, '−');
    const plus = h('button', { type: 'button', 'aria-label': `Larger ${name}`, 'data-step': `${name}+` }, '+');
    minus.addEventListener('click', dec);
    plus.addEventListener('click', inc);
    return h('div', { class: 'step' }, minus, h('output', {}, value), plus);
  };
  // Narrow, Standard, Wide, Full in order (Full is 0, so it sorts last here).
  const widthStep = (w: number, by: number) => { const i = PAGE_WIDTHS.findIndex(([, x]) => x === w); return PAGE_WIDTHS[Math.max(0, Math.min(PAGE_WIDTHS.length - 1, (i < 0 ? 1 : i) + by))][1]; };
  const clamp = (v: number, l: { min: number; max: number }) => Math.max(l.min, Math.min(l.max, Math.round(v * 100) / 100));
  const tweak = (patch: Parameters<typeof tweakTypography>[0]) => { tweakTypography(patch); renderTextMini(); };
  const all = h('button', { type: 'button', class: 'link' }, 'All text settings');
  all.addEventListener('click', () => { closeMenu(); toggleTypography(true); render(); });
  all.title = 'Opens beside the dock';
  menu.replaceChildren(
    menuTitle('Text · this page'),
    row('Preset', presetSelect()),
    row('Size', step('size', `${t.fontSize}px`, () => tweak({ fontSize: clamp(t.fontSize - 1, LIMITS.fontSize) }), () => tweak({ fontSize: clamp(t.fontSize + 1, LIMITS.fontSize) }))),
    row('Line spacing', step('spacing', t.lineHeight.toFixed(1), () => tweak({ lineHeight: clamp(t.lineHeight - 0.1, LIMITS.lineHeight) }), () => tweak({ lineHeight: clamp(t.lineHeight + 0.1, LIMITS.lineHeight) }))),
    row('Page width', step('width', PAGE_WIDTHS.find(([, x]) => x === t.width)?.[0] ?? `${lineLength()} ch`, () => tweak({ width: widthStep(t.width, -1) }), () => tweak({ width: widthStep(t.width, 1) }))),
    ...(lineLength() > COMFY_LINE ? [h('div', { class: 'note' }, 'Long lines can be harder to follow.')] : []),
    row('Theme', themeSelect(t.theme, (theme) => tweak({ theme }))),
    all,
  );
}

// A small menu's title with its × (like every Lucid popup: ×, Esc or a click outside closes it).
function menuTitle(text: string, icon?: string): HTMLElement {
  const x = h('button', { type: 'button', class: 'm-close', 'aria-label': `Close ${text.replace(/ · .*$/, '')}`, title: 'Close (Esc)' }, iconNode(ICONS.close));
  x.addEventListener('click', () => { const a = miniAnchor; closeMenu(); render(); a?.focus({ preventScroll: true }); });
  const ic = icon ? [h('span', { class: 'm-icon', 'aria-hidden': 'true' }, iconNode(icon))] : [];
  return h('div', { class: 'title has-x m-head' }, ...ic, h('strong', {}, text), x);
}

function onOutside(e: Event): void {
  if (e.composedPath().includes(host!)) return;
  if (!menu.hidden) closeMenu();
}

// ---------- settings (an extension page in a frame, so keys never touch the page) ----------

// The popup's gear (user, 2026-12-18): the same Settings window, on the page. Without the
// floating toolbar or Reader View it opens on its own ("solo"), and the host goes away again when it closes.
let solo = false;
// `back`: what opened it, which gets the keyboard back when it closes (a link in a card or a menu).
let settingsBack: HTMLElement | null = null;
export async function openSettingsWindow(pane?: string, back?: HTMLElement | null): Promise<void> {
  if (isOpen() && !isUp()) await showRail();
  if (!isUp()) {
    if (showing || document.getElementById(HOST_ID)) return;
    solo = true;
    await build(false);
    dock.style.display = 'none';
  }
  closeHeaderPopup();
  if (settingsBox.hidden) { await toggleSettings(pane); settingsBack = back ?? null; }
}

function endSolo(): void {
  if (!solo) return;
  solo = false;
  if (dock) dock.style.display = '';
}

async function toggleSettings(pane?: string): Promise<void> {
  if (!settingsBox.hidden) { closeSettings(); return; }
  closeMenu();
  hideTip();
  // A one-time token proves the frame was opened by Lucid, not framed by a site.
  const res = await chrome.runtime.sendMessage({ type: 'lucid:settingsToken' }) as { token?: string } | undefined;
  if (!res?.token) throw new Error("Couldn't open settings.");
  const close = h('button', { type: 'button', 'aria-label': 'Close settings', title: 'Close' });
  close.innerHTML = ICONS.close;
  close.addEventListener('click', dismissSettings);
  settingsFrame = h('iframe', { title: 'Lucid settings', allow: 'language-model', src: chrome.runtime.getURL(`options.html?embed=1${pane ? `&pane=${pane}` : ''}#${res.token}`) }) as HTMLIFrameElement;
  // The keyboard starts in it.
  settingsFrame.addEventListener('load', () => settingsFrame?.focus({ preventScroll: true }), { once: true });
  closeOthers();
  modal(true); // before the frame goes in: moving a frame reloads it
  settingsBox.replaceChildren(h('header', {}, close), settingsFrame);
  scrim.hidden = settingsBox.hidden = false;
  dock.classList.remove('faded');
}

// While Settings is up, nothing behind it can be reached: not by the mouse (the dimmed layer), the keyboard or a
// screen reader. The guide and its Turn off button go under it, and come back after.
let above: HTMLElement[] = [], inerted: HTMLElement[] = [];
function modal(on: boolean): void {
  if (on) {
    above = [];
    for (let el = host!.nextElementSibling; el; el = el.nextElementSibling) if (['lucid-ruler-host', 'lucid-guide-off-host'].includes(el.id)) above.push(el as HTMLElement);
    host!.before(...above);
    inerted = [dock, document.body, ...['lucid-reader-host', 'lucid-page-tools-host', 'lucid-page-panel-host'].map((id) => document.getElementById(id))].filter((el): el is HTMLElement => !!el && !el.inert);
    for (const el of inerted) el.inert = true;
  } else {
    for (const el of inerted) el.inert = false;
    if (host?.isConnected) host.after(...above.filter((el) => el.isConnected));
    above = []; inerted = [];
  }
}

// For the first-time tips (tour.ts): the header's tools, and whether something opened from them.
export function headerTools(): HTMLElement | null { return isUp() && rail && items?.childElementCount ? items : null; }
export function isHeaderPopupOpen(): boolean { return isSettingsOpen() || (!!host && !!menu && !menu.hidden); }

export function isSettingsOpen(): boolean {
  return !!host && !!settingsBox && !settingsBox.hidden;
}

// Closed by the reader (×, Esc or a click outside): the keyboard goes back to the gear.
function dismissSettings(): void {
  const back = settingsBack;
  closeSettings();
  render();
  if (back?.isConnected) back.focus({ preventScroll: true });
  else if (!solo) focusHeaderTool(back?.dataset.dock ?? 'settings'); // the header redraws its buttons
}

// Reader View is about to open: Settings goes first, so it doesn't leave the page behind it switched off.
export function closeSettingsWindow(): void {
  if (isSettingsOpen()) closeSettings();
}

// Settings asked to start over (after clearing data): a new token, since each works once.
async function reloadSettings(): Promise<void> {
  const res = await chrome.runtime.sendMessage({ type: 'lucid:settingsToken' }) as { token?: string } | undefined;
  if (settingsFrame && res?.token) settingsFrame.src = chrome.runtime.getURL(`options.html?embed=1&r=${Date.now()}#${res.token}`);
}

let settingsDirty = false;
function closeSettings(): void {
  if (!settingsBox || settingsBox.hidden) return;
  scrim.hidden = settingsBox.hidden = true;
  modal(false);
  settingsDirty = false;
  settingsBack = null;
  settingsFrame = null;
  // Empty it once it has faded out.
  window.setTimeout(() => { if (settingsBox.hidden) settingsBox.replaceChildren(); }, 220);
  // Opened on its own from the popup: nothing else to keep on the page.
  if (solo) { const wasSolo = host; window.setTimeout(() => { if (solo && host === wasSolo && settingsBox.hidden) { endSolo(); removeHost(); } }, 220); }
}

async function openWith(presetId?: string): Promise<void> {
  if (isOpen()) { if (presetId) applyPreset(presetId); return; }
  const article = extractArticle();
  if (!article) { showNotice(NO_ARTICLE, { label: 'Try again', run: () => void run(() => openWith(presetId)) }); return; }
  await openOverlay(article, presetId);
}

// Runs a dock action and shows any error (e.g. no article) next to the dock.
async function run(fn: () => void | Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    say(String((err as Error)?.message ?? err));
  }
  render();
}

// Dock messages are problems (no article here, and so on): a red icon with the words.
function say(text: string): void {
  hideTip();
  const ico = h('span', { class: 'ico' });
  ico.innerHTML = TONE_ICONS.alert; // fixed markup
  msg.replaceChildren(ico, h('span', {}, text));
  msg.hidden = false;
  placeBeside(msg, dock);
  window.clearTimeout(msgTimer);
  msgTimer = window.setTimeout(() => { msg.hidden = true; }, 3500);
}

// ---------- tooltips ----------

// A button just clicked shows no tooltip until the pointer leaves it: the panel it opened is
// right there, and the tip would cover its title and close button. (The button may have been
// redrawn since, so it's known by its key.)
let quietKey: string | null = null;
const keyOf = (el: Element | null | undefined) => (el as HTMLElement | null)?.dataset?.dock ?? (el as HTMLElement | null)?.dataset?.more ?? null;
function quietTips(e: Event): void {
  const k = keyOf((e.target as Element).closest?.('button'));
  if (!k) return;
  quietKey = k;
  hideTip();
}
function leftTip(e: Event): void {
  if (keyOf(e.currentTarget as Element) === quietKey) quietKey = null;
}

function showTip(anchor: HTMLElement, text: string, hint?: string): void {
  if (dragging) return;
  if (quietKey && keyOf(anchor) === quietKey) return;
  tip.replaceChildren(text, ...(hint ? [h('span', { class: 'key' }, hint)] : []));
  placeBeside(tip, anchor);
  tip.classList.add('show');
}

function hideTip(): void {
  tip.classList.remove('show');
}

function dotTip(): void {
  if (rail) return;
  showTip(dot, expanded ? 'Hide tools' : 'Show tools', 'drag to move');
}

// Puts a floating element beside an anchor, on the side with more room.
// A flat dock (top or bottom edge) puts things above or below it instead.
function placeBeside(el: HTMLElement, anchor: HTMLElement): void {
  const { x, y } = besideRect(anchor.getBoundingClientRect(), el.offsetWidth, el.offsetHeight, isFlat());
  el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
}

export function isFlat(): boolean {
  return !!dock && dock.classList.contains('h');
}

// Where a box of w x ht goes beside anchor r, on the side facing the middle of the window.
export function besideRect(r: DOMRect, w: number, ht: number, flat: boolean): { x: number; y: number } {
  const W = window.innerWidth, H = window.innerHeight;
  let x: number, y: number;
  if (flat) {
    const above = r.top + r.height / 2 > H / 2;
    y = above ? r.top - ht - 10 : r.bottom + 10;
    x = r.left + r.width / 2 - w / 2;
  } else {
    const leftSide = r.left + r.width / 2 > W / 2;
    x = leftSide ? r.left - w - 10 : r.right + 10;
    y = r.top + r.height / 2 - ht / 2;
  }
  x = Math.max(8, Math.min(W - w - 8, x));
  y = Math.max(8, Math.min(H - ht - 8, y));
  return { x: Math.round(x), y: Math.round(y) };
}

// Where the dock's Text button is (for the full text panel to sit beside it).
export function dockAnchor(key: string): DOMRect | null {
  if (!isUp()) return null;
  const b = items.querySelector<HTMLElement>(`[data-dock="${key}"]`);
  const r = b && dock.classList.contains('expanded') ? b.getBoundingClientRect() : dot.getBoundingClientRect();
  return r.width ? r : null;
}

// ---------- position ----------

const DOT = SIZE - 2 * PAD;       // dot diameter
const HALF = DOT / 2 + PAD + 1;   // dot center to the dock's outer edge (incl. border)

function defaultPos(): DockPos {
  return { x: window.innerWidth - GAP - HALF, y: window.innerHeight / 2 };
}

// Keep the whole dot on screen (e.g. after the window shrinks).
function clampPos(p: DockPos): DockPos {
  const W = window.innerWidth, H = window.innerHeight;
  return {
    x: Math.max(GAP + HALF, Math.min(W - GAP - HALF, p.x)),
    y: Math.max(GAP + HALF, Math.min(H - GAP - HALF, p.y)),
  };
}

function place(): void {
  if (!host) return;
  const W = window.innerWidth, H = window.innerHeight;
  if (rail) { placeRail(W); return; }
  const c = clampPos(pos);
  // Lie flat near the top or bottom edge, stand up near the sides.
  const flat = Math.min(c.y, H - c.y) < Math.min(c.x, W - c.x);
  dock.classList.toggle('h', flat);
  sizeItems();
  // Unfold away from the nearest edge in that direction. The dot itself never
  // moves: the dock is anchored at the dot's near side.
  const need = itemsLength() + GAP;
  const s = dock.style;
  if (flat) {
    const right = W - (c.x + HALF), left = c.x - HALF;
    const rev = right < need && left > right;
    dock.classList.toggle('left', rev);
    dock.classList.remove('up');
    s.top = `${Math.round(c.y - HALF)}px`; s.bottom = 'auto';
    if (rev) { s.left = 'auto'; s.right = `${Math.round(W - c.x - HALF)}px`; }
    else { s.right = 'auto'; s.left = `${Math.round(c.x - HALF)}px`; }
  } else {
    const below = H - (c.y + HALF), above = c.y - HALF;
    const up = below < need && above > below;
    dock.classList.toggle('up', up);
    dock.classList.remove('left');
    s.right = 'auto'; s.left = `${Math.round(c.x - HALF)}px`;
    if (up) { s.top = 'auto'; s.bottom = `${Math.round(H - c.y - HALF)}px`; }
    else { s.bottom = 'auto'; s.top = `${Math.round(c.y - HALF)}px`; }
  }
  if (!msg.hidden) placeBeside(msg, anchorEl());
  if (!menu.hidden && miniFor === 'ruler') floatUpdate?.();
}

// The header spans the window; its contents line up with the text column.
function placeRail(W: number): void {
  dock.classList.remove('left', 'up');
  dock.classList.add('h');
  const c = readerPalette();
  if (c) { // the bar matches the page
    railColors = c;
    dock.style.setProperty('--bar-bg', c.bg);
    dock.style.setProperty('--bar-line', c.line);
  }
  // The logo gives way before the tools do. The room left for it also has to take Turn off guide (ruler.ts).
  const room = W - 32 - items.offsetWidth;
  dock.classList.toggle('no-brand', room < 84);
  tone();
  if (!msg.hidden) placeBeside(msg, anchorEl());
}

// The tools' colors, from the page's (built-in or custom) and how far the Focus window dims it.
const TONES = ['--t-fill', '--t-ink', '--t-hover', '--t-hover-ink', '--t-bare', '--t-accent', '--t-accent-ink', '--t-on-accent'];
let railColors: ThemeColors | null = null;
function tone(): void {
  if (!rail || !railColors) return;
  const t = toolbarTones(railColors, Number(dock.style.getPropertyValue('--dim')) || 0);
  [t.fill, t.ink, t.hover, t.hoverInk, t.bare, t.accent, t.accentInk, t.onAccent].forEach((v, i) => dock.style.setProperty(TONES[i], v));
}

// The header darkens with the page around the Focus window. `animate`: glide with the guide's own
// dimming (a change of mode or amount), or switch at once (the guide going on or off).
function showDim(dim: string | null, animate: boolean): void {
  if (!host || !dock) return;
  const on = rail && dim !== null;
  if (!animate) dock.classList.add('snap');
  dock.classList.toggle('dimmed', on);
  if (on) dock.style.setProperty('--dim', dim); else dock.style.removeProperty('--dim');
  tone();
  if (!animate) { void dock.offsetWidth; dock.classList.remove('snap'); }
}

// Popovers sit beside the dot on the dock, and under Settings in the header (no dot there).
function anchorEl(): HTMLElement {
  return rail ? (items.querySelector<HTMLElement>('[data-dock="settings"]') ?? dock) : dot;
}

async function loadPos(): Promise<DockPos> {
  const p = (await chrome.storage.local.get(KEY))[KEY] as (Partial<DockPos> & { edge?: string; offset?: number }) | undefined;
  if (p && typeof p.x === 'number' && typeof p.y === 'number') return { x: p.x, y: p.y };
  if (p?.edge) {
    // Saved by the earlier edge-snapping dock: start from the same spot.
    const W = window.innerWidth, H = window.innerHeight, o = p.offset ?? 0.5;
    const e = GAP + HALF;
    return p.edge === 'left' ? { x: e, y: o * H } : p.edge === 'right' ? { x: W - e, y: o * H }
      : p.edge === 'top' ? { x: o * W, y: e } : { x: o * W, y: H - e };
  }
  return defaultPos();
}

// Click the dot = lock open / unlock. Drag it = move the dock anywhere; it stays where you drop it.
function dragBehavior(): void {
  let start: { px: number; py: number; x: number; y: number } | null = null;
  let moved = false;
  let frame = 0;
  dot.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || rail) return;
    const c = clampPos(pos);
    start = { px: e.clientX, py: e.clientY, x: c.x, y: c.y };
    moved = false;
    try { dot.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
  });
  dot.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.px, dy = e.clientY - start.py;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    if (!moved) {
      moved = true;
      dragging = true;
      hideTip();
      closeMenu();
      closeSettings();
      if (isTypographyOpen()) toggleTypography(false);
      dock.classList.add('dragging');
      expand(false);
    }
    pos = clampPos({ x: start.x + dx, y: start.y + dy });
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; place(); });
  });
  const end = () => {
    if (!start) return;
    start = null;
    if (!moved) return;
    cancelAnimationFrame(frame);
    frame = 0;
    dock.classList.remove('dragging');
    place();
    void chrome.storage.local.set({ [KEY]: pos });
    expand(expanded); // back to how it was before the drag
    window.setTimeout(() => { dragging = false; }, 50);
  };
  dot.addEventListener('pointerup', end);
  dot.addEventListener('pointercancel', end);
  dot.addEventListener('click', (e) => {
    if (moved) { moved = false; e.preventDefault(); return; }
    if (rail) return; // the header's logo is just a logo
    expanded = !expanded;
    expand(expanded);
    void chrome.storage.local.set({ [DOCK_EXPANDED_KEY]: expanded });
    dotTip();
  });
}

// ---------- fade while reading ----------

// Only the reading-view header gets out of the way (slides up while you
// scroll down). The floating dock stays fully visible at all times.
// The header used to slide away while you scrolled; now it stays put.
function fade(): void {
  /* nothing fades */
}

function unfade(): void {
  dock?.classList.remove('faded');
  armIdle();
}

function armIdle(): void {
  window.clearTimeout(idleTimer);
  // The header only goes away when you scroll down, not just because time passed.
  idleTimer = window.setTimeout(() => { if (!rail) fade(); }, IDLE_FADE_MS);
}

let lastScroll = 0;

function onMouseMove(): void {
  // The header stays away while you're scrolling (a trackpad nudges the
  // pointer too); it comes back once the pointer really moves.
  if (rail && Date.now() - lastScroll < 600) return;
  if (dock.classList.contains('faded')) dock.classList.remove('faded');
  armIdle();
}

function onReading(e: Event): void {
  // The top toolbar comes back when you scroll up (looking for it).
  if (rail && e instanceof WheelEvent && e.deltaY < 0) { unfade(); return; }
  lastScroll = Date.now();
  fade();
}

function onKeyReading(e: KeyboardEvent): void {
  // Esc anywhere on the page closes an open dock menu or the settings window.
  // (In reading view, reading view's own Esc handling does this.)
  if (e.key === 'Escape' && !rail && menu && !menu.hidden) { const a = miniAnchor; closeMenu(); render(); a?.focus({ preventScroll: true }); return; }
  if (e.key === 'Escape' && !rail && isSettingsOpen()) { dismissSettings(); return; }
  if (rail && ['ArrowUp', 'PageUp', 'Home', 'k'].includes(e.key)) { unfade(); return; }
  if ([' ', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'j', 'k'].includes(e.key)) fade();
}
