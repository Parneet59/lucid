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
- **The dock** is for the original page: a round dot. Click it to expand the toolbar. It only holds tools that work on the page as it is: **Reading view** (the filled button, the way in), **Listen** (reads the article aloud on the page, from where you are, highlighting each word), **Reading guide**, **Outline & notes**, and **Settings**. Drag the dot anywhere; near the top or bottom edge it lies flat. It stays fully visible (no fading). **×** hides it on this page.
- **Reading view has no dock.** A header bar across the top, in the reader's colors, holds every tool: the dock's tools in the same order (Listen, Reading guide, Outline & notes), then **Text settings & presets**, Settings, and **×** to close reading view (the dock comes back on the page). It slides away as you scroll down and back when you scroll up or move the mouse. In a narrow window extra tools fold into a **⋯** menu. **Settings** opens all sections on one scrolling page with a side nav.
- **The popup** (toolbar icon) is the control center. Clicking the icon also brings up the dock, which pops in with a glow and says hello. **This page:** an *Article · N min read* hint, and **Reading view** / **Show or hide dock** buttons; nothing turns on by itself. **This site:** its preset and *Open in reading view automatically*. **Everywhere:** *Show the dock on every site*. **Customize dock:** choose which tools the dock shows and drag to reorder them (the gear is always there).
- **Each tool's own settings live with the tool:** the small arrow on a tool opens a mini panel. **Reading guide:** on/off and style (Line ruler or Focus guide); **More options** holds follows pointer, height, and color/strength or dimming. **Text** (reading view): preset, size, line spacing, line length, theme, and All text settings, which opens the full panel below the header with the presets as chips at the top. **Listen:** speed, current voice, change voice.
- **Listen** (the headphones on the dock) reads the whole article aloud from where you are, with your chosen voice (or the best one in this browser). A player stays at the bottom: previous / pause-play / next paragraph, speed, voice and Stop. The paragraph being read is tinted and kept on screen. **Esc** stops.
- **Summary** (under the headline) gives a one-line *In brief* and 4–6 bullets for skimming; click a bullet to jump to that part. Uses your AI key, like Explain, and is saved per article (**Redo** asks again).
- **Images and diagrams** from the article stay in reading view, in place, with their captions (including lazy-loaded and responsive images). Ads, avatars, logos, icons and tracking pixels are left out. Click an image to see it full size; **Esc** closes it.
- **Under the headline:** author, site and publish date, then the reading time. The reading time counts down as you read (also shown in the outline as "min left").
- **Reading view** strips the page down to the article. Turn it on from the dock or **Alt+Shift+R**; **Esc** turns it off and returns you to where you were. A site rule can turn it on automatically for that site.
- **Reading guide** helps your eye stay on the line. It works on any page, with or without reading view. Turn it on from the dock or **Alt+Shift+L**. Pick one of two styles: **Line ruler**, a soft tinted band across the text, or **Focus guide**, a clear band with the text around it dimmed. That's all most people need; **More options** in its panel (the small arrow on its button) lets you make it stay put instead of following the pointer, change its height, and change the ruler's color and strength or the focus guide's dimming, with a live preview. It's on per tab; its options are remembered. Older saved settings carry over: a guide that dimmed becomes the Focus guide, anything else the Line ruler.
- Lucid only runs on the tab you invoke it on. Browser pages (`chrome://`, the Web Store) are off-limits.

### Selection toolbar

Select text and a toolbar appears above it, in reading view and on the page. It always has the same six actions, in the same order, each with an icon and a label: **Explain · Simplify · Ask · Listen · Highlight · Translate**. Two slots adapt to what you selected: a single word gets **Define** in Explain's place, and a long passage (about 60 words or more) gets **Summarize** in Simplify's place. A stray selection of a letter or two, or only punctuation, doesn't bring it up. The keys work while the toolbar is showing; once a button has focus, the arrow keys move between them.

| Action | Key | What it does |
|---|---|---|
| Explain | e | Goes beyond paraphrasing: what it means in plain words, plus, where they help, an example or analogy, the key terms, and how it connects to the paragraph around it. |
| Define (one word) | d | The word's meaning as it's used here, not a list of dictionary senses. |
| Simplify | s | Rewrites the selection with familiar words, shorter sentences and clearer structure, keeping every idea and caveat. |
| Summarize (long passage) | u | The main idea in one sentence, then a few key points. |
| Ask | a | Opens the same card with an empty question box: you ask, it answers. |
| Listen | l | Reads aloud from the selection on, through the rest of the article, in the same player as the article's Listen. |
| Highlight | h | Saved per article and restored when you come back, in one of five colors. Afterwards the toolbar offers **Add note**; ignore it for a plain highlight. Click a highlight, or select its text again, to change its color, add or edit a note, listen from it, or remove it. |
| Translate | t | Shows the original and the translation together. The language is a menu in the card; your choice is remembered for next time. |

Explain, Define, Simplify, Summarize, Ask and Translate open one **conversation card**. The first answer streams in (Ask waits for your question); then you can ask follow-up questions, or tap a suggestion such as *Go deeper*, without selecting the text again. The selection stays tinted while the card is open. Answers say only what you need, in proportion to what you selected: a plain sentence gets a sentence or two, a dense passage a short paragraph. There are no fixed sections; a term is explained, or an example given, only when it helps. The AI also gets the paragraphs around the selection and the section heading, and uses them only when the selection needs them. Loading shows *Thinking…*; errors say what went wrong, with **Retry** (or a link to Settings when no AI is ready). These use your own AI provider (below); Listen and Highlight work without one. Copying is left to the browser: the toolbar never takes the selection away, so Ctrl+C works as usual.

On the page, highlights are painted over the text without changing the site's HTML, and they're the same highlights as in reading view: make one in either place and it shows in both, and in Outline & notes. Selecting text in a form field or editor doesn't bring the toolbar up, and its shortcut keys only apply while it's showing.

### Read-aloud voices

Options → **Read aloud** has the voice picker, speed and a Preview button.

- **Automatic** (the default) picks the best voice this browser has for your language: Edge's online *Natural* voices first, then Chrome's *Google* voices, then enhanced OS voices, then the rest.
- The list shows the best voices first, then every other voice the browser offers, grouped by language.
- **Premium voices** with your own key: add an **ElevenLabs** or **OpenAI** key under Read aloud and their voices appear in the picker (ElevenLabs lists the voices in your account; OpenAI uses `gpt-4o-mini-tts`). Chrome asks for permission to reach that provider when you save the key. Audio is fetched one paragraph ahead so reading doesn't pause, and plays from an offscreen extension page. Each paragraph read is billed to your key.

### AI actions (bring your own API key)

1. Open Lucid **Options** (the gear in the popup).
2. Choose an AI. The browser's built-in AI needs no key; for Claude, OpenAI, Gemini or another OpenAI-compatible service paste your API key, pick a model, click **Test connection**, then **Save**.
3. In the reader, select text and pick an action. The answer streams into a small card; **Esc** closes it.

**How keys are kept.** API keys (AI and voice) are kept on this device only, never synced, and sent only to the provider you choose. They live in the extension's own storage (its IndexedDB, or only in memory with Settings → Privacy & data → **Forget keys when Chrome closes**), which websites and Lucid's on-page scripts can't open; pages only learn whether a key is set. Every AI and premium-voice request is made by Lucid's background service worker, so a key never enters a web page's process. Keys are not encrypted at rest: anything able to read your Chrome profile could also read a key used to encrypt them. Settings shows a saved key only as `••••1234`. A custom (OpenAI-compatible) address must use `https://`; plain `http://` is accepted only for `localhost` / `127.0.0.1`. Each request sends the selection, its paragraph and the neighbouring ones, the article title and URL. If Claude declines a request, the API retries it on a fallback model automatically (server-side fallbacks).

Providers are pluggable: see `src/background/providers/`.

- **Providers:** Explain works with no setup when the browser has a built-in AI: **Chrome built-in AI** (free, no key, runs on your device) is used automatically when it's ready. The first answer from an AI ends with a small line naming it (with **Change**), which fades after a few seconds; after that the card shows only the answer, until you switch to another AI. Download progress and problems always show. If it needs its one-time download, start it in Settings → AI (**Download (one time)**); the card only reports the state and never downloads by itself. Settings → AI also offers **Claude (Anthropic)**, **OpenAI** and **Google Gemini** with your own API key, and **Other OpenAI-compatible service** (OpenRouter, Mistral, Groq, DeepSeek, Together, or a local model with Ollama or LM Studio: base URL, a key if needed, model name). The built-in option is listed only in browsers that have one. Lucid asks Chrome for permission to reach a provider the first time you save it.

### Navigation

- **Outline & notes** is a panel on the left of reading view, open by default (the text shifts right on wide windows so nothing is covered). It has two tabs. **Outline** is the article map: every section heading, the one you're in highlighted, and how far through you are; click a heading to jump. **Highlights** lists this article's highlights and notes in reading order; click one to jump, or add or edit its note, or remove it right there (change its color from the selection toolbar). Collapse it with **‹**, **m** or the dock; a slim handle on the left brings it back, and Lucid remembers which you prefer.
- **On the original page**, the dock's Outline & notes button opens the same panel without reading view. By default it moves the page over to make room so it never covers the text; if a site's layout doesn't like that, switch it to float over the page from the panel's footer (remembered per site). Highlights made in reading view are shown on the page too, painted without changing the site's own code.
- A thin progress bar under the top bar shows how far you've read.
- **Pick up where you left off:** Lucid remembers the paragraph you were reading in each article, on this device only, in reading view and on the page itself. When you come back, a slim bar above the headline asks **Pick up where you left off?** with the first few words of that paragraph. **Jump to it** takes you there; **×** starts you from the top and forgets the spot; scrolling past the bar just removes it. Nothing moves on its own, and there is no percentage or "last time". It only appears when the spot is between roughly 10% and 90% of the article. Turn it off under Settings → General → **Remember my place in articles** (that also forgets saved spots). On the page this works wherever Lucid is running: on every site if **Show the dock on every site** is on, otherwise once you've used Lucid on that tab.

### Reading aids (in the Aa panel, saved with presets)

- **Word anchors** bold the first part of each word to guide your eye. Off by default; code blocks are left alone.
- **Fonts:** Serif, Sans, Mono, Atkinson Hyperlegible and OpenDyslexic (both bundled, OFL licensed).

### Accessibility

- **Contrast:** text, labels and button outlines meet WCAG AA contrast in every theme. **High contrast** (black on white, strong borders) and **Low glare** (soft light text on warm dark grey) themes are built in.
- **Motion:** Lucid follows your system's reduce-motion setting, and **Settings → Reading defaults → Reduce motion** turns animation and smooth scrolling off everywhere.
- **Zoom and narrow windows:** at 200% zoom or in a narrow window, the reading-view header folds extra tools into a **⋯** More menu, the side panel opens as an overlay (and starts closed), and the selection toolbar wraps.
- **Structure:** reading view puts the article in a main landmark and keeps the page's language (for screen readers and hyphenation).

### Presets and saving your text settings

- **Choose a preset** at the top of Text settings (Classic, Night, Compact, Dyslexia, Bionic reading, Large print). It applies at once.
- **Adjust** font, size, spacing, line length and theme below it. Every change shows straight away.
- **Save these preferences**, then pick where: **This page**, **This site** or **Everywhere**. The most specific one wins when you open reading view (this page, then this site, then everywhere, then the default preset). The panel says where the settings on screen are saved, with **Stop using** to forget them.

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
3. Reading aids: dyslexia preset, word anchors (off by default), reading guide (Line ruler or Focus guide)
4. Navigation: article map, resume where you left off
5. Explain selection with your own API key (Claude first, swappable)
6. Hardening and a real-site test list (`tests/SITES.md`) ← **this**
