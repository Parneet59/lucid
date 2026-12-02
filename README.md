# Lucid

A calmer way to read the web. Chrome extension, Manifest V3.

This is the test version: function first, looks later.

## Load it in Chrome

1. Install Node 20+ and run:
   ```sh
   npm install
   npm run build
   ```
2. Open `chrome://extensions`, turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `dist/` folder.
4. Pin Lucid from the puzzle-piece menu so the icon is always visible.

After pulling new changes, run `npm run build` again and click the reload arrow on the Lucid card in `chrome://extensions`. `npm run watch` rebuilds on every save.

## Use it

Lucid leaves pages alone until you turn something on.

- **Clicking the Lucid icon** asks one question: "How would you like to read this webpage?" Pick **Reader View** (just the article) or **Original Webpage** (the page as it is, with Lucid's tools), optionally tick **Always use Reader View on this website**, and press the button, which names your choice. Nothing changes on the page until you press it. Next time it starts on what's on now, or on your last choice. Where Lucid finds no article, Reader View is greyed out and says why. The (i) icon explains the two choices; the gear opens Settings. Which tools the dock shows (and their order) is in Settings → Dock.
- **The dock** is for the original page: a round dot. Click it to expand the toolbar. It only holds tools that work on the page as it is: **Reading view** (the filled button, the way in), **Listen** (reads the article aloud on the page, from where you are, highlighting each word), **Line guide**, **Outline & notes**, and **Settings**. Drag the dot anywhere; near the top or bottom edge it lies flat. It stays fully visible (no fading). **×** hides it on this page.
- **Reading view has no dock.** A header bar across the top, in the reader's colors, holds every tool: the dock's tools in the same order (Listen, Line guide, Outline & notes), then **Text settings & presets**, Settings, and **×** to close reading view (the dock comes back on the page). It slides away as you scroll down and back when you scroll up or move the mouse. In a narrow window extra tools fold into a **⋯** menu. **Settings** opens all sections on one scrolling page with a side nav.
- **The popup** (toolbar icon) is the control center. Clicking the icon also brings up the dock, which pops in with a glow and says hello. **This page:** an *Article · N min read* hint, and **Reading view** / **Show or hide dock** buttons; nothing turns on by itself. **This site:** its preset and *Open in reading view automatically*. **Everywhere:** *Show the dock on every site*. **Customize dock:** choose which tools the dock shows and drag to reorder them (the gear is always there).
- **Each tool's own settings live with the tool:** right-click a tool (or use its small arrow) for a mini panel. **Line guide:** on/off, style, color, follows cursor, height, opacity, dim outside. **Text** (reading view): preset, size, line spacing, line length, theme, and All text settings, which opens the full panel below the header with the presets as chips at the top. **Listen:** speed, current voice, change voice.
- **Listen** (the headphones on the dock) reads the whole article aloud from where you are, with your chosen voice (or the best one in this browser). A player stays at the bottom: previous / pause-play / next paragraph, speed, voice and Stop. The paragraph being read is tinted and kept on screen. **Esc** stops.
- **Key points** (under the headline) gives a one-line *In brief* and 4–6 bullets for skimming; click a bullet to jump to that part. Uses your AI key, like Explain, and is saved per article (**Redo** asks again).
- **Images and diagrams** from the article stay in reading view, in place, with their captions (including lazy-loaded and responsive images). Ads, avatars, logos, icons and tracking pixels are left out. Click an image to see it full size; **Esc** closes it.
- **Under the headline:** author, site and publish date, then reading time, word count and number of images. The reading time counts down as you read (also shown in the outline as "min left").
- **Reading view** strips the page down to the article. Turn it on from the dock or **Alt+Shift+R**; **Esc** turns it off and returns you to where you were. A site rule can turn it on automatically for that site.
- **Line guide** (the reading ruler) is a soft highlighted band that guides your eye along the line. It works on any page, with or without reading view. Turn it on from the dock or **Alt+Shift+L**. It can follow your cursor or stay put while you scroll; color (yellow, green, blue, pink, purple, or none while dimming, so only the line stays bright), opacity, height, whether it follows the cursor, position and dimming outside the band are adjustable from its mini panel (right-click Line guide on the dock), or as defaults in Settings. It glides smoothly with the cursor. Its **Reading guide** style is a small pill that follows the cursor over the words instead of a full line, with its own width, height and opacity. The guide's panel has a live preview to try changes on. It's on per tab; its options are remembered.
- Lucid only runs on the tab you invoke it on. Browser pages (`chrome://`, the Web Store) are off-limits.

### Selection toolbar

Select text in reading view and a toolbar appears (the keys work while text is selected):

| Action | Key | What it does |
|---|---|---|
| Explain | e | Adapts to what you selected: a word gets its meaning in this context, a name or reference gets background, a passage gets explained. |
| Simplify | s | Rewrites the selection in plain, easy words. |
| Ask | a | Type any question about the selection. |
| Translate | t | Into the language set in Options (defaults to your browser language). |
| Highlight | h | Saved per article and restored when you come back, in one of five colors (new ones use the last color). Click a highlight, or select its text again, to change its color, add or edit a note, read aloud from it, or remove it. |
| Read aloud | r | Starts at the selection and continues through the article, paragraph by paragraph. The current paragraph is tinted; the toast shows the voice and a speed control; Stop or Esc ends it. |
| More → Summarize | | Key points as bullets. |
| More → Copy as quote | | Copies “text” — Title, link. |

Explain, Simplify, Ask, Translate and Summarize use your own API key (below). Highlight, Read aloud and Copy as quote work without one. The toolbar works in reading view and on the original page (wherever Lucid is running on the tab). On the page, highlights are painted over the text without changing the site's HTML, and they're the same highlights as in reading view: make one in either place and it shows in both, and in Outline & notes. Selecting text in a form field or editor doesn't bring the toolbar up, and its shortcut keys only apply while it's showing.

### Read-aloud voices

Options → **Read aloud** has the voice picker, speed and a Preview button.

- **Automatic** (the default) picks the best voice this browser has for your language: Edge's online *Natural* voices first, then Chrome's *Google* voices, then enhanced OS voices, then the rest.
- The list shows the best voices first, then every other voice the browser offers, grouped by language.
- **Premium voices** with your own key: add an **ElevenLabs** or **OpenAI** key under Read aloud and their voices appear in the picker (ElevenLabs lists the voices in your account; OpenAI uses `gpt-4o-mini-tts`). Chrome asks for permission to reach that provider when you save the key. Audio is fetched one paragraph ahead so reading doesn't pause, and plays from an offscreen extension page. Each paragraph read is billed to your key.

### AI actions (bring your own API key)

1. Open Lucid **Options** (link at the bottom of the popup, or right-click the icon → Options).
2. Paste an Anthropic API key from https://console.anthropic.com/settings/keys, pick a model (Claude Opus 5.5 by default; Sonnet 5.5 and Haiku 5.5 are cheaper), click **Test key**, then **Save**.
3. In the reader, select text and pick an action. The answer streams into a small card; **Esc** closes it.

The key lives in this browser's extension storage (unencrypted, not synced) and is sent only to Anthropic. Calls go straight from the extension to the API and are billed to your key. Each request sends the selection, its paragraph and the neighbouring ones, the article title and URL. If Claude declines a request, the API retries it on a fallback model automatically (server-side fallbacks).

Providers are pluggable: see `src/background/providers/`.

- **Providers:** pick one in Settings → AI keys. **Claude (Anthropic)**, **OpenAI** and **Google Gemini** use your own API key. **Chrome's built-in AI** (Gemini Nano on your device) needs no key and nothing leaves your computer; it needs a recent desktop Chrome on a capable device. **Other (OpenAI-compatible)** covers everything else: OpenRouter, Mistral, Groq, DeepSeek, Together, or a local model with Ollama or LM Studio. Enter its base URL, a key if it needs one, and the model name. Each listed provider also has **Other model…** for any model name. Lucid asks Chrome for permission to reach a provider the first time you save it.

### Navigation

- **Outline & notes** is a panel on the left of reading view, open by default (the text shifts right on wide windows so nothing is covered). It has two tabs. **Outline** is the article map: every section heading, the one you're in highlighted, and how far through you are; click a heading to jump. **Highlights** lists this article's highlights and notes in reading order; click one to jump, or add or edit its note, or remove it right there (change its color from the selection toolbar). Collapse it with **‹**, **m** or the dock; a slim handle on the left brings it back, and Lucid remembers which you prefer.
- **On the original page**, the dock's Outline & notes button opens the same panel without reading view. By default it moves the page over to make room so it never covers the text; if a site's layout doesn't like that, switch it to float over the page from the panel's footer (remembered per site). Highlights made in reading view are shown on the page too, painted without changing the site's own code.
- A thin progress bar under the top bar shows how far you've read.
- **Where you paused:** Lucid remembers the paragraph you were reading in each article on this computer, in reading view and on the page itself. Reopen reading view and you land back there: the paragraph gets a brief tint and a mark beside it, the outline shows **Paused here**, and **Start from the top** forgets it. Come back to the page itself and a small prompt says where you paused, with **Continue reading** to jump there. On the page this works wherever Lucid is running: on every site if **Show the dock on every site** is on, otherwise once you've used Lucid on that tab.

### Reading aids (in the Aa panel, saved with presets)

- **Word anchors** bold the first part of each word to guide your eye. Off by default; code blocks are left alone.
- **Paragraph focus** dims everything except the paragraph at the reading line, a third of the way down. Scroll, or press **j** / **k** to step one paragraph at a time.
- **Fonts:** Serif, Sans, Mono, Atkinson Hyperlegible and OpenDyslexic (both bundled, OFL licensed).

### Accessibility

- **Contrast:** text, labels and button outlines meet WCAG AA contrast in every theme. **High contrast** (black on white, strong borders) and **Low glare** (soft light text on warm dark grey) themes are built in.
- **Motion:** Lucid follows your system's reduce-motion setting, and **Settings → Reading defaults → Reduce motion** turns animation and smooth scrolling off everywhere.
- **Zoom and narrow windows:** at 200% zoom or in a narrow window, the reading-view header folds extra tools into a **⋯** More menu, the side panel opens as an overlay (and starts closed), and the selection toolbar wraps.
- **Structure:** reading view puts the article in a main landmark and keeps the page's language (for screen readers and hyphenation).

### Presets

- **One click:** Presets in the dock opens reading view with that preset, or restyles it if it's already open.
- **Read aloud follows the words:** while Lucid reads aloud, the word being spoken is highlighted (browser voices report each word; with OpenAI or ElevenLabs voices the highlight follows the audio).
- **One popup at a time:** opening a dock menu, a tool panel, the full text panel or a selection card closes whichever was open.
- **Tweak:** click **Text settings** in the dock for font, size, line height, line length (shown in characters per line; past 80 it suggests shorter lines), letter, word and paragraph spacing (up to 2x the font size), and theme: Light, Sepia, Dark, High contrast or Low glare. Changes show live and apply to this page only until you save.
- **Save:** **Save as new** stores your tweaks as a preset. **Update** overwrites one of your own presets (built-ins stay fixed). **Make default** sets the preset every site opens with.
- **Per site:** tick **Always use … on this site** in the Aa panel, or pick a preset under the site's name in the popup.
- **Built-ins:** Classic, Night, Compact, Dyslexia (OpenDyslexic, wider spacing, warm background), Bionic reading (word anchors on), Focus (Atkinson Hyperlegible with paragraph focus on), Large print.
- **Auto-open:** in the popup, tick **Open in reading view automatically** for a site. Chrome asks for permission to run on that site only.

## Develop

| Command | What it does |
| --- | --- |
| `npm run build` | Builds into `dist/` |
| `npm run watch` | Rebuilds on save |
| `npm run typecheck` | TypeScript check |
| `npm test` | Builds, then loads the extension in headless Chromium against a fixture article |

Layout: `src/background` (service worker, shortcut), `src/content` (article extraction with Mozilla Readability, reader overlay in a shadow root, typography controls), `src/shared/settings.ts` (presets and site rules in `chrome.storage.local`), `src/popup`, `src/options`, `src/background/providers` (explain providers), `src/shared`, `static/` (manifest and HTML, copied as-is).

## Roadmap for the test version

1. Skeleton: reader view from the icon, bare popup
2. Presets and typography: font, size, line height, width, theme; default preset; per-site rule
3. Reading aids: dyslexia preset, word anchors (off by default), paragraph focus
4. Navigation: article map, resume where you left off
5. Explain selection with your own API key (Claude first, swappable)
6. Hardening and a real-site test list (`tests/SITES.md`) ← **this**
