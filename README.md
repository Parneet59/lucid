# Lucid

Clear pages. Clearer thinking. Lucid is a Chrome extension (Manifest V3) that turns cluttered pages into a clean article, helps you keep your place, and explains anything you select.

Lucid leaves pages alone until you turn something on.

## Install

You need Node 20 or later.

```sh
npm ci
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `dist/` folder.
3. Pin Lucid from the puzzle-piece menu.

After pulling changes, run `npm run build` again and press the reload arrow on Lucid in `chrome://extensions`.

## What it does

### The popup

Click the Lucid icon to open it.

- **Reader View:** **Start reading** opens the article on its own. **Always on this site** opens it automatically next time. **Settings → Site access** lists those sites and adds more. Home and section pages are left alone.
- **Tools:** switches for **Read aloud**, **Reading guide**, **Outline** and **AI tools**. The Reading guide card also holds its options.
- **Floating toolbar** (top right) shows or hides Lucid's toolbar on the page (greyed out while Reader View is open, which has its own). The gear opens Settings.

### Reader View

The article in your own font, size and colors, without ads or clutter. Images, diagrams and captions stay in place; click an image to see it full size.

- **The header** runs across the top, with reading progress on its top edge and the logo on the left. It holds Read aloud, Appearance, Reading guide, Print or save as PDF, Full screen and Settings. Highlights & notes comes after Reading guide once the article has a highlight.
- **Appearance:** presets (Classic, Night, Compact, Dyslexia, Bionic reading, Large print), themes, text size, line height, letter spacing and font. Custom, the last theme, has your own background, text and link colors, and you can save it under a name.
- **Settings** (the gear) opens over the article: AI tools, voices, accessibility (big cursor, reduce motion, reading guide), site access, privacy and shortcuts.
- **Outline** opens from the handle on the left or with `M`.
- **Summary** under the headline gives a short overview of the article (needs AI).
- **Pick up where you left off:** when you come back, a bar above the headline offers to jump to the paragraph you were reading.
- **Esc** closes Reader View.

### On the original page

The floating toolbar sits at the edge of the page as a dot. Click it for Reader View, Read aloud, Reading guide, Outline and Settings. Drag it anywhere; **×** hides it.

### Reading tools

- **Read aloud** reads the article from where you are and highlights each paragraph. The player has previous, play or pause, next, speed and voice.
- **Remove distractions**, in Appearance: click any part of the article to take it out. **Undo** and **Bring all back** return it, and so does closing Reader View.
- **Reading guide** keeps your eye on the line. **Tinted line** puts a strip of color, in any color, on the line you're reading; **Focus window** dims everything except the part you're reading. Each has its own width and height. It can follow the cursor or stay put. Turned on in Reader View, it goes off when you exit; turned on from the web page, it stays on.
- **Outline & notes** shows the article's sections and your progress, and lists your highlights and notes.
- **Highlights** come in five colors, can carry a note, and come back when you return to the article, in Reader View and on the page. **Export as Markdown** in the Highlights tab downloads them as a `.md` file.

### Selected text

Select text and a toolbar appears above it:

| Action | Key | What it does |
| --- | --- | --- |
| Explain (Define for one word) | `e` (`d`) | Explains it in plain words, in context |
| Simplify (Summarize for a long passage) | `s` (`u`) | Rewrites it in shorter, clearer sentences |
| Ask | `a` | Answers your own question about it |
| Read aloud | `l` | Reads from here on |
| Highlight | `h` | Saves a highlight, with an optional note |
| Translate | `t` | Shows the original and the translation |

Answers open in a card where you can ask follow-up questions, copy the answer or have it read aloud.

## AI and voices

AI tools work with:

- **Chrome's built-in AI**, free and on your device, where the browser supports it
- **Claude**, **OpenAI** or **Google Gemini** with your own API key
- **Any OpenAI-compatible service**, such as OpenRouter, Mistral, Groq or a local model in Ollama or LM Studio

Choose one in **Settings → AI tools**. You can turn AI tools off in the popup.

Read aloud uses the best voice your browser has. For premium voices, add an **OpenAI** or **ElevenLabs** key in **Settings → Voice & audio**.

### Your keys and your text

- Keys stay on this device. They are never synced and are only sent to the provider you choose.
- Websites and Lucid's on-page scripts can't read them. Every AI and voice request is made by Lucid's background worker.
- Keys aren't encrypted at rest. **Forget AI key when Chrome closes** (Settings → AI tools) and **Forget voice keys when Chrome closes** (Settings → Voice & audio) keep them in memory only.
- An AI request sends the selected text, the text around it and the article's title. An article summary sends the article's text, title and address.
- Highlights, notes and reading places are stored on this device only.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| `Alt` `Shift` `V` | Open or close Reader View |
| `Alt` `Shift` `L` | Reading guide on or off |
| `Alt` `Shift` `O`, or `M` | Outline (Reader View) |
| `Alt` `Shift` `H` | Highlights and notes (Reader View) |
| `Alt` `Shift` `S` | Appearance (Reader View) |
| `Alt` `Shift` `G` | Settings (Reader View) |
| `Alt` `Shift` `F` | Full screen (Reader View) |
| `Alt` `Shift` `E` | Read aloud, pause or resume (Reader View) |
| `Alt` `Shift` `J` / `K` | Next / previous paragraph while listening (Reader View) |
| `Alt` `Shift` `/` | Show keyboard shortcuts (Reader View) |
| `Esc` | Close a panel or Reader View |

Change the first two at `chrome://extensions/shortcuts`.

## Develop

| Command | What it does |
| --- | --- |
| `npm run build` | Release build into `dist/`: minified, no source maps |
| `npm run build:dev` | Readable build with source maps |
| `npm run watch` | Readable build that rebuilds on save |
| `npm run typecheck` | TypeScript check |
| `npm test` | Builds, then runs the checks in headless Chromium against a test article |

- `src/background`: service worker, AI providers (`providers/`) and premium voices
- `src/content`: article extraction, Reader View, the floating toolbar, selection tools and reading aids
- `src/popup`, `src/options`: the popup and Settings
- `src/offscreen`: plays premium-voice audio
- `src/shared`: settings, key storage and other shared code
- `static/`: manifest, HTML pages and icons, copied as they are
- `tests/`: the checks, and `tests/SITES.md` for testing on real sites

When you add a package that ends up in the build, add its license to `CREDITS` in `scripts/build.mjs`. The build stops if one is missing.

## Credits

Lucid uses the fonts Inter, Atkinson Hyperlegible and OpenDyslexic (SIL Open Font License 1.1), Hugeicons (MIT), Mozilla Readability (Apache 2.0), and Zag and Floating UI (MIT). The build writes every license to `dist/licenses.txt`, and **Settings → About** links to it.
