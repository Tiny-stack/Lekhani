mod backup;
mod book;
mod commands;
mod error;
mod files;
mod history;
mod search;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(commands::OpenBook::default())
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
            commands::export_markdown,
            commands::print_page,
            commands::back_up,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Lekhani");
}
