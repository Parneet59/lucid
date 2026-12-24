import { chevron } from '../shared/chevron';
// Lucid's icons: Hugeicons Stroke Rounded (free set), inline SVG in currentColor (see scripts/hugeicons.mjs).
// Line height and letter spacing (row icons and option previews) have no Hugeicons match, so they're drawn
// here with the same stroke (1.5 on a 24 grid, round caps).
import { ph } from '../shared/hugeicons';

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  read: ph('file-text'), // Reader View: the page as just its text (user's pick, 2026-12-21)
  presets: ph('stack'),
  guide: ph('guide-line'),
  text: ph('text-t'),
  outline: ph('list-bullets'),
  settings: ph('gear-six'),
  fullScreen: ph('full-screen'),
  exitFullScreen: ph('exit-full-screen'),
  sidebar: ph('sidebar-simple'),
  close: ph('x'),
  check: ph('check'),
  playCircle: ph('play-circle-fill'),
  pauseCircle: ph('pause-circle-fill'),
  skipBack: ph('skip-back'),
  skipFwd: ph('skip-forward'),
  lineGuide: ph('guide-line'),
  sun: ph('sun'),
  swatch: ph('swatch'),
  palette: ph('palette'),
  textSize: ph('text-aa'),
  fontBox: ph('text-a-underline'),
  // The user's own designs: an up-down arrow beside three lines, and an A over a left-right arrow.
  lineHeight: svg('<path d="M6 4v16M3.5 6.5 6 4l2.5 2.5M3.5 17.5 6 20l2.5-2.5M11 7h9M11 12h9M11 17h9"/>'),
  letterSpacing: svg('<path d="m8.5 13.5 3.5-9.5 3.5 9.5M9.75 10.25h4.5M4 19.5h16M6.5 17 4 19.5 6.5 22M17.5 17l2.5 2.5-2.5 2.5"/>'),
  // Page width: a page edge on each side with an arrow between; the options are lines of text, narrow to full.
  pageWidth: svg('<path d="M3 4v16M21 4v16M7 12h10M9.5 9.5 7 12l2.5 2.5M14.5 9.5 17 12l-2.5 2.5"/>'),
  pw1: svg('<path d="M9 7h6M9 12h6M9 17h6"/>'),
  pw2: svg('<path d="M7 7h10M7 12h10M7 17h10"/>'),
  pw3: svg('<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>'),
  pw4: svg('<path d="M2 4v16M22 4v16M5 7h14M5 12h14M5 17h14"/>'),
  lh1: svg('<path d="M4 8h16M4 12h16M4 16h16"/>'),
  lh2: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
  lh3: svg('<path d="M4 3.5h16M4 12h16M4 20.5h16"/>'),
  ls1: svg('<path d="m9 16 3-8 3 8M10.1 13.4h3.8M6 6v12M18 6v12"/>'),
  ls2: svg('<path d="m9 16 3-8 3 8M10.1 13.4h3.8M3.8 6v12M20.2 6v12"/>'),
  ls3: svg('<path d="m9 16 3-8 3 8M10.1 13.4h3.8M1.5 6v12M22.5 6v12"/>'),
  listTree: ph('tree-view'),
  image: ph('image'),
  video: ph('video-camera'),
  link: ph('link'),
  underline: ph('text-underline'),
  audioLines: ph('waveform'),
  highlighter: ph('highlighter'),
  accessibility: ph('person-arms-spread'),
  motion: ph('prohibit'), // user's reference: a circle with a slash
  cursor: ph('cursor'),
  chevronRight: chevron('right'),
  back: chevron('left'),
  copy: ph('copy'),
  download: ph('download-simple'),
  sound: ph('speaker-high'),
  stopSq: ph('stop'),
  listen: ph('speaker-high'),
  chevron: chevron('down'),
  play: ph('play'),
  pause: ph('pause'),
  prev: ph('skip-back'),
  next: ph('skip-forward'),
  restart: ph('arrow-counter-clockwise'),
  broom: ph('broom'), // Remove distractions
  spark: ph('sparkle'),
  trash: ph('trash'),
  print: ph('printer'),
  notePencil: ph('note-pencil'),
};
