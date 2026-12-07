# Book Writer: Requirements and Tech Stack

Version 0.1 (draft), 5 December 2026
Project name: Lekhani

## 1. Goal

A lightweight, offline-first, cross-platform application for writing books, with flexible chapter ordering, live preview and safe storage of the manuscript.

## 2. Assumptions to confirm

| Topic | Default in this document |
|---|---|
| Platforms at launch | Windows, macOS, Linux |
| Mobile (Android, iOS) | Later phase |
| Manuscript format | Markdown files |
| Users | Single writer, no account needed |
| Language and script | English first, Unicode throughout |

## 3. Functional requirements

Priority: **M** = first release, **S** = soon after, **L** = later.

### Books and chapters

| ID | Requirement | Priority |
|---|---|---|
| F1 | Create, open and rename a book | M |
| F2 | Add a chapter at the end or between any two chapters | M |
| F3 | Reorder chapters by drag and drop, and with up/down controls | M |
| F4 | Renumber chapters automatically, with a configurable start (0 or 1) | M |
| F5 | Rename chapters | M |
| F6 | Remove a chapter to a trash, with restore and permanent delete | M |
| F7 | Show word count per chapter and for the whole book | M |
| F8 | Group chapters into parts (headings in the chapter list, numbered I, II, III; chapters keep one running number across parts and can be dragged between them), list the scenes of a chapter (split by a line of ---) with their word counts, and split a chapter in two at the cursor; parts appear in print, EPUB and the Markdown export | L |
| F9 | Give each chapter a status (idea, draft, revising, final) and a synopsis of up to 2000 characters; the status shows as a coloured dot in the sidebar and the synopsis as a tooltip; both stay with the chapter through the trash | S |

### Writing and preview

| ID | Requirement | Priority |
|---|---|---|
| W1 | Read, Write and Split modes | M |
| W2 | Live preview while writing | M |
| W3 | Focus mode and collapsible sidebar | M |
| W4 | Autosave (can be switched off) and manual save, with visible save state | M |
| W5 | Undo and redo | M |
| W6 | Light and dark themes, adjustable font and line width | M |
| W7 | Spell check: misspelled words underlined while writing, using the system dictionaries; can be switched off in the Aa menu | S |
| W8 | Typewriter scrolling: an option in the Aa menu that keeps the line being written in the middle of the screen, when typing or moving with the keys | L |
| W9 | Zoom the whole window in and out (50% to 200%) by keyboard, mouse wheel and on screen, with reset; remembered between sessions | M |
| W10 | In Split mode, the preview follows the editor while writing and scrolling; scrolling the preview does not move the editor | M |

### Images

| ID | Requirement | Priority |
|---|---|---|
| I1 | Insert an image from a file, with a description and an optional title shown as a caption | M |
| I2 | Copy inserted images into the book's `images/` folder; accept PNG, JPEG, WebP and GIF up to 20 MB | M |
| I3 | Show images and captions in preview, print and PDF | M |
| I4 | Markdown export copies the images used into an `images/` folder beside the exported file | M |
| I5 | Backups include images, keeping one copy of each in `backups/images/` instead of repeating them in every zip | M |
| I6 | Paste (a copied picture or screenshot) and drag and drop pictures into the text, asking for a description, caption, width and position; change the width (full, 75%, half, a quarter) and position (centred, left, right) of a picture already in the text. They are written after the picture's name, `images/name.png#w=50&a=right`, which other Markdown programs ignore, and are used by the preview, print, EPUB and Word export | S |
| I7 | Include images in EPUB and DOCX export | S |
| I8 | Remove unused images on request (those no chapter, note, trashed chapter, front matter or cover uses; a backup is made first and keeps a copy); number figures automatically as an option (a captioned picture becomes "Figure 2.1: Caption", numbered within each chapter, in the preview, print, EPUB and Word, not in the Markdown export) | L |

- An image is written in the chapter as `![description](images/name.png "Title")`.
- Image lines do not count as words.
- SVG is not accepted, because it can carry scripts.
- Images are never deleted automatically, since an earlier version of a chapter may use them.
- I7 depends on E3.
- Pictures dragged in from the file manager go in at the cursor, because the system hands the window the files' paths but not where they were dropped over the text. Dragging text within the editor does not work on Windows, a limit of the web view when it accepts dropped files.

### Search and revision

| ID | Requirement | Priority |
|---|---|---|
| R1 | Search across the whole book | M |
| R2 | Version history per chapter, with restore | M |
| R3 | Side-by-side comparison of a saved version with the current text or another version: changed words marked, long unchanged stretches folded | S |
| R4 | Find and replace across the book: plain text, optional match case, a preview of each chapter with its count and first match, untick chapters to leave out; the old text of each changed chapter goes to its history; image links are never changed | S |
| R5 | Comments on passages: select words in the editor, right-click and choose Comment (or use the Comments menu in the toolbar) and write a note. Commented words are underlined in the editor and the preview; the Comments menu lists them with Go to, Resolve and Reopen, Edit and Delete; a chapter with open comments shows a count in the sidebar. They are kept in `comments.json` beside `book.json`, not in the text, so exports and print never contain them. Each remembers the words and the text around them, so it follows them when the text is edited; if the words are changed or removed it says so. They go with the text in a split, are included in backups and are removed when a chapter is deleted for good. Agents can read and leave comments through the MCP server | L |

### Notes and planning

| ID | Requirement | Priority |
|---|---|---|
| N1 | World notes and to-do notes | M |
| N2 | Story bible: characters and places as notes you add, rename and delete (each starts from a short template), a Timeline note, and the World notes and To do notes; all are searched and can be found by find and replace | S |
| N3 | Links from text to notes: write [[Ann Lee]] or [[Ann Lee\|the captain]]; links open the note in the preview and with Ctrl+click in the editor, a Link menu inserts them, a note lists the chapters that link to it, renaming a note can update its links, and exports show the words only | L |
| N4 | Writing goals: words a day, a target for the finished book and a deadline; the sidebar shows today's progress, the days in a row on which the daily goal was met, and the words a day still needed to finish on time. Daily counts are kept in `progress.json` in the book | S |

### Export and backup

| ID | Requirement | Priority |
|---|---|---|
| E1 | Export the book as one Markdown file | M |
| E2 | Print and save as PDF, for the whole book or chosen chapters (such as 1-4, 2-6 or 1-3, 5), by the numbers shown in the sidebar | M |
| E3 | Export EPUB and DOCX, both made by the app with the cover, title page, front matter, contents, parts, chapters and images; no Pandoc needed. The DOCX has real headings and a contents field that Word fills with page numbers when the file is opened | S |
| E4 | Cover image (printed as the first page), title page (title, subtitle, author), front matter (a dedication or copyright page in Markdown) and a table of contents, for print and PDF, chosen in the print dialog; the title page and front matter also start the exported Markdown. The contents list has no page numbers, because the web view cannot compute them | S |
| E5 | Automatic local backups | M |
| E6 | Import existing Markdown files as chapters: several at once, in natural file-name order; a first `# Heading` becomes the chapter title; all or nothing | S |
| E7 | Sync between devices | L |
| E8 | Optional encryption | L |

### Read aloud (text to speech)

Reads selected text using a speech service that the writer configures, starting with the writer's own local Kokoro server.

| ID | Requirement | Priority |
|---|---|---|
| T1 | Select text, right-click and choose **Read aloud** (the menu keeps Cut, Copy and Paste and appears only when text is selected); or press **Listen** in the toolbar to read the selection, or from the cursor to the end of the chapter; pause, previous sentence, next sentence and stop, and a speed choice | L |
| T2 | Send one sentence per request, cutting sentences over about 300 characters, and fetch two ahead while one plays; Markdown symbols, image lines, code blocks and scene breaks are not read | L |
| T3 | Connect to the local Kokoro server: URL (default `http://127.0.0.1:8000`), voice from `GET /voices`, speed; audio from `POST /tts` with `{text, voice}`, returned as WAV | L |
| T4 | Off by default, with a clear notice of where the text is sent, shown when it is turned on; a server on the writer's own computer keeps it offline; reading more than 5,000 characters asks first, showing the size | L |
| T5 | Keep any API key in the system keychain (only needed once T6 exists), and no speech settings in the book folder: they are kept on this computer, like the view settings | L |
| T6 | Other services: an OpenAI-compatible speech API, or a custom request (URL, headers, a body containing `{{text}}`, and where the audio is in the reply) | L |
| T7 | Highlight the sentence being read in the editor (not in the preview), and read from the cursor to the end of the chapter | L |
| T8 | Show the character count before reading long selections, and reuse audio already fetched (up to 48 MB, oldest dropped first) | L |
| T9 | Save the audio to a file, for audiobook drafts: a whole chapter (chapter ⋯ menu) or the selected text (right-click) becomes one WAV file at normal speed with a short pause between sentences; progress is shown with a Cancel button; the file is written as it goes, and nothing is left behind if it fails or is cancelled | L |

- Built: T1 to T5 and T7 to T9 (with Kokoro). Not built: T6 (other services).
- Build order: first test audio playback in the Linux webview; then T1 to T5; then T6 to T8; T9 last.
- Rust makes the requests, so the page stays blocked from the internet. HTTPS is required except for a server on the same computer.
- Linux playback depends on installed media plugins, and the AppImage may need to bundle them. Playing audio from Rust is the fallback.
- A custom right-click menu must keep Cut, Copy and Paste, and should appear only when text is selected, so spelling suggestions stay available.
- Services needing multi-step sign-in or live streaming would need their own adapters.
- The writer's "Kokoro Read Aloud" browser extension (the `tts` project) already does sentence splitting, the playback queue and highlighting; port these.
- The local server is currently set up for English only.

### AI agents

Lets the writer use their own agent, such as Claude Code or Codex.

| ID | Requirement | Priority |
|---|---|---|
| A1 | Refresh the screen when files change on disk, without losing unsaved text: the app checks every two seconds and when its window gets focus; the chapter list, notes and the open chapter update; the text that was on screen goes to the chapter's history; unsaved typing is kept and the existing conflict choice is offered | L |
| A2 | Instructions file in the book folder (`CLAUDE.md`, `AGENTS.md`) explaining its rules; written when a book is created, and on request from the ⋯ menu for older books; never overwrites an existing file | L |
| A3 | MCP server on the Rust core to list, read, add, move, rename, edit and search chapters, and to read and edit notes. It is the app's own program started as `lekhani --mcp <book folder>` (no second executable), speaking JSON lines over standard input and output; the writer gets the exact `claude mcp add` and `codex mcp add` commands from the app. Edits can replace one passage that appears exactly once, so an agent need not rewrite a chapter | L |
| A4 | Save a version before an agent changes a chapter or note, record its source ("Before an agent's change" in History), and allow restore | L |
| A5 | Agent access is off by default for each book, with a clear notice that the agent sends manuscript text to its AI provider; it is turned on and off from the sidebar ⋯ menu, and turning it off takes effect on the agent's next call | L |
| A6 | Limit agents to the one book named when the server starts; there is no tool to delete, trash or permanently delete anything; titles and ids are checked like the app's own | L |
| A7 | Assistant panel inside the app, with changes to accept or reject (only if there is demand) | L |

- A4 depends on version history (R2).
- A3 needs a file lock shared between processes, so the app and the server cannot rewrite `book.json` at once: both take an exclusive lock on `.app/lock` for each operation. The system releases it if a program dies.
- Built: A1 to A6. Not built: A7 (assistant panel).
- Before A7, check each provider's terms, especially on using a personal subscription login from another app.
- A4 to A6 apply to any agent access that the app provides. An agent that the writer runs directly on the folder is outside the app's control.

## 4. Non-functional requirements

| Area | Target (goals to measure, not guarantees) |
|---|---|
| Installer size | Under 20 MB, without Pandoc |
| Memory | Under 200 MB with a 150,000-word book open |
| Startup | Under 1 second on a typical laptop |
| Typing | No visible lag in a 10,000-word chapter |
| Offline | All writing features work without internet |
| Data safety | Atomic saves; no silent data loss |
| Privacy | No telemetry by default |
| Accessibility | Full keyboard use, including reordering |

## 5. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| App framework | Tauri 2 | Uses the system webview |
| Backend | Rust | Exposed to the UI as Tauri commands |
| UI | React, TypeScript, Vite | Static build, no server-side rendering |
| Editor | CodeMirror 6 | Edits Markdown source directly |
| Preview | markdown-it, with HTML sanitising | Updates after a short typing pause |
| Drag and drop | dnd-kit | Sortable chapter list |
| UI state | Zustand | |
| Database | SQLite with FTS5 | Search index and history |
| Export | Print CSS for PDF; Pandoc for EPUB and DOCX | Pandoc is an optional install |
| Tests | Vitest, `cargo test` | |

**Editor choice:** earlier discussion suggested TipTap. This draft uses CodeMirror 6 because Markdown is the storage format, and editing the source avoids conversion losses. Choose TipTap instead if you want formatted (WYSIWYG) editing.

## 6. Architecture

```
React UI  →  BookStore interface  →  Tauri commands  →  Rust core  →  Files + SQLite
```

- UI components use only the `BookStore` interface, never Tauri calls directly.
- Core logic stays in plain Rust modules; commands are a thin layer.

```ts
export interface BookStore {
  createBook(path: string, title: string): Promise<BookInfo>;
  openBook(path: string): Promise<BookInfo>;
  bookInfo(): Promise<BookInfo>;
  renameBook(title: string): Promise<void>;
  setChapterStart(start: 0 | 1): Promise<void>;

  listChapters(): Promise<ChapterMeta[]>;
  /** afterId null = first. Resolves to the new chapter's id. */
  createChapter(title: string, afterId: string | null): Promise<string>;
  readChapter(id: string): Promise<ChapterText>;
  /** Rejects with kind "conflict". */
  saveChapter(id: string, text: string, revision: string): Promise<Saved>;
  renameChapter(id: string, title: string): Promise<void>;
  moveChapter(id: string, afterId: string | null): Promise<void>; // null = first

  trashChapter(id: string): Promise<void>;
  listTrash(): Promise<TrashedMeta[]>;
  restoreChapter(id: string): Promise<void>;
  deleteChapter(id: string): Promise<void>;

  listVersions(id: string): Promise<Version[]>; // newest first
  readVersion(id: string, version: number): Promise<string>;
  /** Keeps the file as it is now. outside: it is about to be overwritten. */
  saveVersion(id: string, outside: boolean): Promise<void>;
  restoreVersion(id: string, version: number): Promise<void>;

  search(query: string): Promise<SearchHit[]>;

  /** Asks for an image file. Resolves to its file name, or null if cancelled. */
  chooseImage(): Promise<string | null>;
  /** Copies the chosen file into the book. Resolves to its name in `images`. */
  addImage(): Promise<string>;
  /** The address from which the page can load an image in the open book. */
  imageUrl(bookPath: string, name: string): string;

  /** Asks where to save. Resolves to null if cancelled. */
  exportMarkdown(): Promise<Exported | null>;
  /** Opens the system print dialog for the page. */
  print(): Promise<void>;
  /** Resolves to the path of the backup holding the current book. */
  backUp(): Promise<string>;
}
```

## 7. Data design

```
MyBook/
  book.json          title, settings, chapter order and titles
  chapters/<id>.md
  notes/<id>.md
  trash/
  images/            pictures used in chapters and notes
  .app/index.db      search index (can be rebuilt)
  .app/history.db    version history
  backups/           zip files, and one copy of each image in backups/images/
```

- Each chapter has a permanent ID. Numbers are calculated from its position, never stored.
- Markdown files and `book.json` are the source of truth.
- The search index can be rebuilt from the files. History cannot, so it has its own database, and `history.db` is included in backups.
- History is stored as compressed snapshots, with older ones thinned out.

## 8. Performance and safety rules

- Load only the open chapter; keep only metadata for the others.
- Use one editor instance and swap its content.
- Save chapters and `book.json` by writing a temporary file, then renaming it over the original.
- Detect changes made to files by other programs before overwriting.
- Give the app only the Tauri permissions it needs, limited to the book folder.
- Reject file paths that leave the book folder.

## 9. Milestones

| # | Deliverable | Done when |
|---|---|---|
| 1 | Skeleton | Tauri app builds on all three desktop systems |
| 2 | Chapters and editor | F1 to F7, W4 and W5 work |
| 3 | Preview and modes | W1 to W3, W6, W9 and W10 work |
| 4 | Search, history, notes | R1, R2 and N1 work |
| 5 | First release | E1, E2, E5 and I1 to I5 work; targets in section 4 measured; installers built |
| 6 | Follow-up | S priority items |
| 7 | Later | Mobile, sync and other L priority items |
| 8 | AI agents | A1 and A2 first, then A3 with A4 to A6; A7 if wanted |
| 9 | Read aloud | Playback test passes, then T1 to T5; T6 to T9 if wanted |

## 10. Risks

| Risk | Mitigation |
|---|---|
| Webview differences, especially on Linux | Test on all systems from milestone 1 |
| Rust learning curve | Keep the core small and well tested |
| Mobile support needs extra work | Prototype before committing to dates |
| Installer signing and notarisation | Plan certificates before the first release |
| An agent damages or rewrites text | Version saved before changes (A4); agents use the MCP server instead of editing `book.json` |
| Manuscript privacy with AI providers | Opt-in only (A5); writing features stay fully offline |
| Manuscript privacy with speech services | Opt-in only (T4); a server on the writer's own computer is supported |
| Audio does not play in the Linux webview | Test before building; play from Rust if needed |
