mod backup;
mod book;
mod commands;
mod docx;
mod epub;
mod error;
mod files;
mod guide;
mod history;
mod images;
mod import;
mod links;
mod mcp;
mod pdf;
mod progress;
mod replace;
mod search;
mod speech;
mod wav;

/// `lekhani --mcp <book folder>`: serves the book to an AI agent over standard input and output.
pub fn run_mcp(folder: &std::path::Path) -> i32 {
    mcp::main(folder)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(commands::OpenBook::default())
        .manage(commands::ChosenImage::default())
        .manage(commands::SpeechJob::default())
        .manage(commands::DroppedImages::default())
        .on_window_event(|window, event| {
            use tauri::{DragDropEvent, Emitter, Manager, WindowEvent};
            // Pictures dragged in from the file manager. The page is told, and then adds them.
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                let pictures: Vec<_> = paths
                    .iter()
                    .filter(|p| p.extension().and_then(|e| e.to_str()).is_some_and(|e| matches!(e.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp")))
                    .cloned()
                    .collect();
                if !pictures.is_empty() {
                    let names: Vec<String> = pictures.iter().map(|p| p.file_name().unwrap_or_default().to_string_lossy().into_owned()).collect();
                    window.state::<commands::DroppedImages>().set(pictures);
                    let _ = window.emit("images-dropped", names);
                }
            }
        })
        .register_asynchronous_uri_scheme_protocol("bookimg", |context, request, responder| {
            let app = context.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(commands::serve_image(&app, request.uri().path()));
            });
        })
        .setup(|app| {
            use tauri::Manager;
            // The Linux web view does not check spelling unless asked.
            #[cfg(target_os = "linux")]
            if let Some(window) = app.get_webview_window("main") {
                window.with_webview(|webview| {
                    use webkit2gtk::{WebContextExt, WebViewExt};
                    if let Some(context) = webview.inner().context() {
                        context.set_spell_checking_enabled(true);
                    }
                })?;
            }
            #[cfg(not(target_os = "linux"))]
            let _ = app;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::create_book,
            commands::open_book,
            commands::book_info,
            commands::rename_book,
            commands::set_front,
            commands::set_matter,
            commands::open_guide,
            commands::add_dropped_image,
            commands::stage_pasted_files,
            commands::add_image_data,
            commands::unused_images,
            commands::remove_unused_images,
            commands::set_number_figures,
            commands::set_smart_punctuation,
            commands::speech_can_play,
            commands::speech_save,
            commands::speech_cancel,
            commands::speech_voices,
            commands::speech_speak,
            commands::agent_access,
            commands::set_agent_access,
            commands::list_comments,
            commands::add_comment,
            commands::edit_comment,
            commands::resolve_comment,
            commands::delete_comment,
            commands::book_fingerprint,
            commands::keep_before_external,
            commands::write_agent_instructions,
            commands::list_notes,
            commands::create_note,
            commands::rename_note,
            commands::delete_note,
            commands::mentions,
            commands::list_parts,
            commands::create_part,
            commands::rename_part,
            commands::delete_part,
            commands::move_part,
            commands::split_chapter,
            commands::set_goals,
            commands::record_progress,
            commands::set_chapter_start,
            commands::list_chapters,
            commands::create_chapter,
            commands::read_chapter,
            commands::save_chapter,
            commands::rename_chapter,
            commands::move_chapter,
            commands::trash_chapter,
            commands::list_trash,
            commands::restore_chapter,
            commands::delete_chapter,
            commands::list_versions,
            commands::read_version,
            commands::save_version,
            commands::restore_version,
            commands::search,
            commands::set_chapter_details,
            commands::find_all,
            commands::replace_all,
            commands::export_markdown,
            commands::export_epub,
            commands::export_docx,
            commands::print_page,
            commands::back_up,
            commands::import_chapters,
            commands::choose_image,
            commands::add_image,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Lekhani");
}
