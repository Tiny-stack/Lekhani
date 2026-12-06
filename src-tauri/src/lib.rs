mod backup;
mod book;
mod commands;
mod error;
mod files;
mod history;
mod images;
mod import;
mod replace;
mod search;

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
        .invoke_handler(tauri::generate_handler![
            commands::create_book,
            commands::open_book,
            commands::book_info,
            commands::rename_book,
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
            commands::find_all,
            commands::replace_all,
            commands::export_markdown,
            commands::print_page,
            commands::back_up,
            commands::import_chapters,
            commands::choose_image,
            commands::add_image,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Lekhani");
}
