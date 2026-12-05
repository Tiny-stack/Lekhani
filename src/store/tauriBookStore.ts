import { invoke } from "@tauri-apps/api/core";
import type { BookStore } from "./BookStore";

export const tauriBookStore: BookStore = {
  createBook: (path, title) => invoke("create_book", { path, title }),
  openBook: (path) => invoke("open_book", { path }),
  bookInfo: () => invoke("book_info"),
  renameBook: (title) => invoke("rename_book", { title }),
  setChapterStart: (start) => invoke("set_chapter_start", { start }),
  listChapters: () => invoke("list_chapters"),
  createChapter: (title, afterId) => invoke("create_chapter", { title, afterId }),
  readChapter: (id) => invoke("read_chapter", { id }),
  saveChapter: (id, text, revision) => invoke("save_chapter", { id, text, revision }),
  renameChapter: (id, title) => invoke("rename_chapter", { id, title }),
  moveChapter: (id, afterId) => invoke("move_chapter", { id, afterId }),
  trashChapter: (id) => invoke("trash_chapter", { id }),
  listTrash: () => invoke("list_trash"),
  restoreChapter: (id) => invoke("restore_chapter", { id }),
  deleteChapter: (id) => invoke("delete_chapter", { id }),
  listVersions: (id) => invoke("list_versions", { id }),
  readVersion: (id, version) => invoke("read_version", { id, version }),
  saveVersion: (id, outside) => invoke("save_version", { id, outside }),
  restoreVersion: (id, version) => invoke("restore_version", { id, version }),
  search: (query) => invoke("search", { query }),
  exportMarkdown: () => invoke("export_markdown"),
  print: () => invoke("print_page"),
  backUp: () => invoke("back_up"),
};
