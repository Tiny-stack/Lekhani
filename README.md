# Lekhani

An offline-first desktop application for writing books. See `Req.md`.

## Prerequisites

- **Node.js** 22.12 or newer, with npm
- **Rust** (stable), installed with rustup
- The system libraries for your platform:

**Arch Linux**

    sudo pacman -S --needed rustup base-devel webkit2gtk-4.1 gtk3 librsvg libayatana-appindicator
    rustup default stable

**Debian or Ubuntu** (from Tauri's list; not tried with this project)

    sudo apt install build-essential curl wget file libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev

**macOS** (not tried): run `xcode-select --install`, then install Rust.

**Windows** (not tried): install the Microsoft C++ Build Tools and Rust. WebView2
is already present on current Windows versions.

## Run

From the project folder:

    npm install
    npm run tauri dev

The first start compiles the Rust code and takes a few minutes. Changes to the
interface appear at once; changes to Rust code rebuild and restart the app.

`npm run dev` on its own serves only the interface, which cannot open books
without the desktop app.

### Keeping build output elsewhere

Rust's build output takes several gigabytes. It goes to `src-tauri/target`
unless `CARGO_TARGET_DIR` says otherwise. If the project is on a small or NTFS
drive, set it before running or building:

    export CARGO_TARGET_DIR=$HOME/.cache/lekhani-target

## Build

    npm run tauri build

On Arch Linux, use this so that the AppImage step works:

    NO_STRIP=true npm run tauri build

Installers are written to `release/bundle/` inside the build output folder
(`src-tauri/target`, or `CARGO_TARGET_DIR` if set). Each platform builds only its
own installers. The first AppImage build downloads its packaging tools.

To build the program without installers:

    npm run tauri build -- --no-bundle

The program is then `release/lekhani` in the build output folder.

### Installing on Linux

Run the line for your system from the `release/bundle` folder (these install
steps have not been tried):

    cd pacman && makepkg -si                 # Arch
    sudo apt install ./deb/Lekhani_*.deb     # Debian, Ubuntu
    sudo dnf install ./rpm/Lekhani-*.rpm     # Fedora

The AppImage needs no installation: make it executable and run it.

## Test

    npm test                       # interface
    cd src-tauri && cargo test     # storage, history, search and backups

## Releasing

The workflows are in `.github/workflows/`:

- `ci.yml` tests on Linux, Windows and macOS for pushes to `main` and for pull requests.
- `release.yml` runs when a `v*` tag is pushed. It checks the version numbers
  (`version.yml`), calls `release-linux.yml`, `release-windows.yml` and
  `release-macos.yml` (Apple silicon and Intel), which each test and build their own
  installers, then one `publish` job creates the GitHub release with every installer
  that was built. The systems build separately, so a failure on one does not stop the
  others: the release simply lacks that system's installers. Re-run the failed jobs
  and the publish job to add them.

To make a release:

1. Set the same version in `package.json`, `src-tauri/tauri.conf.json` and
   `src-tauri/Cargo.toml`, then run `npm install` and `cargo check` (in
   `src-tauri`) so both lock files follow.
2. Commit and push.
3. Tag and push the tag: `git tag v0.1.0 && git push origin v0.1.0`.
4. When the workflow finishes, the release appears on the Releases page with the installers.

The installers are not signed, so Windows and macOS will warn people who open them.

## Importing chapters

In the sidebar's ⋯ menu, choose **Import chapters…** and pick one or more `.md`,
`.markdown` or `.txt` files (UTF-8, up to 5 MB each). Each becomes a chapter at the
end of the book, in file-name order with numbers by value (`ch2` before `ch10`). A
first line such as `# The Start` becomes the chapter's title; otherwise the file
name is used. If any file cannot be read, nothing is imported. Images the files
refer to are not copied; add them with the image button.

## The toolbar

The buttons above the text are icons: the sidebar, Read (a book), Write (a pen), Split (two panes), Focus, Full screen, Listen, Undo and Redo, Insert image, Scenes, Comments, Link, Insert chapter after, Save and History. Hold the pointer over a button to see its name and shortcut; screen readers get the same names. **Aa** and **⋯** open menus.

## Split view

The preview follows the editor as you write and scroll. You can also scroll the
preview by itself; it returns to your place when you next type or scroll the
editor.

## Images

Use the picture button in the toolbar (shown in Write and Split modes). Give a
description and, if you like, a title, which appears as a caption. The file is
copied into the book's `images/` folder and this line is added to the chapter:

    ![description](images/name.png "Title")

PNG, JPEG, WebP and GIF files up to 20 MB are accepted. Removing the line leaves
the file in `images/`. Markdown export copies the images used into an `images/`
folder beside the exported file.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Ctrl+S | Save |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl+1, Ctrl+2, Ctrl+3 | Read, Write, Split |
| Ctrl+Shift+F | Search the book |
| Ctrl+H | Find and replace in the book |
| Ctrl+\ | Show or hide the sidebar |
| F9, then Esc | Enter and leave Focus mode |
| F11 | Fill the whole screen with the window, and back |
| Ctrl and +, −, 0 | Zoom in, zoom out, reset |

On macOS, use Cmd in place of Ctrl (not tried).

## Backups

Each book keeps zip files in its `backups/` folder, made when it is opened, every
15 minutes and on closing, if anything changed. Images are not repeated in every
zip: one copy of each is kept in `backups/images/`.

To restore, unzip a backup into an empty folder, copy `backups/images/` into that
folder as `images/`, and open it in Lekhani.

These are on the same drive as the book. Copy the book folder elsewhere to guard
against drive failure.

## Measurements (milestone 5)

5 December 2026, release build, Linux, AMD Ryzen 5 5500U, headless Weston,
generated 150,000-word book.

| Target | Goal | Measured |
|---|---|---|
| Installer size (deb, rpm, pacman) | under 20 MB | 3.1 MB |
| AppImage size (bundles the webview) | under 20 MB | 102 MB, over |
| Memory (PSS, all processes), book open | under 200 MB | about 280 MB, over |
| Memory, no book open | | about 260 to 280 MB |
| Launch until the large book is open and backed up | startup under 1 s | 1.1 to 1.2 s, slightly over |
| Search across the book (core only, repetitive test text) | | about 0.25 s |
| Typing lag in a 10,000-word chapter | none visible | not measured |
| Windows and macOS | | not built or measured |

## Find and replace

**Replace** in the sidebar (or Ctrl+H) finds text in every chapter and note and lists each with its count and the first match. Untick any you want to leave alone, then press the Replace button. It is plain text, not a pattern, and ignores case unless you tick Match case. Image links are never changed. Each changed chapter's old text is kept in its version history, so you can restore it there.

## Spell check

Misspelled words are underlined while you write, using your system's dictionaries and language. Right-click a word for suggestions. Switch it off with **Check spelling** in the Aa menu. On Linux the dictionaries come from Enchant, so install one for your language (for example `hunspell-en_us`); without one nothing is underlined.

## Front and back matter

**⋯ → Front and back matter…** (in the sidebar) adds optional pages, each written in Markdown and left out when empty: a **copyright page** (a **Suggest copyright text** button fills in a start with your name and the year, which is written for fiction and should be changed for other books), a **dedication**, an **epigraph**, an **author's note**, **acknowledgments** and **about the author**. They go in the order of a printed book: copyright, dedication and epigraph after the title page; the author's note after the contents; acknowledgments and about the author after the last chapter. They are in print, the EPUB, the Word file and the exported Markdown, and the ones with headings are in the contents. Printing a few chapters leaves out the pages at the end. In the Word file, dedication and epigraph are not centred; set that in Word. They are kept in `book.json`.

## Printing part of the book

**Print / PDF** asks which chapters to include, the paper size (A4, US Letter, A5, B5, US Trade, Pocket), the margins in inches (top and bottom, inner and outer, so that a bound book can have a wider margin by the binding; the pages alternate in a saved PDF file, and in the system print window every page gets the average), and whether to save a PDF file directly (Linux) or open the system print window. **Text options…** sets the font, text size (10 to 14 pt) and line spacing of the printed book; the defaults are what it always was (the writing font, 11.5 pt, spacing 1.55). Choose the paper in Lekhani's window, not the system one, so the cover and front pages fit it. Leave it as `all`, or write a range by the chapter numbers in the sidebar: `1-4`, `2-6`, `7-` (from 7 to the end), or several at once such as `1-3, 5, 8-10`.

## Status and synopsis

In the ⋯ menu above the text, **Status and synopsis…** sets a chapter's status (idea, draft, revising or final) and a short synopsis. The status shows as a coloured dot beside the chapter number in the sidebar. Hover over a chapter to read its synopsis. Both are kept in `book.json`, not in the chapter file.

## Title page and contents

**⋯ → Title page…** (in the sidebar) sets a subtitle, an author, an optional cover image (**Choose cover…**) and front matter, such as a dedication or a copyright line, written in Markdown. When you **Print / PDF**, a "Front pages" choice adds the cover, a title page and a contents list before the chapters. The contents list has no page numbers. The same details start the exported Markdown file.

## Writing goals

**⋯ → Writing goals…** sets the words you want to write each day, the length of the finished book, and a deadline (written `2026-12-31`). Leave a box empty for no goal. The sidebar then shows today's progress, how many days in a row you met the daily goal, and, with a target and a deadline, the words a day you still need. "Today" counts words added since the book was first opened that day, so deleting text lowers it. A day still in progress does not break your streak. The daily counts are kept in `progress.json` in the book folder.

## Comparing versions

In **History**, choose a version and press **Compare**. It appears on the left and the current text on the right, with changed words marked (removed ones struck through, added ones highlighted). Long unchanged stretches are folded into "N unchanged lines". Use **Compare with** to set the right side to another version instead.

## Typewriter scrolling

Tick **Typewriter scrolling** in the Aa menu to keep the line you are writing in the middle of the screen while you type or move with the arrow keys. Clicking with the mouse does not move the text. It is on by default and remembered on this computer.

## Live formatting

Tick **Live formatting (experimental)** in the Aa menu to see headings, bold, italic, code, links, quotes, bullets, pictures, formulas, rules, code blocks, tables and note links as they will look, with the Markdown signs hidden on every line but the one you are on. The file itself is unchanged. It is on by default and remembered on this computer.

## Export as EPUB

**Export EPUB** in the sidebar saves the book as an EPUB 3 e-book, for e-readers and reading apps. It has the cover, title page, front matter, a contents list, every chapter and the images they use. Raw HTML in your text is shown as text, and links other than web, mail and in-page links are removed. The language is set to English. Check the result in your reading app.

## Parts and scenes

**Parts** group chapters under headings such as "Part I: The Fall". Add one at the end with **⋯ → New part…** in the sidebar, or open a chapter's **⋯** menu and choose **Start a part here…**: that chapter, and the ones after it in its part, move into the new part. Drag a chapter onto or below a heading to put it in that part (dropping on the heading makes it the part's first chapter). Each heading has its own **⋯** menu to rename it, move it up or down with its chapters, or remove the heading, which keeps the chapters. Chapters keep one running number across parts.

Print, EPUB and the exported Markdown show each part's title before its first chapter, and the contents list groups the chapters. In the Markdown, parts are `##` headings and chapters `###` when a book has parts.

**Scenes** are the stretches of a chapter between lines of `---` (or `***`). The **Scenes** menu above the text lists them with their first words and word counts; choose one to jump to it. **Split chapter here…** in the chapter's **⋯** menu moves the text from the cursor's line on into a new chapter after this one; the chapter's whole earlier text stays in its History.

## Story bible and links to notes

Under **Notes** in the sidebar, besides World notes, Timeline and To do, you can add **Characters**, **Places** and **Other notes**. Each has its own page, starting from a short template for characters and places. Titles must be different from each other and cannot contain `[`, `]` or `|`. A note's **⋯** menu above the text renames or deletes it; a deleted note's file goes to the book's `trash` folder.

Write `[[Ann Lee]]` in a chapter or note to link to that note, or `[[Ann Lee|the captain]]` to show other words. In the preview the link opens the note; in the editor, Ctrl+click (Cmd+click on a Mac) opens it. The **Link** menu inserts one at the cursor, using any words you have selected as the words shown. A link to a note that does not exist is shown greyed out. A note's **Linked from** menu lists the chapters that link to it. When you rename a note you can choose **Rename and update links**: links elsewhere follow the new name, and each changed text is kept in its history. Printing, EPUB and Markdown export show only the words of a link.

## Curly quotes

Open **⋯ → Curly quotes** to set the straight quotes you typed as curly ones (“ ”, ‘ ’), `--` as – and `...` as …, in the preview, print, EPUB and Word. It is off by default and belongs to the book. The Markdown is not changed, and code is left alone.

## Formulas

Write LaTeX between dollar signs: `$E = mc^2$` in a line, or `$$ ... $$` for a centred formula (on lines of its own, or in one line). There must be no space just after the opening or just before the closing single `$`, so prices such as "$5 and $10" stay text; use `\$` for a dollar sign next to a formula. The preview and printing use KaTeX, whose fonts are bundled, so it works offline. The EPUB export writes MathML, which EPUB 3 readers draw (an old reader may show nothing). Read aloud skips formulas. The Word export does not convert them: they stay as the typed LaTeX. A formula that cannot be read is shown as typed, in red.

## Export as Word

**Export as Word** in the sidebar saves the book as a `.docx` file for editors, agents and anyone who works in Word or LibreOffice. It has the cover, title page, front matter, a contents page, parts and chapters as real headings (each chapter starts on a new page), bold and italic, quotes, bullet and numbered lists, scene breaks, links and images with their captions. The contents page is a Word field: when you open the file, Word asks whether to update fields. Say yes to fill in the page numbers. The page is A4 with page numbers in the footer; change it in Word if you need Letter. WebP images cannot be included, and are reported.

## Working with AI agents and other programs

The book is plain files, so a tool such as Claude Code or Codex, or a sync program, can edit it while Lekhani is open. The app looks for changes every two seconds and when its window gets focus, and shows new chapters, titles and text without a restart. When another program changes the chapter you have open and you have not typed anything unsaved, the new text appears and the text that was on screen is kept in the chapter's History ("Before another program's change"). If you have unsaved typing, it is kept, and you choose between **Keep my text** and **Load the file**, as for any other change to the file.

Every new book starts with these two files. For a book made earlier, **⋯ → Agent instructions…** writes `AGENTS.md` and `CLAUDE.md` in the book's folder. They explain how the book is stored, the writing conventions, and the rules an agent should follow: focused edits, no deleting files, and care with `book.json`. Files that already exist are left alone. The app itself never sends your text anywhere. An agent talks to its own provider, so only use one you are happy to share the manuscript with.

## Read aloud

Lekhani can read your text aloud with a speech server that you run, such as the Kokoro server. It is off until you turn it on.

1. **⋯ → Read aloud settings…** in the sidebar (or the first time you press **Listen**). The dialog says where your text will go. Enter the server's address (the default is `http://127.0.0.1:8000`), then choose a voice and speed. The server needs `GET /voices` and `POST /tts` with `{"text": …, "voice": …}`, answering with WAV audio.
2. Select text, right-click and choose **Read aloud**; or press **Listen** in the toolbar to read the selection, or everything from the cursor to the end of the chapter.
3. A bar shows the sentence being read, with previous, pause, next, stop and a speed choice. The sentence is highlighted in the editor.

Text is sent one sentence at a time, two sentences ahead of the one playing, and audio already fetched is reused. Markdown marks, images, code blocks and scene breaks are not read. A server on your own computer keeps the text there; any other server must use `https`. Speech settings are kept on this computer, not in the book. The app makes the requests, so the page itself still cannot reach the internet.

**Saving audio:** **⋯ → Save chapter as audio…** in a chapter's menu, or right-click selected text and choose **Save audio…**, speaks the text and saves it as one WAV file you choose (about 3 MB per minute). It shows how much will be sent and asks first, then shows progress with a Cancel button. The speed setting does not apply to the saved file. A partly made file is deleted if it fails or you cancel.

On Linux the web view plays the sound through GStreamer. The AppImage carries the plugins it needs. The `.deb` and `.rpm` use the ones on your system, so install `gstreamer1.0-plugins-good` (Debian, Ubuntu) or `gst-plugins-good` (Arch, Fedora; with `gst-plugins-base`). If they are missing, **Listen** says so instead of starting, because playing without them would make the web view stop responding.

### MCP server for agents

For more than editing files, Lekhani can serve the book to an agent through the Model Context Protocol. It is off until you turn it on, for each book.

1. **⋯ → Agent access…** in the sidebar. Read the notice: Lekhani sends nothing, but the agent sends the text it reads to its AI provider.
2. Turn it on, then **Copy Claude Code command** (or **Copy Codex command**) and run it once in a terminal. For Claude Code it looks like `claude mcp add lekhani -- "/path/to/lekhani" --mcp "/path/to/MyBook"`. For Codex you can instead add this to `~/.codex/config.toml`: `[mcp_servers.lekhani]` with `command = "/path/to/lekhani"` and `args = ["--mcp", "/path/to/MyBook"]`.
3. Ask the agent to work on the book. It can list, read, search, add, move, rename and edit chapters, and read and edit notes. It can only reach that one book, and there is no way for it to delete anything.

The agent starts `lekhani --mcp` itself when it needs it; no window opens. Before each change the earlier text is saved in the chapter's History as **Before an agent's change**, so you can restore it. The app notices the change within a couple of seconds and shows it. If you have unsaved typing in the same chapter, you are asked which text to keep. The app and the agent take turns using the book through a lock, so they cannot damage `book.json` by writing at once. **Agent access…** also turns it off again; that works on the agent's next call.

The AppImage's path is the file you downloaded, so keep it where it is, or copy the command again after moving it. On Windows the server uses the same `lekhani.exe`; it has not been tried there.

## Comments

Select words in the editor, right-click and choose **Comment…**, or use **Comments → Comment on the selection…** in the toolbar, and write your note. The words are underlined in the editor and in the preview, and the sidebar shows a 💬 count beside a chapter with open comments.

The **Comments** menu lists the comments on the chapter or note on screen. **Go to** takes you to the words, **Resolve** puts a comment away (it stays under "Resolved" and can be reopened), **Edit…** changes it and **Delete…** removes it for good.

Comments are kept in `comments.json` in the book's folder, not in the text, so print and the Markdown, EPUB and Word exports never contain them, and they are included in backups. Each comment remembers its words and a little of the text around them, so it stays with those words when you edit the chapter, even if the same words appear elsewhere. If you change or delete the commented words, the comment says it can no longer be placed; you can still read, resolve or delete it. A comment goes with its text when you split a chapter, and is deleted when its chapter or note is deleted for good.

An agent connected through the MCP server can read your comments (`list_comments`) and leave its own (`add_comment`) instead of changing your words. They appear like yours.

## Pictures: paste, drop, size and position

- **Paste** a copied picture or screenshot (Ctrl+V) into the text, or **drag a picture file** from your file manager onto the window. You are asked for a description, an optional caption, a width and a position, then it is added to the book's `images` folder and inserted at the cursor. Dragging text inside the editor does not work on Windows.
- **Size and position:** put the cursor on a picture's line and choose **⋯ → Image size and position…**. Width is full, 75%, half or a quarter of the text; position is centred, left or right. The choice is written after the picture's name, for example `![A cat](images/cat.png#w=50&a=right "Our cat")`. Other Markdown programs ignore it. The preview, print, EPUB and Word export all use it.
- **Number figures:** **⋯ → Number figures** makes captions begin "Figure 2.1:", numbered within each chapter (chapter 2's first captioned picture is 2.1). It shows in the preview, print, EPUB and Word. The Markdown export keeps the captions as you wrote them.
- **Unused images:** **⋯ → Unused images…** lists the pictures in the book's `images` folder that no chapter, note, trashed chapter, front matter or cover uses, and removes them if you agree. A backup is made first and keeps a copy of each. An earlier version in History may still use one.

## User guide

The start screen (and **⋯ → User guide** in any book) opens the user guide: a real book of twelve chapters in four parts, with a cover, notes, pictures and links, that introduces each part of Lekhani and can be tried on its own pages. It is carried inside the program, so it works offline and with no files to install.

The first time, Lekhani writes it to a `User Guide` folder in the program's data folder; it opens from there afterwards, so notes or comments you add stay. A new version of Lekhani replaces that folder with its own copy of the guide, so keep your own writing in your own books.

The guide's text is in `src-tauri/guide/chapters/*.md` and is built into the program (`src-tauri/src/guide.rs` lists the chapters and parts). Its three pictures are drawn by `src-tauri/guide/make_images.py` (needs Pillow). Update the guide when a feature changes.

## Formatting tools

In Write and Split modes a row above the text has bold, italic, strikethrough, heading, quotation, bullet list, numbered list, web link, code and scene break. They write Markdown for you: select words (or leave the cursor in a word) and press a tool, press it again to take it off. Heading steps from `##` to `###` to none. Quotation and lists apply to the selected lines. Ctrl+B, Ctrl+I and Ctrl+K are bold, italic and link (Cmd on a Mac). The scene break puts `---` on a line of its own after the cursor's line.

**Line numbers:** tick **Line numbers** in the Aa menu to number the lines of the text in Write and Split. It is on by default, remembered on this computer, and a wrapped paragraph keeps one number.

## Themes

The **Aa** menu has eight themes: Dark, Dim grey, Nord and Solarized dark; Light, Sepia paper, Sage green and Solarized light. Each keeps text and muted text at a contrast of at least 4.5:1. A **Line spacing** slider (1.1 to 2.2) sets the room between lines in the editor and preview. Both are remembered on this computer; print and exports are not affected.

## License

Lekhani is free software under the [MIT License](LICENSE).
