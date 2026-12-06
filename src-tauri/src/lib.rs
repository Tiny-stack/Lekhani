mod backup;
mod book;
mod commands;
mod docx;
mod epub;
mod error;
mod files;
mod history;
mod images;
mod import;
mod links;
mod progress;
mod replace;
mod search;
mod speech;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(commands::OpenBook::default())
        .manage(commands::ChosenImage::default())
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
            commands::speech_can_play,
            commands::speech_voices,
            commands::speech_speak,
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
