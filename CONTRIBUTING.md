# Contributing to Lekhani

Thank you for wanting to help. Lekhani is an offline-first desktop app for
writing books in Markdown, built with Tauri 2 (Rust) and React with TypeScript.
Bug reports, testing, documentation and code are all welcome.

By contributing you agree that your work is released under the
[MIT License](LICENSE).

## Where help is most useful

- **Testing on Windows and macOS.** Most of the work has been tried on Linux
  only. Reports of what works and what breaks are very valuable.
- **Bugs and small improvements.** Anything you hit while writing a real book.
- **Features that are not built yet**, listed in `Req.md`: an assistant panel,
  other speech services, sync between devices, an encrypted book, and mobile.
  Please open an issue first for these so we can agree on the approach.

## Reporting a bug

Open an issue and include:

- your system (Linux distribution, Windows or macOS version) and how you
  installed Lekhani (AppImage, `.deb`, `.rpm`, installer, or built from source);
- the version (the installer file name shows it, for example `0.3.0`);
- the steps that cause it, what you expected and what happened;
- for lag or freezes, what the system monitor shows for `lekhani` and the
  `WebKit*Process` programs while it happens.

Never attach a book you do not want to share. A small example that shows the
problem is better.

## Setting up

The [README](README.md) lists what to install for your system and how to run
the app:

    npm install
    npm run tauri dev

The interface reloads at once when you change it. Rust changes rebuild and
restart the app. `npm run dev` on its own cannot open books, so use
`npm run tauri dev`.

## Before you open a pull request

Run the same checks as CI:

    npm test
    npm run build
    cd src-tauri
    cargo clippy --locked --all-targets -- -D warnings
    cargo test --locked

Pull requests that fail these are hard to merge. Clippy warnings count as
errors.

Please also:

- keep each pull request to one change, and say in the description what it
  does and how you tried it;
- add or update tests when you change behaviour. Rust tests sit next to the
  code (for example `src-tauri/src/book/tests.rs`), and interface tests are
  `*.test.ts` files beside the code in `src`;
- update the user guide (`src-tauri/guide/chapters/`) and the README when you
  change something a writer would notice;
- not bump the version. Releases are made by the maintainer.

The project has never been run through `cargo fmt`, so please do not reformat
files you are not otherwise changing. It makes reviews much harder.

## How the code is laid out

| Folder | What is in it |
|---|---|
| `src/` | The interface: React components (`components/`), editor and preview (`preview/`), state (`store/`), reading aloud (`speech/`) |
| `src-tauri/src/` | The Rust core: books and chapters (`book/`), saving, history, backups, search, EPUB and DOCX export, the MCP server (`mcp.rs`), the bundled guide (`guide.rs`) |
| `src-tauri/guide/` | The user guide, itself a Lekhani book |
| `packaging/arch/` | The Arch Linux `PKGBUILD` |
| `Req.md` | The requirements and the list of planned work |

## Principles

These keep the app what it is, so changes should respect them:

- **A book is plain files.** One Markdown file per chapter in an ordinary
  folder. Git, backups and other tools must keep working on it.
- **Offline first.** Nothing is sent anywhere unless the writer asks for it.
- **Never lose writing.** Saves, history and backups matter more than speed
  or tidy code. Be careful with anything that writes or deletes files.
- **Stay light.** Prefer small dependencies, and check that typing stays
  smooth in a long book.

## Questions

Open an issue and ask. Early questions are better than a large pull request
that goes in the wrong direction.
