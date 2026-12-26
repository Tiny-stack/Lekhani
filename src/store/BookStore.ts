import type { PrintSetup } from "../paper";

export interface AgentAccess {
  enabled: boolean;
  /** The program an agent starts (with `--mcp` and the book's folder). */
  exe: string;
  book: string;
}

/** Optional pages around the story, each in Markdown; empty for none. */
export interface Matter {
  copyright: string;
  dedication: string;
  epigraph: string;
  /** The author's note, before the first chapter. */
  note: string;
  /** Acknowledgments, after the last chapter. */
  thanks: string;
  /** About the author, after the last chapter. */
  about: string;
}

export interface BookInfo {
  path: string;
  title: string;
  chapterStart: 0 | 1;
  subtitle: string;
  author: string;
  /** Markdown for the page after the title page. */
  front: string;
  matter: Matter;
  /** A file in the book's images, printed as the first page. Empty for none. */
  cover: string;
  /** Captions of images begin "Figure 2.1:", numbered within each chapter. */
  numberFigures: boolean;
  /** Curly quotes, dashes and ellipses in the preview, print and exports. The Markdown is kept as typed. */
  smartPunctuation: boolean;
  /** Words to write a day; 0 for no goal. */
  dailyGoal: number;
  /** Words in the finished book; 0 for none. */
  target: number;
  /** The day to finish by, as 2026-12-31; empty for none. */
  deadline: string;
}

export interface Progress {
  /** Words added today. */
  today: number;
  streak: number;
  remaining: number;
  daysLeft: number | null;
  perDay: number | null;
}

export const STATUSES = [
  { value: "", label: "No status" },
  { value: "idea", label: "Idea" },
  { value: "draft", label: "Draft" },
  { value: "revising", label: "Revising" },
  { value: "final", label: "Final" },
] as const;
export type Status = (typeof STATUSES)[number]["value"];

export interface ChapterMeta {
  id: string;
  title: string;
  number: number;
  words: number;
  missing: boolean;
  /** The id of the part the chapter is in; empty before the first part. */
  part: string;
  status: Status;
  synopsis: string;
  /** Comments not yet resolved. */
  comments: number;
}

export interface Comment {
  id: string;
  /** The chapter or note it is on. */
  chapter: string;
  /** The words it was made on, and the text just before and after them. */
  quote: string;
  before: string;
  after: string;
  body: string;
  /** Seconds since 1970. */
  created: number;
  resolved: boolean;
}

export interface PartMeta {
  id: string;
  title: string;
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
  source: "auto" | "manual" | "beforeRestore" | "beforeOverwrite" | "beforeReplace" | "beforeSplit" | "beforeExternal" | "beforeAgent";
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
  { id: "timeline", title: "Timeline" },
  { id: "todo", title: "To do" },
] as const;

/** Notes the writer adds to the story bible. */
export type NoteKind = "character" | "place" | "note";

export interface NoteMeta {
  id: string;
  title: string;
  kind: NoteKind;
}

/** A chapter that links to a note. */
export interface Mention {
  id: string;
  title: string;
  number: number;
}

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
  /** Opens the user guide, a book carried inside the program. */
  openGuide(): Promise<BookInfo>;
  bookInfo(): Promise<BookInfo>;
  renameBook(title: string): Promise<void>;
  setGoals(daily: number, target: number, deadline: string): Promise<void>;
  /** Notes today's word count; `today` is the local date as 2026-12-31. */
  recordProgress(today: string, total: number): Promise<Progress>;
  setFront(subtitle: string, author: string, front: string, cover: string): Promise<void>;
  setMatter(matter: Matter): Promise<void>;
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
  setChapterDetails(id: string, status: Status, synopsis: string): Promise<void>;
  /** `afterId` is a chapter, a part (to become its first chapter), or null for the very start. */
  moveChapter(id: string, afterId: string | null): Promise<void>;

  /** A code that changes when any chapter, note or the book's list changes on disk. */
  fingerprint(): Promise<string>;
  /** Keeps `text` in a chapter's history, as it was before another program changed the file. */
  keepBeforeExternal(id: string, text: string): Promise<void>;
  /** Whether agents may work on this book, and what to give an agent to connect it. */
  agentAccess(): Promise<AgentAccess>;
  setAgentAccess(enabled: boolean): Promise<AgentAccess>;
  /** Writes AGENTS.md and CLAUDE.md in the book's folder, leaving existing ones alone. Resolves to the names written. */
  writeAgentInstructions(): Promise<string[]>;

  listComments(chapter: string): Promise<Comment[]>;
  addComment(chapter: string, quote: string, before: string, after: string, body: string): Promise<Comment>;
  editComment(id: string, body: string): Promise<void>;
  resolveComment(id: string, resolved: boolean): Promise<void>;
  deleteComment(id: string): Promise<void>;
  listNotes(): Promise<NoteMeta[]>;
  createNote(kind: NoteKind, title: string): Promise<string>;
  /** Resolves to how many links elsewhere were changed (0 unless `updateLinks`). */
  renameNote(id: string, title: string, updateLinks: boolean): Promise<number>;
  /** Takes the note out of the book; its file is kept in the book's trash folder. */
  deleteNote(id: string): Promise<void>;
  /** The chapters that link to a note. */
  mentions(id: string): Promise<Mention[]>;

  listParts(): Promise<PartMeta[]>;
  /** With a chapter in `before`, it and the chapters after it in its part move into the new part. */
  createPart(title: string, before: string | null): Promise<string>;
  renamePart(id: string, title: string): Promise<void>;
  /** The heading goes; its chapters join the part before it. */
  deletePart(id: string): Promise<void>;
  movePart(id: string, delta: -1 | 1): Promise<void>;
  /** Moves the lines from `atLine` (from 0) on into a new chapter after this one. */
  splitChapter(id: string, atLine: number, title: string): Promise<string>;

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
  /** Adds a pasted picture (its bytes) and resolves to its name in the book. */
  addImageData(bytes: ArrayBuffer): Promise<string>;
  /** Adds the `index`th picture dropped on the window and resolves to its name in the book. */
  addDroppedImage(index: number): Promise<string>;
  /** For pasted text that names picture files: keeps the usable ones, to add with `addDroppedImage`, and resolves to their names. */
  stagePastedFiles(entries: string[]): Promise<string[]>;
  /** Pictures in the book's images folder that nothing uses. */
  unusedImages(): Promise<{ name: string; size: number }[]>;
  /** Deletes them (after a backup) and resolves to how many. */
  removeUnusedImages(): Promise<number>;
  setNumberFigures(on: boolean): Promise<void>;
  setSmartPunctuation(on: boolean): Promise<void>;
  chooseImage(): Promise<string | null>;
  /** Copies the chosen file into the book. Resolves to its name in `images`. */
  addImage(): Promise<string>;
  /** The address from which the page can load an image in the open book. */
  imageUrl(bookPath: string, name: string): string;

  /** Asks where to save. Resolves to null if cancelled. */
  exportMarkdown(): Promise<Exported | null>;
  /** Asks where to save. Resolves to null if cancelled. */
  exportEpub(): Promise<Exported | null>;
  /** Asks where to save. Resolves to null if cancelled. */
  exportDocx(): Promise<Exported | null>;
  /** Opens the system print dialog for the page. */
  /** Prints on the given paper. Resolves to the PDF's path when it was saved without the system dialog. */
  print(setup: PrintSetup): Promise<string | null>;
  /** Resolves to the path of the backup holding the current book. */
  backUp(): Promise<string>;
}
