//! Thin layer between the UI and the core. The UI passes a folder only when
//! creating or opening a book; everything else is addressed by chapter id.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::http::{Response, StatusCode};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::book::{Book, BookInfo, ChapterMeta, ChapterText, Saved, TrashedMeta};
use crate::error::{Error, Result};
use crate::history::Version;
use crate::images;
use crate::speech;
use crate::search::SearchHit;

#[derive(Default)]
pub struct OpenBook(Mutex<Option<Book>>);

impl OpenBook {
    /// The lock also keeps two operations from rewriting `book.json` at once.
    fn with<T>(&self, action: impl FnOnce(&Book) -> Result<T>) -> Result<T> {
        let guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let book = guard
            .as_ref()
            .ok_or_else(|| Error::Invalid("no book is open".into()))?;
        action(book)
    }

    fn replace(&self, book: Book) -> Result<BookInfo> {
        let info = book.info()?;
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(book);
        Ok(info)
    }
}

/// The image picked in the native dialog and not yet added. Keeping it here means
/// the page never names a file outside the book.
#[derive(Default)]
pub struct ChosenImage(Mutex<Option<PathBuf>>);

#[derive(Serialize)]
pub struct Exported {
    path: String,
    /// Images the book shows that could not be copied.
    missing: Vec<String>,
}

#[tauri::command]
pub fn create_book(state: State<OpenBook>, path: String, title: String) -> Result<BookInfo> {
    state.replace(Book::create(Path::new(&path), &title)?)
}

#[tauri::command]
pub fn open_book(state: State<OpenBook>, path: String) -> Result<BookInfo> {
    state.replace(Book::open(Path::new(&path))?)
}

#[tauri::command]
pub fn book_info(state: State<OpenBook>) -> Result<BookInfo> {
    state.with(Book::info)
}

#[tauri::command]
pub fn set_front(
    state: State<OpenBook>,
    subtitle: String,
    author: String,
    front: String,
    cover: String,
) -> Result<()> {
    state.with(|b| b.set_front(&subtitle, &author, &front, &cover))
}

/// Whether this computer can play the sound.
#[tauri::command]
pub fn speech_can_play() -> bool {
    speech::can_play()
}

/// The voices a speech server offers.
#[tauri::command]
pub async fn speech_voices(address: String) -> Result<Vec<String>> {
    tauri::async_runtime::spawn_blocking(move || speech::voices(&address))
        .await
        .map_err(|e| Error::Io(e.to_string()))?
}

/// Audio for one piece of text. The bytes go to the page as they are, not as a list of numbers.
#[tauri::command]
pub async fn speech_speak(address: String, voice: String, text: String) -> Result<tauri::ipc::Response> {
    tauri::async_runtime::spawn_blocking(move || speech::speak(&address, &voice, &text))
        .await
        .map_err(|e| Error::Io(e.to_string()))?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
pub fn book_fingerprint(state: State<OpenBook>) -> Result<String> {
    state.with(Book::fingerprint)
}

#[tauri::command]
pub fn keep_before_external(state: State<OpenBook>, id: String, text: String) -> Result<()> {
    state.with(|b| b.keep_before_external(&id, &text))
}

#[tauri::command]
pub fn write_agent_instructions(state: State<OpenBook>) -> Result<Vec<String>> {
    state.with(Book::write_agent_instructions)
}

#[tauri::command]
pub fn list_notes(state: State<OpenBook>) -> Result<Vec<crate::book::NoteMeta>> {
    state.with(Book::list_notes)
}

#[tauri::command]
pub fn create_note(state: State<OpenBook>, kind: String, title: String) -> Result<String> {
    state.with(|b| b.create_note(&kind, &title))
}

#[tauri::command]
pub fn rename_note(state: State<OpenBook>, id: String, title: String, update_links: bool) -> Result<usize> {
    state.with(|b| b.rename_note(&id, &title, update_links))
}

#[tauri::command]
pub fn delete_note(state: State<OpenBook>, id: String) -> Result<()> {
    state.with(|b| b.delete_note(&id))
}

#[tauri::command]
pub fn mentions(state: State<OpenBook>, id: String) -> Result<Vec<crate::book::Mention>> {
    state.with(|b| b.mentions(&id))
}

#[tauri::command]
pub fn list_parts(state: State<OpenBook>) -> Result<Vec<crate::book::PartMeta>> {
    state.with(Book::list_parts)
}

#[tauri::command]
pub fn create_part(state: State<OpenBook>, title: String, before: Option<String>) -> Result<String> {
    state.with(|b| b.create_part(&title, before.as_deref()))
}

#[tauri::command]
pub fn rename_part(state: State<OpenBook>, id: String, title: String) -> Result<()> {
    state.with(|b| b.rename_part(&id, &title))
}

#[tauri::command]
pub fn delete_part(state: State<OpenBook>, id: String) -> Result<()> {
    state.with(|b| b.delete_part(&id))
}

#[tauri::command]
pub fn move_part(state: State<OpenBook>, id: String, delta: i32) -> Result<()> {
    state.with(|b| b.move_part(&id, delta))
}

#[tauri::command]
pub fn split_chapter(state: State<OpenBook>, id: String, at_line: usize, title: String) -> Result<String> {
    state.with(|b| b.split_chapter(&id, at_line, &title))
}

#[tauri::command]
pub fn set_goals(state: State<OpenBook>, daily: u32, target: u32, deadline: String) -> Result<()> {
    state.with(|b| b.set_goals(daily, target, &deadline))
}

#[tauri::command]
pub fn record_progress(state: State<OpenBook>, today: String, total: usize) -> Result<crate::progress::Summary> {
    state.with(|b| b.record_progress(&today, total))
}

#[tauri::command]
pub fn rename_book(state: State<OpenBook>, title: String) -> Result<()> {
    state.with(|b| b.rename(&title))
}

#[tauri::command]
pub fn set_chapter_start(state: State<OpenBook>, start: u32) -> Result<()> {
    state.with(|b| b.set_chapter_start(start))
}

#[tauri::command]
pub fn list_chapters(state: State<OpenBook>) -> Result<Vec<ChapterMeta>> {
    state.with(Book::list_chapters)
}

#[tauri::command]
pub fn create_chapter(
    state: State<OpenBook>,
    title: String,
    after_id: Option<String>,
) -> Result<String> {
    state.with(|b| b.create_chapter(&title, after_id.as_deref()))
}

#[tauri::command]
pub fn read_chapter(state: State<OpenBook>, id: String) -> Result<ChapterText> {
    state.with(|b| b.read_chapter(&id))
}

#[tauri::command]
pub fn save_chapter(
    state: State<OpenBook>,
    id: String,
    text: String,
    revision: String,
) -> Result<Saved> {
    state.with(|b| b.save_chapter(&id, &text, &revision))
}

#[tauri::command]
pub fn rename_chapter(state: State<OpenBook>, id: String, title: String) -> Result<()> {
    state.with(|b| b.rename_chapter(&id, &title))
}

#[tauri::command]
pub fn move_chapter(state: State<OpenBook>, id: String, after_id: Option<String>) -> Result<()> {
    state.with(|b| b.move_chapter(&id, after_id.as_deref()))
}

#[tauri::command]
pub fn trash_chapter(state: State<OpenBook>, id: String) -> Result<()> {
    state.with(|b| b.trash_chapter(&id))
}

#[tauri::command]
pub fn list_trash(state: State<OpenBook>) -> Result<Vec<TrashedMeta>> {
    state.with(Book::list_trash)
}

#[tauri::command]
pub fn restore_chapter(state: State<OpenBook>, id: String) -> Result<()> {
    state.with(|b| b.restore_chapter(&id))
}

#[tauri::command]
pub fn delete_chapter(state: State<OpenBook>, id: String) -> Result<()> {
    state.with(|b| b.delete_chapter(&id))
}

#[tauri::command]
pub fn list_versions(state: State<OpenBook>, id: String) -> Result<Vec<Version>> {
    state.with(|b| b.list_versions(&id))
}

#[tauri::command]
pub fn read_version(state: State<OpenBook>, id: String, version: i64) -> Result<String> {
    state.with(|b| b.read_version(&id, version))
}

#[tauri::command]
pub fn save_version(state: State<OpenBook>, id: String, outside: bool) -> Result<()> {
    state.with(|b| b.save_version(&id, outside))
}

#[tauri::command]
pub fn restore_version(state: State<OpenBook>, id: String, version: i64) -> Result<()> {
    state.with(|b| b.restore_version(&id, version))
}

#[tauri::command]
pub fn search(state: State<OpenBook>, query: String) -> Result<Vec<SearchHit>> {
    state.with(|b| b.search(&query))
}

#[tauri::command]
pub fn set_chapter_details(state: State<OpenBook>, id: String, status: String, synopsis: String) -> Result<()> {
    state.with(|b| b.set_details(&id, &status, &synopsis))
}

#[tauri::command]
pub fn find_all(state: State<OpenBook>, find: String, match_case: bool) -> Result<Vec<crate::replace::Found>> {
    state.with(|b| b.find_all(&find, match_case))
}

#[tauri::command]
pub fn replace_all(
    state: State<OpenBook>,
    find: String,
    with: String,
    match_case: bool,
    ids: Vec<String>,
) -> Result<usize> {
    state.with(|b| b.replace_all(&find, &with, match_case, &ids))
}

/// Resolves to `None` if the writer cancels.
#[tauri::command]
pub async fn export_epub(app: AppHandle, state: State<'_, OpenBook>) -> Result<Option<Exported>> {
    let title = state.with(Book::info)?.title;
    let chosen = app
        .dialog()
        .file()
        .set_title("Export the book as an EPUB")
        .set_file_name(format!("{}.epub", title.replace(['/', '\\', ':'], "-")))
        .add_filter("EPUB", &["epub"])
        .blocking_save_file();
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|e| Error::Invalid(e.to_string()))?;
    let missing = state.with(|b| b.export_epub(&path))?;
    Ok(Some(Exported { path: path.display().to_string(), missing }))
}

/// Resolves to `None` if the writer cancels.
#[tauri::command]
pub async fn export_docx(app: AppHandle, state: State<'_, OpenBook>) -> Result<Option<Exported>> {
    let title = state.with(Book::info)?.title;
    let chosen = app
        .dialog()
        .file()
        .set_title("Export the book as a Word document")
        .set_file_name(format!("{}.docx", title.replace(['/', '\\', ':'], "-")))
        .add_filter("Word document", &["docx"])
        .blocking_save_file();
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|e| Error::Invalid(e.to_string()))?;
    let missing = state.with(|b| b.export_docx(&path))?;
    Ok(Some(Exported { path: path.display().to_string(), missing }))
}

/// The destination comes from a native dialog, never from the page.
/// Resolves to `None` if the writer cancels.
#[tauri::command]
pub async fn export_markdown(
    app: AppHandle,
    state: State<'_, OpenBook>,
) -> Result<Option<Exported>> {
    let title = state.with(Book::info)?.title;
    let chosen = app
        .dialog()
        .file()
        .set_title("Export the book as Markdown")
        .set_file_name(format!("{}.md", title.replace(['/', '\\', ':'], "-")))
        .add_filter("Markdown", &["md"])
        .blocking_save_file();
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let path = chosen
        .into_path()
        .map_err(|e| Error::Invalid(e.to_string()))?;
    let missing = state.with(|b| b.export_markdown(&path))?;
    Ok(Some(Exported {
        path: path.display().to_string(),
        missing,
    }))
}

/// Asks for Markdown or text files and adds each as a chapter. Resolves to the
/// new chapters' ids, none if cancelled.
#[tauri::command]
pub async fn import_chapters(app: AppHandle, state: State<'_, OpenBook>) -> Result<Vec<String>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Import chapters from Markdown files")
        .add_filter("Markdown or text", &["md", "markdown", "txt"])
        .blocking_pick_files();
    let Some(picked) = picked else {
        return Ok(Vec::new());
    };
    let files = picked
        .into_iter()
        .map(|f| f.into_path().map_err(|e| Error::Invalid(e.to_string())))
        .collect::<Result<Vec<_>>>()?;
    state.with(|b| b.import_chapters(&files))
}

/// Asks for an image file. Resolves to its file name, or `None` if cancelled.
#[tauri::command]
pub async fn choose_image(
    app: AppHandle,
    chosen: State<'_, ChosenImage>,
) -> Result<Option<String>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Insert an image")
        .add_filter("Images", &["png", "jpg", "jpeg", "webp", "gif"])
        .blocking_pick_file();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = picked
        .into_path()
        .map_err(|e| Error::Invalid(e.to_string()))?;
    // Say now if it cannot be used, before the writer describes it.
    images::check(&path)?;
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    *chosen.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(path);
    Ok(Some(name))
}

/// Copies the chosen image into the book and resolves to its name there.
#[tauri::command]
pub fn add_image(state: State<OpenBook>, chosen: State<ChosenImage>) -> Result<String> {
    let path = chosen
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .ok_or_else(|| Error::Invalid("choose an image first".into()))?;
    state.with(|b| b.add_image(&path))
}

/// Answers `bookimg:` requests from the preview with images of the open book.
pub fn serve_image(app: &AppHandle, url_path: &str) -> Response<Vec<u8>> {
    let image = percent_encoding::percent_decode_str(url_path.trim_start_matches('/'))
        .decode_utf8()
        .map_err(|e| Error::Invalid(e.to_string()))
        .and_then(|name| app.state::<OpenBook>().with(|b| b.image(&name)));
    match image {
        Ok((bytes, mime)) => Response::builder()
            .header("Content-Type", mime)
            .header("X-Content-Type-Options", "nosniff")
            .header("Cache-Control", "max-age=60")
            .body(bytes),
        Err(_) => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Vec::new()),
    }
    .unwrap_or_default()
}

/// Opens the system print dialog, which can also save a PDF.
#[tauri::command]
pub fn print_page(window: WebviewWindow) -> Result<()> {
    window.print().map_err(|e| Error::Io(e.to_string()))
}

/// Resolves to the path of the backup holding the current book.
#[tauri::command]
pub fn back_up(state: State<OpenBook>) -> Result<String> {
    state.with(|b| Ok(b.back_up()?.display().to_string()))
}
