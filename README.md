# Lekhani

An offline-first desktop application for writing books. See `Req.md`.

## Run and build

    npm install
    export CARGO_TARGET_DIR=$HOME/.cache/lekhani-target   # optional: keeps build output off this drive
    npm run tauri dev
    NO_STRIP=true npm run tauri build                      # installers in $CARGO_TARGET_DIR/release/bundle

`NO_STRIP=true` is set for the AppImage build on Arch Linux.

## Test

    npm test
    cd src-tauri && cargo test

## Backups

Each book keeps zip files in its `backups/` folder, made when it is opened, every
15 minutes and on closing, if anything changed. To restore one, unzip it into an
empty folder and open that folder in Lekhani.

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
