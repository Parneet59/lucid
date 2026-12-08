// Small stroke icons (24px grid, drawn in currentColor), so the controls read at a glance.
const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  // open book
  read: svg('<path d="M3 5.5c2.8-1 5.8-.8 9 1.2 3.2-2 6.2-2.2 9-1.2v13c-2.8-1-5.8-.8-9 1.2-3.2-2-6.2-2.2-9-1.2z"/><path d="M12 6.7v13"/>'),
  // stacked swatches
  presets: svg('<path d="m12 3 9 4.5-9 4.5-9-4.5z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>'),
  // a highlighted line between two text lines
  guide: svg('<path d="M4 4.5h16M4 19.5h16"/><rect x="2.5" y="9" width="19" height="6" rx="2" fill="currentColor" fill-opacity=".18"/>'),
  // capital T with baseline
  text: svg('<path d="M5 7V5h14v2"/><path d="M12 5v14"/><path d="M9 19h6"/>'),
  // outline list beside a bookmark
  outline: svg('<path d="M4 6h10M4 12h7M4 18h10"/><path d="M17 4h3v16l-1.5-1.5L17 20z"/>'),
  settings: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  external: svg('<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>'),
  close: svg('<path d="M17 7 7 17M7 7l10 10"/>'),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  // Reading view header (matches the user's reference): outlined player icons,
  // a framed line for the guide, a sun for appearance.
  playCircle: svg('<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l5.5-3.5z"/>'),
  pauseCircle: svg('<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>'),
  skipBack: svg('<path d="M6 5v14"/><path d="M18 6.5v11L9.5 12z"/>'),
  skipFwd: svg('<path d="M18 5v14"/><path d="M6 6.5v11l8.5-5.5z"/>'),
  lineGuide: svg('<path d="M4 8V6.5A2.5 2.5 0 0 1 6.5 4H8M16 4h1.5A2.5 2.5 0 0 1 20 6.5V8M20 16v1.5a2.5 2.5 0 0 1-2.5 2.5H16M8 20H6.5A2.5 2.5 0 0 1 4 17.5V16"/><path d="M8 12h8"/>'),
  sun: svg('<circle cx="12" cy="12" r="3.5"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>'),
  // Appearance panel (from the user's reference)
  palette: svg('<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2z"/><circle cx="7.5" cy="11.5" r="1.2" fill="currentColor"/><circle cx="10" cy="7.5" r="1.2" fill="currentColor"/><circle cx="14.5" cy="7.5" r="1.2" fill="currentColor"/><circle cx="17" cy="11" r="1.2" fill="currentColor"/>'),
  textSize: svg('<path d="M3 6h10M8 6v13"/><path d="M14 11h7M17.5 11v8"/>'),
  fontBox: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="m8.5 16.5 3.5-9 3.5 9M9.8 13.3h4.4"/>'),
  lineHeight: svg('<path d="M5 4v16M2.8 6.5 5 4l2.2 2.5M2.8 17.5 5 20l2.2-2.5"/><path d="M11 6h10M11 12h10M11 18h10"/>'),
  letterSpacing: svg('<path d="m8 14 4-10 4 10M9.4 10.5h5.2"/><path d="M3 19h18M5.5 16.5 3 19l2.5 2.5M18.5 16.5 21 19l-2.5 2.5"/>'),
  lh1: svg('<path d="M4 8h16M4 12h16M4 16h16"/>'),
  lh2: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
  lh3: svg('<path d="M4 3.5h16M4 12h16M4 20.5h16"/>'),
  ls1: svg('<path d="m9 16 3-8 3 8M10.1 13.4h3.8M6 6v12M18 6v12"/>'),
  ls2: svg('<path d="m9 16 3-8 3 8M10.1 13.4h3.8M3.8 6v12M20.2 6v12"/>'),
  ls3: svg('<path d="m9 16 3-8 3 8M10.1 13.4h3.8M1.5 6v12M22.5 6v12"/>'),
  // Lucide-style: list-tree, image, video, link, audio-lines, highlighter, accessibility.
  listTree: svg('<path d="M21 12h-8M21 6H8M21 18h-8M3 6v4c0 1.1.9 2 2 2h3M3 10v6c0 1.1.9 2 2 2h3"/>'),
  image: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>'),
  video: svg('<path d="m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11"/><rect x="2" y="6" width="14" height="12" rx="2"/>'),
  link: svg('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7"/>'),
  audioLines: svg('<path d="M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3"/>'),
  highlighter: svg('<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>'),
  accessibility: svg('<circle cx="16" cy="4" r="1"/><path d="m18 19 1-7-6 1M5 8l3-3 5.5 3-2.4 3.5M4.2 14.5a5 5 0 0 0 6.9 6.9M13.8 17.5a5 5 0 0 0-6.9-6.9"/>'),
  motion: svg('<path d="M12.8 19.6A2 2 0 1 0 14 16H2M17.5 8a2.5 2.5 0 1 1 2 4H2M9.8 4.4A2 2 0 1 1 11 8H2"/>'),
  chevronRight: svg('<path d="m9 6 6 6-6 6"/>'),
  back: svg('<path d="m15 6-6 6 6 6"/>'),
  // two overlapping sheets
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/>'),
  // speaker with sound waves
  sound: svg('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6"/><path d="M18.5 6.5a8 8 0 0 1 0 11"/>'),
  // filled square
  stopSq: svg('<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>'),
  listen: svg('<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>'),
  chevron: svg('<path d="m7 10 5 5 5-5"/>'),
  play: svg('<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>'),
  pause: svg('<path d="M8 5v14M16 5v14" stroke-width="3"/>'),
  prev: svg('<path d="M6 5v14"/><path d="M18 6v12l-9-6z" fill="currentColor"/>'),
  next: svg('<path d="M18 5v14"/><path d="M6 6v12l9-6z" fill="currentColor"/>'),
  spark: svg('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>'),
};
