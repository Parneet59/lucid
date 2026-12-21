// Big cursor (Reading settings → Accessibility, user 2026-12-16): a larger pointer in
// Reader View, so it's easier to follow. The page's html gets a class while Reader View
// is open with the setting on; Lucid's shadow-root UIs pick it up with :host-context.
const ARROW = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 32 32"><path d="M7 3.5v21.5l5.6-5.2 3.7 8.4 3.8-1.6-3.7-8.3h7.6z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const HAND = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 32 32"><path d="M11 4.5a2 2 0 0 1 4 0v8.2a2 2 0 0 1 4 .3 2 2 0 0 1 4 .5 2 2 0 0 1 4 .7v6.3c0 5-3.4 8.3-8 8.3h-2c-3 0-4.8-1.4-6.5-3.8l-4.6-6.6a2.1 2.1 0 0 1 3.3-2.6l1.8 2.3z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const url = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
const ARROW_CUR = `${url(ARROW)} 9 4, default`;
const HAND_CUR = `${url(HAND)} 16 3, pointer`;
const CLICKABLE = 'a[href], button, [role=button], [role=switch], [role=radio], [role=tab], [role=slider], label, select, summary, input[type=checkbox], input[type=radio], input[type=range]';

export const BIG_CURSOR_CLASS = 'lucid-big-cursor';

// For a shadow root's stylesheet.
export const BIG_CURSOR_CSS = `
:host-context(html.${BIG_CURSOR_CLASS}) * { cursor: ${ARROW_CUR} !important; }
:host-context(html.${BIG_CURSOR_CLASS}) :is(${CLICKABLE}) { cursor: ${HAND_CUR} !important; }
`;

export function setBigCursor(on: boolean): void {
  document.documentElement.classList.toggle(BIG_CURSOR_CLASS, on);
}
