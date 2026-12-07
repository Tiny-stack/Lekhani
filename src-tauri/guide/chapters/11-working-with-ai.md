## Your book is plain files

Because a book is a folder of Markdown, any program can work on it, including AI tools such as Claude Code or Codex that you already use in a terminal. Lekhani checks for outside changes every two seconds and whenever its window gets focus, and shows new chapters and text without a restart.

If another program changes the chapter you have open and you have not typed anything new, the new text appears, and what was on screen is kept in the chapter's History. If you *have* typed something unsaved, yours is kept, and you choose between **Keep my text** and **Load the file**.

## Instructions for the agent

Every new book starts with two files, `AGENTS.md` and `CLAUDE.md`. They tell an agent how the book is stored, the writing conventions, and the rules to follow: make focused edits, never delete files, and be careful with `book.json`. Run an agent in the book's folder and it will read them. For a book made before this feature, **⋯ → Agent instructions…** writes them; files that exist are left alone.

## The MCP server

For more than file editing, Lekhani can serve the book to an agent through the Model Context Protocol. It is off until you turn it on, for each book.

1. Choose **⋯ → Agent access…**. Read the notice.
2. Turn it on, then **Copy Claude Code command** (or **Copy Codex command**) and run it once in a terminal.
3. Ask the agent to work on the book.

The agent can list, read, search, add, move, rename and edit chapters, and read and edit notes. It can also read your comments and leave its own instead of changing your words. It reaches only that one book, and **it cannot delete anything**. Before each change the earlier text is saved in the History as *Before an agent's change*, so you can always restore it.

## An honest note about privacy

Lekhani itself never sends your text anywhere. An agent talks to its own provider, and what it reads goes there. Use only an agent whose provider you are happy to share your manuscript with.
