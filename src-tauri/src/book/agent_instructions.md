# Working on "{title}"

This folder is a book written in Lekhani, a desktop writing app. It is plain files, so you can read and edit it directly. The app notices changes within a couple of seconds and shows them to the writer. Follow the rules below so the book is never damaged.

## What is where

- `book.json` lists the book: its title, settings, and the chapters in order (each with an `id` and a `title`, and sometimes `status`, `synopsis` and `part`). Read it first.
- `chapters/<id>.md` is the text of one chapter, in Markdown. The file name is the chapter's `id`, not its title. The title is only in `book.json`, so a chapter file does not begin with a title heading.
- `notes/` holds notes. `world.md`, `timeline.md` and `todo.md` are fixed notes. Other files, named by id, are characters, places and other notes listed under `bible` in `book.json`.
- `images/` holds pictures used in chapters.
- `trash/` holds removed chapters. `backups/` and `.app/` belong to the app: never read, change or delete anything in them.

`book.json` has these keys: `format` (leave as 1), `title`, `settings`, `chapters`, `trash`, and optionally `parts` (headings that group chapters) and `bible` (characters, places and other notes). A chapter's `part` is the `id` of its part, or missing before the first part. Chapters must stay in the order of their parts.

Chapter numbers are not stored: they come from the order in `chapters`.

## Writing conventions

- A line of `---` on its own between blank lines is a scene break.
- A paragraph written as `*(like this)*` is a stage direction or aside.
- An image is `![description](images/name.png "Optional caption")`. Do not remove or rename files in `images/`.
- `[[Ann Lee]]` links to the note called "Ann Lee". `[[Ann Lee|the captain]]` shows other words. Keep links exactly as they are unless asked to change them.

## Tools

If your tool list includes Lekhani's tools (`list_chapters`, `read_chapter`, `replace_in_chapter`, `write_chapter`, `add_chapter`, `move_chapter`, `rename_chapter`, `search`, `list_notes`, `read_note`, `write_note`, `list_comments`, `add_comment`, `resolve_comment`), prefer them to editing files. They take the lock, keep the earlier text in History and check ids for you. Use `replace_in_chapter` for small edits. They only work while the writer has agent access turned on in the app.

## Rules

1. Make focused edits. Keep the author's voice and wording. Do not rewrite whole chapters unless asked.
2. Do not delete any file. To remove a chapter or note, ask the writer to do it in the app.
3. Edit chapter text by changing the chapter's `.md` file. When the app sees the change it keeps the previous text in that chapter's History, so the writer can restore it. If the writer has unsaved typing in the same chapter, the app asks them which text to keep, so avoid editing the chapter they have open.
4. To add a chapter: create `chapters/<id>.md` first, where `<id>` is 32 random lowercase hexadecimal characters, then add `{"id": "<id>", "title": "..."}` to `chapters` in `book.json` at the right place. Never reuse or change an existing `id`.
5. Change `book.json` only for structure: adding, renaming or moving chapters. Keep it valid JSON, change as little as possible, and write it by saving a temporary file and renaming it over the old one, so the app never reads half a file.
6. Do not write text that the writer did not ask for into their chapters. Put suggestions, questions and summaries in your reply, or in `notes/todo.md` if the writer asks you to. With Lekhani's tools, `add_comment` leaves a suggestion beside the exact words without changing them.
7. Comments are in `comments.json` beside `book.json`. Read them, but make changes to them through the tools, not by editing the file.
8. The manuscript is private. Do not send it anywhere the writer has not agreed to.
