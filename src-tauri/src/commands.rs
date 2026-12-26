//! Thin layer between the UI and the core. The UI passes a folder only when
//! creating or opening a book; everything else is addressed by chapter id.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::http::{Response, StatusCode};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::book::{Book, Comment, BookInfo, ChapterMeta, ChapterText, Saved, TrashedMeta};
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
        // Also keeps an agent's server, which is another program, from working at the same time.
        let _lock = book.lock()?;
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

/// Opens the user guide, a book kept in the program's own data folder and made on first use.
#[tauri::command]
pub fn open_guide(app: AppHandle, state: State<OpenBook>) -> Result<BookInfo> {
    let folder = app
        .path()
        .app_data_dir()
        .map_err(|e| Error::Invalid(format!("no place for the guide: {e}")))?
        .join("User Guide");
    state.replace(crate::guide::open(&folder, env!("CARGO_PKG_VERSION"))?)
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

#[tauri::command]
pub fn set_matter(state: State<OpenBook>, matter: crate::book::Matter) -> Result<()> {
    state.with(|b| b.set_matter(matter))
}

/// Set to stop the audio being saved.
#[derive(Default)]
pub struct SpeechJob(std::sync::Arc<std::sync::atomic::AtomicBool>);

#[derive(Serialize, Clone)]
struct SpeechProgress {
    done: usize,
    total: usize,
}

/// Speaks `sentences` (each a list of pieces) and saves them as one WAV file the writer chooses.
/// Tells the page how far it has got with the `speech-progress` event. Resolves to the file's path,
/// or `None` if the writer cancelled the dialog or stopped the job; nothing is left behind then.
#[tauri::command]
pub async fn speech_save(
    app: AppHandle,
    job: State<'_, SpeechJob>,
    address: String,
    voice: String,
    name: String,
    sentences: Vec<Vec<String>>,
) -> Result<Option<String>> {
    use std::io::BufWriter;
    use std::sync::atomic::Ordering;
    use tauri::Emitter;
    speech::server(&address)?; // refuse a bad address before asking where to save
    let chosen = app
        .dialog()
        .file()
        .set_title("Save the audio")
        .set_file_name(format!("{}.wav", name.replace(['/', '\\', ':'], "-")))
        .add_filter("WAV audio", &["wav"])
        .blocking_save_file();
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|e| Error::Invalid(e.to_string()))?;
    let stop = job.0.clone();
    stop.store(false, Ordering::Relaxed);
    let total: usize = sentences.iter().map(Vec::len).sum();
    let target = path.clone();
    let saved = tauri::async_runtime::spawn_blocking(move || {
        let file = BufWriter::new(std::fs::File::create(&target)?);
        let done = speech::save(&address, &voice, &sentences, file, &stop, |done| {
            let _ = app.emit("speech-progress", SpeechProgress { done, total });
        });
        if !matches!(done, Ok(true)) {
            let _ = std::fs::remove_file(&target); // never leave half a file
        }
        done
    })
    .await
    .map_err(|e| Error::Io(e.to_string()))??;
    Ok(saved.then(|| path.display().to_string()))
}

#[tauri::command]
pub fn speech_cancel(job: State<SpeechJob>) {
    job.0.store(true, std::sync::atomic::Ordering::Relaxed);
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

#[derive(Serialize)]
pub struct AgentAccess {
    enabled: bool,
    /// The program an agent must start, and the book it is limited to.
    exe: String,
    book: String,
}

fn agent_access_of(book: &Book) -> Result<AgentAccess> {
    // An AppImage's own path stays the same; the program inside it is a new place each time.
    let exe = std::env::var_os("APPIMAGE").map(PathBuf::from).map_or_else(std::env::current_exe, Ok)?;
    Ok(AgentAccess { enabled: book.agent_access(), exe: exe.display().to_string(), book: book.info()?.path })
}

#[tauri::command]
pub fn agent_access(state: State<OpenBook>) -> Result<AgentAccess> {
    state.with(agent_access_of)
}

#[tauri::command]
pub fn set_agent_access(state: State<OpenBook>, enabled: bool) -> Result<AgentAccess> {
    state.with(|b| {
        b.set_agent_access(enabled)?;
        agent_access_of(b)
    })
}

#[tauri::command]
pub fn list_comments(state: State<OpenBook>, chapter: Option<String>) -> Result<Vec<Comment>> {
    state.with(|b| b.list_comments(chapter.as_deref()))
}

#[tauri::command]
pub fn add_comment(state: State<OpenBook>, chapter: String, quote: String, before: String, after: String, body: String) -> Result<Comment> {
    state.with(|b| b.add_comment(&chapter, &quote, &before, &after, &body))
}

#[tauri::command]
pub fn edit_comment(state: State<OpenBook>, id: String, body: String) -> Result<()> {
    state.with(|b| b.edit_comment(&id, &body))
}

#[tauri::command]
pub fn resolve_comment(state: State<OpenBook>, id: String, resolved: bool) -> Result<()> {
    state.with(|b| b.resolve_comment(&id, resolved))
}

#[tauri::command]
pub fn delete_comment(state: State<OpenBook>, id: String) -> Result<()> {
    state.with(|b| b.delete_comment(&id))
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

/// Pictures dropped on the window from the file manager, waiting to be added to the book.
#[derive(Default)]
pub struct DroppedImages(Mutex<Vec<PathBuf>>);

impl DroppedImages {
    pub fn set(&self, paths: Vec<PathBuf>) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = paths;
    }
}

/// Copies the `index`th dropped picture into the book and resolves to its name there.
#[tauri::command]
pub fn add_dropped_image(state: State<OpenBook>, dropped: State<DroppedImages>, index: usize) -> Result<String> {
    let path = dropped
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(index)
        .cloned()
        .ok_or_else(|| Error::Invalid("that picture is no longer waiting".into()))?;
    state.with(|b| b.add_image(&path))
}

/// For pasted text that names picture files (as a file manager's Copy does): keeps those that are
/// usable pictures, waiting to be added, and resolves to their file names. Empty if there are none.
#[tauri::command]
pub fn stage_pasted_files(dropped: State<DroppedImages>, entries: Vec<String>) -> Vec<String> {
    let paths = images::pasted_paths(&entries);
    let names = paths.iter().map(|p| p.file_name().unwrap_or_default().to_string_lossy().into_owned()).collect();
    dropped.set(paths);
    names
}

/// Adds a pasted picture, sent as the bytes of the request itself, and resolves to its name in the book.
#[tauri::command]
pub fn add_image_data(state: State<OpenBook>, request: tauri::ipc::Request<'_>) -> Result<String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(Error::Invalid("no picture was sent".into()));
    };
    state.with(|b| b.add_image_bytes(bytes))
}

#[derive(Serialize)]
pub struct UnusedImage {
    name: String,
    size: u64,
}

#[tauri::command]
pub fn unused_images(state: State<OpenBook>) -> Result<Vec<UnusedImage>> {
    state.with(|b| Ok(b.unused_images()?.into_iter().map(|(name, size)| UnusedImage { name, size }).collect()))
}

/// Deletes the pictures nothing uses, after a backup. Resolves to how many.
#[tauri::command]
pub fn remove_unused_images(state: State<OpenBook>) -> Result<usize> {
    state.with(Book::remove_unused_images)
}

#[tauri::command]
pub fn set_smart_punctuation(state: State<OpenBook>, on: bool) -> Result<()> {
    state.with(|b| b.set_smart_punctuation(on))
}

#[tauri::command]
pub fn set_number_figures(state: State<OpenBook>, on: bool) -> Result<()> {
    state.with(|b| b.set_number_figures(on))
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

/// The paper and margins a book is printed on, chosen in the app, in millimetres.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintSetup {
    width: f64,
    height: f64,
    top: f64,
    bottom: f64,
    /// The margin by the binding, and the one by the outer edge. Page 1 is a right-hand page.
    inner: f64,
    outer: f64,
    /// Save a PDF without the system dialog, instead of opening it.
    to_file: bool,
}

/// Prints on the paper chosen in the app: through the system dialog, which can also save a PDF,
/// or straight to a PDF file the writer names. Resolves to that file's path, or `None` if the writer cancels.
#[tauri::command]
pub async fn print_page(app: AppHandle, window: WebviewWindow, setup: PrintSetup) -> Result<Option<String>> {
    let file = if setup.to_file {
        let chosen = app.dialog().file().set_title("Save as PDF").add_filter("PDF", &["pdf"]).blocking_save_file();
        match chosen {
            Some(chosen) => Some(chosen.into_path().map_err(|e| Error::Invalid(e.to_string()))?),
            None => return Ok(None),
        }
    } else {
        None
    };
    print(&window, &setup, file.clone()).await.map_err(Error::Io)?;
    if let Some(file) = &file {
        // Left-hand pages have the wide margin on the right: they are moved over in the finished file.
        crate::pdf::shift_even_pages(file, setup.outer - setup.inner)?;
    }
    Ok(file.map(|f| f.display().to_string()))
}

/// WebKitGTK ignores the page size and margins written in the style sheet, so they are given to the print itself.
#[cfg(target_os = "linux")]
async fn print(window: &WebviewWindow, setup: &PrintSetup, file: Option<PathBuf>) -> std::result::Result<(), String> {
    use gtk::Unit::Mm;
    use webkit2gtk::PrintOperationExt;
    let (done, finished) = std::sync::mpsc::channel::<std::result::Result<(), String>>();
    let (width, height, top, bottom) = (setup.width, setup.height, setup.top, setup.bottom);
    // In a file the margins are as chosen on a right-hand page; to a printer every page is alike.
    let (left, right) = if file.is_some() { (setup.inner, setup.outer) } else { ((setup.inner + setup.outer) / 2.0, (setup.inner + setup.outer) / 2.0) };
    window
        .with_webview(move |webview| {
            let paper = gtk::PaperSize::new_custom("lekhani", "Book", width, height, Mm);
            let page = gtk::PageSetup::new();
            page.set_paper_size(&paper);
            page.set_top_margin(top, Mm);
            page.set_bottom_margin(bottom, Mm);
            page.set_left_margin(left, Mm);
            page.set_right_margin(right, Mm);
            let operation = webkit2gtk::PrintOperation::new(&webview.inner());
            operation.set_page_setup(&page);
            match file {
                Some(file) => {
                    let settings = gtk::PrintSettings::new();
                    settings.set_printer("Print to File");
                    settings.set("output-file-format", Some("pdf"));
                    // A file address, with spaces and the like written as such addresses write them.
                    let Ok(address) = url::Url::from_file_path(&file) else {
                        let _ = done.send(Err("the file name is not usable".into()));
                        return;
                    };
                    settings.set("output-uri", Some(address.as_str()));
                    operation.set_print_settings(&settings);
                    let failed = done.clone();
                    operation.connect_failed(move |_, e| {
                        let _ = failed.send(Err(e.to_string()));
                    });
                    operation.connect_finished(move |_| {
                        let _ = done.send(Ok(()));
                    });
                    operation.print();
                }
                None => {
                    operation.run_dialog(None::<&gtk::Window>);
                    let _ = done.send(Ok(()));
                }
            }
        })
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || finished.recv().unwrap_or(Err("the print did not start".into())))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(not(target_os = "linux"))]
async fn print(window: &WebviewWindow, _setup: &PrintSetup, _file: Option<PathBuf>) -> std::result::Result<(), String> {
    // The system dialog chooses the paper; the page's own style sheet sets its size and margins.
    window.print().map_err(|e| e.to_string())
}

/// Resolves to the path of the backup holding the current book.
#[tauri::command]
pub fn back_up(state: State<OpenBook>) -> Result<String> {
    state.with(|b| Ok(b.back_up()?.display().to_string()))
}
