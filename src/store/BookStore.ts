export interface BookInfo {
  path: string;
  title: string;
  chapterStart: 0 | 1;
}

export interface ChapterMeta {
  id: string;
  title: string;
  number: number;
  words: number;
  missing: boolean;
}

export interface TrashedMeta {
  id: string;
  title: string;
  /** Seconds since 1970. */
  trashedAt: number;
}

export interface ChapterText {
  text: string;
  /** Pass back to saveChapter to detect edits made by other programs. */
  revision: string;
}

export interface Saved {
  revision: string;
  /** Set when the text was saved but no history could be kept. */
  warning: string | null;
}

export interface Version {
  id: number;
  /** Seconds since 1970. */
  createdAt: number;
  source: "auto" | "manual" | "beforeRestore" | "beforeOverwrite";
  words: number;
}

export interface Found {
  id: string;
  title: string;
  count: number;
  /** The first match lies between \u0001 and \u0002. */
  sample: string;
}

export interface SearchHit {
  id: string;
  title: string;
  /** Matches lie between \u0001 and \u0002. */
  snippet: string;
}

/** The book's notes are read and saved like chapters, under these ids. */
export const NOTES = [
  { id: "world", title: "World notes" },
  { id: "todo", title: "To do" },
] as const;

export interface Exported {
  path: string;
  /** Images the book shows that could not be copied. */
  missing: string[];
}

export interface StoreError {
  kind: "io" | "invalidBook" | "notFound" | "unsafePath" | "conflict" | "invalid";
  message: string;
}

export interface BookStore {
  createBook(path: string, title: string): Promise<BookInfo>;
  openBook(path: string): Promise<BookInfo>;
  bookInfo(): Promise<BookInfo>;
  renameBook(title: string): Promise<void>;
  setChapterStart(start: 0 | 1): Promise<void>;

  /** Asks for files and adds each as a chapter at the end. Resolves to the new ids; none if cancelled. */
  importChapters(): Promise<string[]>;
  listChapters(): Promise<ChapterMeta[]>;
  /** afterId null = first. Resolves to the new chapter's id. */
  createChapter(title: string, afterId: string | null): Promise<string>;
  readChapter(id: string): Promise<ChapterText>;
  /** Rejects with kind "conflict". */
  saveChapter(id: string, text: string, revision: string): Promise<Saved>;
  renameChapter(id: string, title: string): Promise<void>;
  moveChapter(id: string, afterId: string | null): Promise<void>; // null = first

  trashChapter(id: string): Promise<void>;
  listTrash(): Promise<TrashedMeta[]>;
  restoreChapter(id: string): Promise<void>;
  deleteChapter(id: string): Promise<void>;

  listVersions(id: string): Promise<Version[]>; // newest first
  readVersion(id: string, version: number): Promise<string>;
  /** Keeps the file as it is now. outside: it is about to be overwritten. */
  saveVersion(id: string, outside: boolean): Promise<void>;
  restoreVersion(id: string, version: number): Promise<void>;

  search(query: string): Promise<SearchHit[]>;
  /** Plain text, not a pattern. */
  findAll(find: string, matchCase: boolean): Promise<Found[]>;
  /** Only in the listed chapters and notes, whose old text goes to their history. Resolves to the number of replacements. */
  replaceAll(find: string, replacement: string, matchCase: boolean, ids: string[]): Promise<number>;

  /** Asks for an image file. Resolves to its file name, or null if cancelled. */
  chooseImage(): Promise<string | null>;
  /** Copies the chosen file into the book. Resolves to its name in `images`. */
  addImage(): Promise<string>;
  /** The address from which the page can load an image in the open book. */
  imageUrl(bookPath: string, name: string): string;

  /** Asks where to save. Resolves to null if cancelled. */
  exportMarkdown(): Promise<Exported | null>;
  /** Opens the system print dialog for the page. */
  print(): Promise<void>;
  /** Resolves to the path of the backup holding the current book. */
  backUp(): Promise<string>;
}
