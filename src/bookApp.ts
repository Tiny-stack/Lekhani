//! Application state and the actions behind the buttons.

import { join } from "@tauri-apps/api/path";
import { open } from "@tauri-apps/plugin-dialog";
import { create } from "zustand";
import { anchorOf } from "./comments";
import { copyrightText, pages, type Page } from "./matter";
import { flatten, moved, partLabel, step } from "./parts";
import { choice, DEFAULT_MARGINS, DEFAULT_TEXT, PAPERS, setupFor, TEXT_FONTS, TEXT_SIZES, TEXT_SPACINGS, type PrintSetup } from "./paper";
import { parseRange } from "./printRange";
import { describe, imageMarkdown, placementOf, withPlacement, type Align, type Placement } from "./preview/images";
import { ChapterSession, errorMessage } from "./session/ChapterSession";
import { NOTES, STATUSES, type BookInfo, type Comment, type Mention, type NoteKind, type NoteMeta, type PartMeta, type Progress, type ChapterMeta, type Found, type SearchHit, type Status, type TrashedMeta, type Version } from "./store/BookStore";
import { tauriBookStore as store } from "./store/tauriBookStore";
import { FONTS } from "./view";

export const session = new ChapterSession(store);

export interface Prompt {
  title: string;
  message?: string;
  /** A picture shown above the fields. */
  image?: { src: string; alt: string };
  /** Present when the dialog asks for text. */
  fields?: { label: string; initial?: string; optional?: boolean; options?: { value: string; label: string }[]; long?: boolean; rows?: number; maxLength?: number }[];
  choices: { label: string; value: string; danger?: boolean }[];
  resolve: (answer: Answer | null) => void;
}

export interface Answer {
  choice: string;
  /** One for each field. */
  inputs: string[];
}

interface AppState {
  book: BookInfo | null;
  chapters: ChapterMeta[];
  parts: PartMeta[];
  /** The characters, places and other notes of the story bible. */
  notes: NoteMeta[];
  /** The chapters that link to the note on screen. */
  mentions: Mention[];
  /** The comments on the chapter or note on screen. */
  comments: Comment[];
  trash: TrashedMeta[];
  autosave: boolean;
  notice: string | null;
  prompt: Prompt | null;
  /** null while the search panel is closed. */
  search: { query: string; hits: SearchHit[] | null } | null;
  /** How today's writing stands against the goals. */
  progress: Progress | null;
  /** Whether the find and replace panel is open. */
  replacing: boolean;
  /** Text to select once its chapter is on screen. */
  find: { text: string } | null;
  history: {
    id: string;
    versions: Version[];
    chosen: { version: Version; text: string } | null;
    /** The text the chosen version is compared with, side by side. */
    compare: { against: "current" | number; text: string } | null;
  } | null;
  /** A success message, as opposed to `notice`. */
  info: string | null;
  /** The whole book, rendered for printing. */
  printing: {
    path: string;
    title: string;
    subtitle: string;
    author: string;
    front: string;
    cover: string;
    /** Pages after the title page, after the contents, and at the end. */
    opening: Page[];
    intro: Page[];
    closing: Page[];
    titlePage: boolean;
    contents: boolean;
    /** Curly quotes and real dashes. */
    smart: boolean;
    /** The paper, which the text is sized to. */
    setup: PrintSetup;
    /** How the text is set: a font family (empty for the one used for writing), a size in points, and the line height. */
    text: { font: string; size: number; spacing: number };
    /** `part` is the part's heading, on the first printed chapter of each part. */
    chapters: { id: string; heading: string; text: string; part: string | null; figures: number | null }[];
  } | null;
  backupError: string | null;
  lastBackup: Date | null;
}

const LAST_BOOK = "lekhani.lastBook";
const AUTOSAVE = "lekhani.autosave";

export const useApp = create<AppState>(() => ({
  book: null,
  chapters: [],
  parts: [],
  notes: [],
  mentions: [],
  comments: [],
  trash: [],
  autosave: localStorage.getItem(AUTOSAVE) !== "off",
  notice: null,
  prompt: null,
  search: null,
  replacing: false,
  progress: null,
  find: null,
  history: null,
  info: null,
  printing: null,
  backupError: null,
  lastBackup: null,
}));
const get = useApp.getState;
const set = useApp.setState;
session.setAutosave(get().autosave);

export function ask(prompt: Omit<Prompt, "resolve">) {
  get().prompt?.resolve(null);
  return new Promise<Answer | null>((resolve) => {
    set({
      prompt: {
        ...prompt,
        resolve: (answer) => {
          set({ prompt: null });
          resolve(answer);
        },
      },
    });
  });
}

async function askTitle(title: string, initial: string, action: string): Promise<string | null> {
  const answer = await ask({ title, fields: [{ label: "Title", initial }], choices: [{ label: action, value: "ok" }] });
  return answer?.inputs[0].trim() || null;
}

let running: Promise<unknown> = Promise.resolve();

/** Runs actions one at a time and reports failures. */
function action(work: () => Promise<void>) {
  const next = running.then(async () => {
    set({ notice: null, info: null });
    try {
      await work();
    } catch (e) {
      set({ notice: errorMessage(e) });
    }
  });
  running = next;
  return next;
}

/** Deals with unsaved text before moving away. Resolves false to stay put. */
export async function leave(): Promise<boolean> {
  if (!session.dirty) return true;
  if (get().autosave && (await session.save())) return true;
  const canSave = session.state.status !== "conflict";
  const answer = await ask({
    title: "Unsaved changes",
    message: session.state.error ?? "This chapter has changes that are not saved.",
    choices: [
      ...(canSave ? [{ label: "Save", value: "save" }] : []),
      { label: "Discard changes", value: "discard", danger: true },
    ],
  });
  if (answer?.choice === "save") return session.save();
  return answer?.choice === "discard";
}

async function refresh() {
  const [book, chapters, trash, parts, notes] = await Promise.all([
    store.bookInfo(),
    store.listChapters(),
    store.listTrash(),
    store.listParts(),
    store.listNotes(),
  ]);
  set({ book, chapters, trash, parts, notes });
  await loadComments();
  await noteProgress(chapters.reduce((sum, c) => sum + c.words, 0));
}

/** The comments on whatever is on screen. A problem here (a damaged file) must not stop anything else. */
async function loadComments() {
  const id = session.state.id;
  try {
    const comments = id ? await store.listComments(id) : [];
    if (session.state.id === id) set({ comments });
  } catch (e) {
    console.error("could not read comments", e);
    if (session.state.id === id) set({ comments: [] });
  }
}

const commentDialog = (title: string, quote: string, initial: string, action: string) =>
  ask({
    title,
    message: `On: “${quote.length > 200 ? `${quote.slice(0, 200)}…` : quote}”`,
    fields: [{ label: "Comment", initial, long: true, maxLength: 2000 }],
    choices: [{ label: action, value: "ok" }],
  });

/** Comments on the words from `from` to `to` of the text `doc` on screen. */
export const addComment = (doc: string, from: number, to: number) =>
  action(async () => {
    const id = session.state.id;
    const { quote, before, after } = anchorOf(doc, from, to);
    if (!id || !quote) {
      set({ notice: "Select the words to comment on first." });
      return;
    }
    const answer = await commentDialog("Add a comment", quote, "", "Add comment");
    if (!answer) return;
    await store.addComment(id, quote, before, after, answer.inputs[0]);
    await refresh();
  });

export const editComment = (c: Comment) =>
  action(async () => {
    const answer = await commentDialog("Edit the comment", c.quote, c.body, "Save");
    if (!answer) return;
    await store.editComment(c.id, answer.inputs[0]);
    await refresh();
  });

export const resolveComment = (c: Comment, resolved: boolean) =>
  action(async () => {
    await store.resolveComment(c.id, resolved);
    await refresh();
  });

export const deleteComment = (c: Comment) =>
  action(async () => {
    const answer = await ask({
      title: "Delete this comment?",
      message: `“${c.body.length > 200 ? `${c.body.slice(0, 200)}…` : c.body}” will be deleted. Resolving a comment keeps it instead.`,
      choices: [{ label: "Delete comment", value: "delete", danger: true }],
    });
    if (!answer) return;
    await store.deleteComment(c.id);
    await refresh();
  });

/** Goals are a convenience: a problem here must not stop the book opening or saving. */
async function noteProgress(total: number) {
  try {
    const today = new Date().toLocaleDateString("en-CA"); // 2026-12-31, on the writer's clock
    set({ progress: await store.recordProgress(today, total) });
  } catch (e) {
    console.error("could not record progress", e);
  }
}

async function show(id: string) {
  const chapter = await store.readChapter(id);
  if (session.state.id === id || !(await leave())) return;
  session.show(id, chapter);
  await refresh();
  void loadMentions(id);
}

/** Which chapters link to the note now on screen. Not needed for a chapter. */
async function loadMentions(id: string) {
  const isNote = NOTES.some((n) => n.id === id) || get().notes.some((n) => n.id === id);
  try {
    const mentions = isNote ? await store.mentions(id) : [];
    if (session.state.id === id) set({ mentions });
  } catch (e) {
    console.error("could not look for links", e);
  }
}

async function switchBook(load: () => Promise<BookInfo>) {
  if (!(await leave())) return;
  const previous = session.state.id;
  session.close();
  await runBackup();
  set({ comments: [], search: null, replacing: false, progress: null, find: null, history: null, printing: null, lastBackup: null, backupError: null });
  try {
    const book = await load();
    localStorage.setItem(LAST_BOOK, book.path);
    await refresh();
    const first = get().chapters.find((c) => !c.missing);
    if (first) await show(first.id);
    await runBackup();
  } catch (e) {
    if (previous && get().book) await show(previous);
    throw e;
  }
}

export const openBook = () =>
  action(async () => {
    const path = await open({ directory: true, title: "Open a book folder" });
    if (path) await switchBook(() => store.openBook(path));
  });

export const newBook = () =>
  action(async () => {
    const title = await askTitle("New book", "", "Choose location…");
    if (!title) return;
    const parent = await open({ directory: true, title: "Where should the book's folder go?" });
    if (!parent) return;
    const folder = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/^\.+|[. ]+$/g, "") || "Book";
    const path = await join(parent, folder);
    await switchBook(() => store.createBook(path, title));
  });

export const openGuide = () => action(() => switchBook(() => store.openGuide()));

export const reopenLastBook = () =>
  action(async () => {
    const path = localStorage.getItem(LAST_BOOK);
    if (path && !get().book) await switchBook(() => store.openBook(path));
  });

export const renameBook = () =>
  action(async () => {
    const title = await askTitle("Rename book", get().book?.title ?? "", "Rename");
    if (!title) return;
    await store.renameBook(title);
    await refresh();
  });

export const editFront = () =>
  action(async () => {
    const book = get().book;
    if (!book) return;
    let [subtitle, author, front, cover] = [book.subtitle, book.author, book.front, book.cover];
    // Choosing a cover brings the dialog back, with the cover shown and nothing lost.
    for (;;) {
      const answer = await ask({
        title: "Title page and front matter",
        message: cover
          ? `Cover image: ${cover}. It prints as the first page.`
          : "No cover image. Used when you print or save as PDF, and at the top of the exported Markdown.",
        image: cover ? { src: imageUrl(book.path, cover), alt: "Cover preview" } : undefined,
        fields: [
          { label: "Subtitle", initial: subtitle, optional: true },
          { label: "Author", initial: author, optional: true },
          { label: "Front matter: a dedication or copyright line, in Markdown", initial: front, optional: true, long: true, maxLength: 5000 },
        ],
        choices: [
          { label: "Save", value: "ok" },
          { label: cover ? "Change cover…" : "Choose cover…", value: "cover" },
          ...(cover ? [{ label: "Remove cover", value: "none", danger: true }] : []),
        ],
      });
      if (!answer) return;
      [subtitle, author, front] = answer.inputs;
      if (answer.choice === "ok") break;
      if (answer.choice === "none") cover = "";
      else if (await store.chooseImage()) cover = await store.addImage();
    }
    await store.setFront(subtitle, author, front, cover);
    await refresh();
  });

export const editMatter = () =>
  action(async () => {
    const book = get().book;
    if (!book) return;
    const m = book.matter;
    let [copyright, dedication, epigraph, note, thanks, about] = [m.copyright, m.dedication, m.epigraph, m.note, m.thanks, m.about];
    let message = "Every page is optional, and a page left empty is left out. Write in Markdown. Pages print and export in the order below.";
    for (;;) {
      const field = (label: string, initial: string, maxLength = 20000) => ({ label, initial, optional: true, long: true, rows: 3, maxLength });
      const answer = await ask({
        title: "Front and back matter",
        message,
        fields: [
          field("Copyright page (after the title page)", copyright),
          field("Dedication", dedication),
          field("Epigraph: a quotation, with its source on a new line", epigraph),
          field("Author’s note (after the contents)", note),
          field("Acknowledgments (after the last chapter)", thanks),
          field("About the author (after the last chapter)", about),
        ],
        choices: [
          { label: "Save", value: "ok" },
          { label: "Suggest copyright text", value: "suggest" },
        ],
      });
      if (!answer) return;
      [copyright, dedication, epigraph, note, thanks, about] = answer.inputs;
      if (answer.choice === "ok") break;
      if (copyright.trim()) {
        message = "The copyright page already has text. Clear it first to start from a suggestion.";
      } else {
        copyright = copyrightText(book.author, new Date().getFullYear());
        message = "A suggestion is filled in. Change it to fit your book: it says the book is fiction, which is not true of every book.";
      }
    }
    await store.setMatter({ copyright, dedication, epigraph, note, thanks, about });
    await refresh();
  });

export const editGoals = () =>
  action(async () => {
    const book = get().book;
    if (!book) return;
    let message = "Leave a box empty for no goal. Your streak counts days on which you wrote at least the daily goal.";
    let [daily, target, deadline] = [book.dailyGoal || "", book.target || "", book.deadline];
    for (;;) {
      const answer = await ask({
        title: "Writing goals",
        message,
        fields: [
          { label: "Words to write each day", initial: String(daily), optional: true },
          { label: "Words in the finished book", initial: String(target), optional: true },
          { label: "Deadline, written 2026-12-31", initial: deadline, optional: true },
        ],
        choices: [{ label: "Save", value: "ok" }],
      });
      if (!answer) return;
      [daily, target, deadline] = answer.inputs.map((s) => s.trim());
      const numbers = [daily, target].map((s) => (s === "" ? 0 : /^\d{1,9}$/.test(String(s)) ? Number(s) : NaN));
      if (numbers.some(Number.isNaN)) {
        message = "Write the goals as whole numbers, such as 500 or 80000.";
        continue;
      }
      try {
        await store.setGoals(numbers[0], numbers[1], String(deadline));
      } catch (e) {
        message = errorMessage(e);
        continue;
      }
      break;
    }
    await refresh();
  });

export const setChapterStart = (start: 0 | 1) =>
  action(async () => {
    await store.setChapterStart(start);
    await refresh();
  });

export const showNotice = (notice: string) => set({ notice });

export const selectChapter = (id: string) => action(() => show(id));
export const openNote = selectChapter;

const KIND_NAMES: Record<NoteKind, string> = { character: "character", place: "place", note: "note" };

export const addNote = (kind: NoteKind) =>
  action(async () => {
    const title = await askTitle(`New ${KIND_NAMES[kind]}`, "", "Add");
    if (!title) return;
    const id = await store.createNote(kind, title);
    await refresh();
    await show(id);
  });

export const renameNote = (note: NoteMeta) =>
  action(async () => {
    const answer = await ask({
      title: `Rename ${note.title}`,
      message: "Links to it, such as [[" + note.title + "]], can be changed to the new name too.",
      fields: [{ label: "Title", initial: note.title }],
      choices: [
        { label: "Rename and update links", value: "links" },
        { label: "Rename only", value: "only" },
      ],
    });
    const title = answer?.inputs[0].trim();
    if (!answer || !title) return;
    if (!(await settled())) return;
    const changed = await store.renameNote(note.id, title, answer.choice === "links");
    await session.reload(); // links in the open text may have changed
    await refresh();
    if (changed) set({ info: `Renamed. ${changed} link${changed === 1 ? "" : "s"} updated; the old texts are in their history.` });
  });

export const deleteNote = (note: NoteMeta) =>
  action(async () => {
    const answer = await ask({
      title: `Delete ${note.title}?`,
      message: "Links to it will show as missing. Its file is kept in the book's trash folder.",
      choices: [{ label: "Delete note", value: "delete", danger: true }],
    });
    if (!answer) return;
    if (session.state.id === note.id) {
      if (!(await leave())) return;
      session.close();
    }
    await store.deleteNote(note.id);
    await refresh();
    const first = get().chapters.find((c) => !c.missing);
    if (!session.state.id && first) await show(first.id);
  });

/** `afterId` undefined adds at the end. */
export const addChapter = (afterId?: string) =>
  action(async () => {
    const title = await askTitle("New chapter", "", "Add");
    if (!title) return;
    const after = afterId ?? get().chapters.at(-1)?.id ?? null;
    const id = await store.createChapter(title, after);
    await refresh();
    await show(id);
  });

export const importChapters = () =>
  action(async () => {
    const ids = await store.importChapters();
    if (!ids.length) return;
    await refresh();
    await show(ids[0]);
    set({ info: `Imported ${ids.length} chapter${ids.length === 1 ? "" : "s"}.` });
  });

export const editDetails = (chapter: ChapterMeta) =>
  action(async () => {
    const answer = await ask({
      title: `Chapter ${chapter.number}: status and synopsis`,
      fields: [
        { label: "Status", initial: chapter.status, optional: true, options: STATUSES.map((s) => ({ ...s })) },
        { label: "Synopsis", initial: chapter.synopsis, optional: true, long: true },
      ],
      choices: [{ label: "Save", value: "ok" }],
    });
    if (!answer) return;
    await store.setChapterDetails(chapter.id, answer.inputs[0] as Status, answer.inputs[1]);
    await refresh();
  });

export const renameChapter = (chapter: ChapterMeta) =>
  action(async () => {
    const title = await askTitle("Rename chapter", chapter.title, "Rename");
    if (!title) return;
    await store.renameChapter(chapter.id, title);
    await refresh();
  });

/** Moves a chapter to position `to` in the list. */
/** Puts a chapter after `after`: a chapter, a part heading (to be its first chapter), or null for the start. */
export const moveChapterAfter = (id: string, after: string | null) =>
  action(async () => {
    const { chapters, parts } = get();
    set({ chapters: moved(chapters, parts, id, after) }); // show the new order at once
    try {
      await store.moveChapter(id, after);
    } finally {
      await refresh();
    }
  });

/** One place up (-1) or down (1) in the list, which may take it across a part heading. */
export const stepChapter = (id: string, delta: -1 | 1) => {
  const { chapters, parts } = get();
  const move = step(flatten(chapters, parts), id, delta);
  return move ? moveChapterAfter(id, move.after) : Promise.resolve();
};

export const addPart = (before?: string) =>
  action(async () => {
    const title = await askTitle(before ? "Start a part at this chapter" : "New part at the end", "", "Add");
    if (!title) return;
    await store.createPart(title, before ?? null);
    await refresh();
  });

export const renamePart = (part: PartMeta) =>
  action(async () => {
    const title = await askTitle("Rename part", part.title, "Rename");
    if (!title) return;
    await store.renamePart(part.id, title);
    await refresh();
  });

export const deletePart = (part: PartMeta) =>
  action(async () => {
    const answer = await ask({
      title: `Remove the heading "${part.title}"?`,
      message: "Its chapters are kept. They join the part before it.",
      choices: [{ label: "Remove heading", value: "remove", danger: true }],
    });
    if (!answer) return;
    await store.deletePart(part.id);
    await refresh();
  });

export const movePart = (part: PartMeta, delta: -1 | 1) =>
  action(async () => {
    await store.movePart(part.id, delta);
    await refresh();
  });

/** Splits the open chapter at the cursor's line; the text from there on becomes a new chapter after it. */
export const splitChapter = (line: number) =>
  action(async () => {
    const { id } = session.state;
    if (!id || !get().chapters.some((c) => c.id === id)) return;
    if (!(await settled())) return;
    const title = await askTitle("Split chapter: title of the new chapter", "", "Split");
    if (!title) return;
    await store.splitChapter(id, line, title);
    await session.reload(); // the open chapter now ends earlier
    await refresh();
    set({ info: "Split. The whole chapter as it was is in its history." });
  });

export const trashChapter = (id: string) =>
  action(async () => {
    const index = get().chapters.findIndex((c) => c.id === id);
    const isOpen = session.state.id === id;
    if (isOpen) {
      if (!(await leave())) return;
      session.close();
    }
    try {
      await store.trashChapter(id);
    } catch (e) {
      if (isOpen) await show(id);
      throw e;
    }
    await refresh();
    const { chapters } = get();
    const neighbour = chapters[Math.min(index, chapters.length - 1)];
    if (isOpen && neighbour && !neighbour.missing) await show(neighbour.id);
  });

export const restoreChapter = (id: string) =>
  action(async () => {
    await store.restoreChapter(id);
    await refresh();
    await show(id);
  });

export const deleteChapter = (chapter: TrashedMeta) =>
  action(async () => {
    const answer = await ask({
      title: "Delete permanently?",
      message: `“${chapter.title}” will be deleted. This cannot be undone.`,
      choices: [{ label: "Delete", value: "delete", danger: true }],
    });
    if (!answer) return;
    await store.deleteChapter(chapter.id);
    await refresh();
  });

export const save = () =>
  action(async () => {
    if (await session.save()) await refresh();
  });

export const reloadFromDisk = () =>
  action(async () => {
    await session.reload();
    await refresh();
  });

export const overwriteFile = () =>
  action(async () => {
    if (await session.overwrite()) await refresh();
  });

export function setAutosave(on: boolean) {
  localStorage.setItem(AUTOSAVE, on ? "on" : "off");
  session.setAutosave(on);
  set({ autosave: on });
}

export const toggleSearch = (open = !get().search) =>
  set({ search: open ? { query: "", hits: null } : null, replacing: open ? false : get().replacing });

export const toggleReplace = (open = !get().replacing) =>
  set({ replacing: open, search: open ? null : get().search });

/** Find and replace read the files, so pending text is written first. */
async function settled() {
  if (!session.dirty) return true;
  return session.save();
}

export const findAll = async (find: string, matchCase: boolean): Promise<Found[] | null> => {
  try {
    if (!(await settled())) return null;
    return await store.findAll(find, matchCase);
  } catch (e) {
    set({ notice: errorMessage(e) });
    return null;
  }
};

export const replaceAll = (find: string, replacement: string, matchCase: boolean, ids: string[]) =>
  action(async () => {
    if (!(await settled())) return;
    const count = await store.replaceAll(find, replacement, matchCase, ids);
    await session.reload(); // the open chapter may have changed
    await refresh();
    set({ info: `Replaced ${count} time${count === 1 ? "" : "s"}. The old text is in each chapter's history.` });
  });

export const setQuery = (query: string) => {
  set({ search: { query, hits: null } });
  return action(async () => {
    if (get().search?.query !== query) return; // more has been typed since
    // Search reads the files, so write pending text first.
    if (get().autosave && session.dirty) await session.save();
    const hits = await store.search(query);
    if (get().search?.query === query) set({ search: { query, hits } });
  });
};

export const openHit = (hit: SearchHit) =>
  action(async () => {
    await show(hit.id);
    const match = /\u0001(.*?)\u0002/s.exec(hit.snippet)?.[1];
    if (match && session.state.id === hit.id) set({ find: { text: match } });
  });

async function loadHistory(id: string) {
  set({ history: { id, versions: await store.listVersions(id), chosen: null, compare: null } });
}

export const openHistory = () =>
  action(async () => {
    const { id } = session.state;
    if (!id) return;
    if (get().autosave && session.dirty) await session.save();
    await loadHistory(id);
  });

export const closeHistory = () => set({ history: null });

/** Shows the chosen version beside the current text, or beside another version. */
export const compareWith = (against: "current" | number | null) =>
  action(async () => {
    const history = get().history;
    if (!history) return;
    if (against === null) return set({ history: { ...history, compare: null } });
    // With no version chosen yet, start from the newest.
    const version = history.chosen?.version ?? history.versions[0];
    if (!version) return;
    const chosen = history.chosen ?? { version, text: await store.readVersion(history.id, version.id) };
    const text = against === "current" ? (await store.readChapter(history.id)).text : await store.readVersion(history.id, against);
    const now = get().history;
    if (now?.id === history.id) set({ history: { ...now, chosen, compare: { against, text } } });
  });

export const chooseVersion = (version: Version) =>
  action(async () => {
    const history = get().history;
    if (!history) return;
    const text = await store.readVersion(history.id, version.id);
    set({ history: { ...history, chosen: { version, text } } });
  });

export const keepVersion = () =>
  action(async () => {
    const history = get().history;
    if (!history || (session.dirty && !(await session.save()))) return;
    await store.saveVersion(history.id, false);
    await loadHistory(history.id);
  });

export const restoreChosen = () =>
  action(async () => {
    const history = get().history;
    if (!history?.chosen || history.id !== session.state.id) return;
    set({ history: null });
    // The current text is saved, then kept as a version, before it is replaced.
    if (session.dirty && !(await session.save())) {
      throw new Error("Save or resolve the current changes before restoring.");
    }
    await store.restoreVersion(history.id, history.chosen.version.id);
    await session.reload();
    await refresh();
  });

/** Does nothing when no book is open. Failures are kept on screen until one works. */
async function runBackup() {
  if (!get().book) return;
  try {
    await store.backUp();
    set({ lastBackup: new Date(), backupError: null });
  } catch (e) {
    set({ backupError: errorMessage(e) });
  }
}

export const backUpNow = () => action(runBackup);

const WATCH_EVERY = 2000;

/**
 * Looks now and then for changes made to the book's files by other programs, such as an AI agent
 * or a sync tool, and shows them. Unsaved typing is never replaced.
 */
export const startWatching = () => {
  let seen = "";
  let looking = false;
  const look = async () => {
    if (looking || document.hidden || !get().book) return;
    looking = true;
    try {
      const code = await store.fingerprint();
      if (code === seen) return;
      const first = seen === "";
      seen = code;
      if (first) return;
      // Queued with the writer's own actions, but without clearing their messages.
      const done = running.then(async () => {
        await refresh();
        const title = get().chapters.find((c) => c.id === session.state.id)?.title;
        if ((await session.checkDisk()) === "reloaded") {
          set({ info: `${title ? `“${title}”` : "This text"} was changed by another program. The earlier text is in its history.` });
        }
      });
      running = done.catch(() => {});
      await done;
    } catch (e) {
      console.error("could not look for changes", e);
    } finally {
      looking = false;
    }
  };
  const timer = setInterval(() => void look(), WATCH_EVERY);
  window.addEventListener("focus", look);
  return () => {
    clearInterval(timer);
    window.removeEventListener("focus", look);
  };
};

// Windows paths keep their backslashes; elsewhere a few characters need one in front.
const quote = (s: string) => (/^[A-Za-z]:\\/.test(s) ? `"${s}"` : `"${s.replace(/(["\\$`])/g, "\\$1")}"`);

/** Lets the writer turn agent access on or off for this book, and gives the commands to connect an agent. */
export const agentAccess = () =>
  action(async () => {
    let access = await store.agentAccess();
    if (!access.enabled) {
      const answer = await ask({
        title: "Let an AI agent work on this book",
        message:
          "This lets an agent that you connect yourself, such as Claude Code or Codex, list, read, add, move, rename and edit the chapters and notes of this book, and only this book. " +
          "It can never delete anything, and the earlier text of every chapter it changes is kept in History so you can restore it. " +
          "Lekhani sends nothing anywhere. But the agent sends the text it reads to its AI provider, such as Anthropic or OpenAI, under that provider's terms. Turn it on only if you are happy with that. " +
          "Nothing is connected until you add the command shown next to your agent.",
        choices: [{ label: "Turn on agent access", value: "on" }],
      });
      if (!answer) return;
      access = await store.setAgentAccess(true);
    }
    const server = `${quote(access.exe)} --mcp ${quote(access.book)}`;
    const claude = `claude mcp add lekhani -- ${server}`;
    const codex = `codex mcp add lekhani -- ${server}`;
    const answer = await ask({
      title: "Agent access is on",
      message:
        "Copy the command for your agent and run it once in a terminal. The agent then starts Lekhani's book server itself whenever it needs it, limited to this book. " +
        "Turning access off here stops it at once, without changing the agent.\n\n" +
        `Claude Code:  ${claude}\n\nCodex:  ${codex}`,
      choices: [
        { label: "Copy Claude Code command", value: "claude" },
        { label: "Copy Codex command", value: "codex" },
        { label: "Turn off", value: "off", danger: true },
      ],
    });
    if (answer?.choice === "off") {
      await store.setAgentAccess(false);
      set({ info: "Agent access is off for this book." });
    } else if (answer) {
      await navigator.clipboard.writeText(answer.choice === "claude" ? claude : codex);
      set({ info: "Copied. Paste it into a terminal." });
    }
  });

export const writeAgentInstructions = () =>
  action(async () => {
    const answer = await ask({
      title: "Instructions for AI agents",
      message:
        "Writes AGENTS.md and CLAUDE.md in the book's folder. They tell tools such as Claude Code or Codex how the book is stored and the rules to follow, so they do not damage it. Files that already exist are not changed. Nothing is sent anywhere by the app.",
      choices: [{ label: "Write the files", value: "write" }],
    });
    if (!answer) return;
    const written = await store.writeAgentInstructions();
    set({ info: written.length ? `Wrote ${written.join(" and ")} in the book's folder.` : "AGENTS.md and CLAUDE.md already exist; they were not changed." });
  });

const BACKUP_EVERY = 15 * 60 * 1000;
export const startBackups = () => {
  const timer = setInterval(() => void action(runBackup), BACKUP_EVERY);
  return () => clearInterval(timer);
};

/** Called before the window closes. Resolves false to keep it open. */
export async function prepareToClose(): Promise<boolean> {
  if (!(await leave())) return false;
  await action(runBackup);
  if (!get().backupError) return true;
  const answer = await ask({
    title: "Backup failed",
    message: get().backupError!,
    choices: [{ label: "Close without a backup", value: "close", danger: true }],
  });
  return answer !== null;
}

/** Export and print read the files, so unsaved text needs a decision first. */
async function saveFirst(): Promise<boolean> {
  if (!session.dirty) return true;
  if (!get().autosave) {
    const answer = await ask({
      title: "Save first?",
      message: "This chapter has unsaved changes. They are only included if saved.",
      choices: [{ label: "Save and continue", value: "save" }],
    });
    if (!answer) return false;
  }
  if (!(await session.save())) throw new Error("The current chapter could not be saved.");
  await refresh();
  return true;
}

export const imageUrl = (bookPath: string, name: string) => store.imageUrl(bookPath, name);

/** `insert` puts the new Markdown into the editor. */
const WIDTHS = [
  { value: "", label: "Full width" },
  { value: "75", label: "75% of the width" },
  { value: "50", label: "Half the width" },
  { value: "25", label: "A quarter of the width" },
];
const SIDES = [
  { value: "center", label: "Centred" },
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
];

const placement = (width: string, align: string): Placement => ({ width: width ? Number(width) : undefined, align: align as Align });

/**
 * Asks about a picture and, once `add` has put it in the book, inserts it with `insert`.
 * Only into the text that was open when the writer started.
 */
async function describeAndInsert(label: string, initial: string, add: () => Promise<string>, insert: (markdown: string) => void, preview?: { src: string; alt: string }) {
  const { id, generation } = session.state;
  if (!id) return;
  const answer = await ask({
    title: "Insert image",
    message: label,
    image: preview,
    fields: [
      { label: "Description", initial },
      { label: "Title shown as a caption", optional: true },
      { label: "Width", initial: "", optional: true, options: WIDTHS },
      { label: "Position", initial: "center", optional: true, options: SIDES },
    ],
    choices: [{ label: "Insert", value: "ok" }],
  });
  if (!answer || session.state.id !== id || session.state.generation !== generation) return;
  const name = await add();
  insert(imageMarkdown(name, answer.inputs[0], answer.inputs[1], placement(answer.inputs[2], answer.inputs[3])));
}

export const insertImage = (insert: (markdown: string) => void) =>
  action(async () => {
    if (!session.state.id) return;
    const file = await store.chooseImage();
    if (!file) return;
    await describeAndInsert(file, describe(file), () => store.addImage(), insert);
  });

/** A picture pasted into the text. */
export const insertPastedImage = (file: File, insert: (markdown: string) => void) =>
  action(async () => {
    const bytes = await file.arrayBuffer();
    const src = URL.createObjectURL(file);
    try {
      await describeAndInsert("Pasted picture", "", () => store.addImageData(bytes), insert, { src, alt: "The pasted picture" });
    } finally {
      URL.revokeObjectURL(src);
    }
  });

/** Picture files pasted as their paths. If they are not usable, `fallback` is inserted as ordinary text. */
export const insertPastedFiles = (lines: string[], insert: (markdown: string) => void, fallback: () => void) =>
  action(async () => {
    const names = await store.stagePastedFiles(lines);
    if (!names.length) {
      fallback();
      return;
    }
    for (const [i, file] of names.entries()) {
      await describeAndInsert(file, describe(file), () => store.addDroppedImage(i), insert);
    }
  });

/** Pictures dragged in from the file manager, one after another. */
export const insertDroppedImages = (names: string[], insert: (markdown: string) => void) =>
  action(async () => {
    for (const [i, file] of names.entries()) {
      await describeAndInsert(file, describe(file), () => store.addDroppedImage(i), insert);
    }
  });

/** Changes the width and position of the picture written in `markdown`; `replace` puts the new text in. */
export const editImagePlacement = (markdown: string, replace: (markdown: string) => void) =>
  action(async () => {
    const now = placementOf(markdown);
    const answer = await ask({
      title: "Size and position of the image",
      message: markdown.length > 120 ? `${markdown.slice(0, 120)}…` : markdown,
      fields: [
        // A width that is not one of the choices (written by hand) shows as full width until changed.
        { label: "Width", initial: WIDTHS.some((w) => w.value === String(now.width ?? "")) ? String(now.width ?? "") : "", optional: true, options: WIDTHS },
        { label: "Position", initial: now.align, optional: true, options: SIDES },
      ],
      choices: [{ label: "Change", value: "ok" }],
    });
    if (!answer) return;
    const changed = withPlacement(markdown, placement(answer.inputs[0], answer.inputs[1]));
    if (changed === null) set({ notice: "This image's link is not in the usual form, so its size cannot be changed here." });
    else replace(changed);
  });

const size = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Lists the pictures nothing uses and, if the writer agrees, deletes them. */
export const removeUnusedImages = () =>
  action(async () => {
    if (!(await saveFirst())) return;
    const unused = await store.unusedImages();
    if (!unused.length) {
      set({ info: "Every picture in the book is in use." });
      return;
    }
    const total = unused.reduce((sum, i) => sum + i.size, 0);
    const answer = await ask({
      title: "Remove unused images?",
      message:
        `${unused.length} picture${unused.length === 1 ? "" : "s"} (${size(total)}) in the book's images folder are not used by any chapter, note, the trash, the front matter or the cover:\n\n` +
        unused.slice(0, 15).map((i) => `${i.name} (${size(i.size)})`).join("\n") +
        (unused.length > 15 ? `\n…and ${unused.length - 15} more` : "") +
        "\n\nA backup is made first and keeps a copy of each. An earlier version in History may still use one, and would show a missing picture if restored.",
      choices: [{ label: `Remove ${unused.length}`, value: "remove", danger: true }],
    });
    if (!answer) return;
    const removed = await store.removeUnusedImages();
    set({ info: `Removed ${removed} unused image${removed === 1 ? "" : "s"}. A backup keeps a copy of each.` });
  });

export const setNumberFigures = (on: boolean) =>
  action(async () => {
    await store.setNumberFigures(on);
    await refresh();
    set({ info: on ? "Captions are numbered: Figure 2.1, 2.2… in each chapter, in the preview, print, EPUB and Word." : "Captions are not numbered." });
  });

export const setSmartPunctuation = (on: boolean) =>
  action(async () => {
    await store.setSmartPunctuation(on);
    await refresh();
    set({ info: on ? "Quotes are set curly, -- as – and ... as …, in the preview, print, EPUB and Word. Your Markdown is not changed." : "Quotes and dashes are shown as typed." });
  });

export const exportBook = () => exportAs("markdown");
export const exportEpub = () => exportAs("epub");
export const exportDocx = () => exportAs("docx");

const exportAs = (format: "markdown" | "epub" | "docx") =>
  action(async () => {
    if (!(await saveFirst())) return;
    const exported = await { markdown: store.exportMarkdown, epub: store.exportEpub, docx: store.exportDocx }[format]();
    if (!exported) return;
    const { path, missing } = exported;
    if (missing.length) set({ notice: `Exported to ${path}, but these images could not be included: ${missing.join(", ")}` });
    else set({ info: `Exported to ${path}` });
  });

/** Waits, though not for ever, for images; resolves to those with nothing to show. */
async function unloadedImages(images: HTMLImageElement[]) {
  const loaded = images.map(
    (image) =>
      new Promise((done) => {
        if (image.complete) done(null);
        image.addEventListener("load", done);
        image.addEventListener("error", done);
      }),
  );
  await Promise.race([Promise.all(loaded), new Promise((done) => setTimeout(done, 15_000))]);
  return images.filter((image) => !image.complete || image.naturalWidth === 0);
}

const PRINT_KEY = "lekhani.print";

export const printBook = () =>
  action(async () => {
    if (!(await saveFirst())) return;
    await refresh();
    const present = get().chapters;
    let wanted = present;
    let matter = "both";
    const saved = JSON.parse(localStorage.getItem(PRINT_KEY) ?? "{}") as { paper?: string; vertical?: string; inner?: string; outer?: string; to?: string; font?: string; size?: string; spacing?: string };
    // Saving a PDF without the system's dialog is what Linux needs; elsewhere that dialog saves PDFs itself.
    const canSave = /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
    let setup!: PrintSetup;
    // What the dialogs show, kept as they are answered, so that coming back to one does not lose them.
    let range = "all";
    let paper = saved.paper ?? "a4";
    let vertical = saved.vertical ?? DEFAULT_MARGINS.vertical;
    let inner = saved.inner ?? DEFAULT_MARGINS.inner;
    let outer = saved.outer ?? DEFAULT_MARGINS.outer;
    let to = saved.to ?? "file";
    let font: string = TEXT_FONTS.some((f) => f.id === saved.font) ? saved.font! : DEFAULT_TEXT.font;
    let size = choice(TEXT_SIZES, saved.size, DEFAULT_TEXT.size);
    let spacing = choice(TEXT_SPACINGS, saved.spacing, DEFAULT_TEXT.spacing);
    const first = Math.min(...present.map((c) => c.number));
    const last = Math.max(...present.map((c) => c.number));
    const about = " Margins are in inches (or write 20mm, 2cm). The inner margin is by the binding: the left of right-hand pages, and the right of left-hand ones, as page 1 is on the right. Saved as a PDF file the pages alternate; sent to the print window every page gets the average of the two.";
    let message = `Chapters ${first} to ${last}. Write all, a range such as 1-4 or 2-6, or several such as 1-3, 5.${about}`;
    for (;;) {
      const answer = await ask({
        title: "Print or save as PDF",
        message,
        fields: [
          { label: "Chapters", initial: range, optional: true },
          {
            label: "Front pages",
            initial: matter,
            optional: true,
            options: [
              { value: "both", label: "Cover, title page and contents" },
              { value: "title", label: "Cover and title page only" },
              { value: "contents", label: "Contents only" },
              { value: "none", label: "None" },
            ],
          },
          { label: "Paper", initial: paper, optional: true, options: PAPERS.map((p) => ({ value: p.id, label: p.label })) },
          { label: "Top and bottom margin (in)", initial: vertical },
          { label: "Inner margin (in)", initial: inner },
          { label: "Outer margin (in)", initial: outer },
          ...(canSave
            ? [{ label: "Send to", initial: to, optional: true, options: [{ value: "file", label: "A PDF file" }, { value: "printer", label: "The print window (a printer, or a PDF there)" }] }]
            : []),
        ],
        choices: [
          { label: "Continue", value: "ok" },
          { label: "Text options…", value: "text" },
        ],
      });
      if (!answer) return;
      [range, matter, paper, vertical, inner, outer] = answer.inputs;
      if (canSave) to = answer.inputs[6];
      else to = "printer";
      if (answer.choice === "text") {
        const text = await ask({
          title: "Text in the printed book",
          message: "The usual choices are marked. They apply to this book's PDF and print, and are remembered.",
          fields: [
            { label: "Font", initial: font, optional: true, options: TEXT_FONTS.map((f) => ({ value: f.id, label: f.id === DEFAULT_TEXT.font ? `${f.label} (usual)` : f.label })) },
            { label: "Text size", initial: String(size), optional: true, options: TEXT_SIZES.map((n) => ({ value: String(n), label: `${n} pt${n === DEFAULT_TEXT.size ? " (usual)" : ""}` })) },
            { label: "Line spacing", initial: String(spacing), optional: true, options: TEXT_SPACINGS.map((n) => ({ value: String(n), label: `${n}${n === DEFAULT_TEXT.spacing ? " (usual)" : ""}` })) },
          ],
          choices: [{ label: "Done", value: "ok" }],
        });
        if (text) {
          font = text.inputs[0];
          size = choice(TEXT_SIZES, text.inputs[1], DEFAULT_TEXT.size);
          spacing = choice(TEXT_SPACINGS, text.inputs[2], DEFAULT_TEXT.spacing);
        }
        continue;
      }
      const made = setupFor(paper, vertical, inner, outer, to === "file");
      if (typeof made === "string") {
        message = `${made}${about}`;
        continue;
      }
      setup = made;
      localStorage.setItem(PRINT_KEY, JSON.stringify({ paper, vertical, inner, outer, to, font, size: String(size), spacing: String(spacing) }));
      const parsed = parseRange(range);
      if (!parsed.ok) {
        message = `${parsed.error}${about}`;
        continue;
      }
      wanted = present.filter((c) => parsed.numbers(c.number));
      if (wanted.length) break;
      message = `There are no chapters in that range. The chapters are ${first} to ${last}.${about}`;
    }
    const chapters = [];
    let inPart = "";
    for (const c of wanted) {
      // Reading fails for a missing file, so nothing is silently left out.
      const { text } = await store.readChapter(c.id);
      const at = get().parts.findIndex((p) => p.id === c.part);
      const part = c.part && c.part !== inPart && at >= 0 ? partLabel(at + 1, get().parts[at].title) : null;
      inPart = c.part;
      chapters.push({ id: c.id, heading: `Chapter ${c.number}: ${c.title}`, text, part, figures: get().book!.numberFigures ? c.number : null });
    }
    const { path, title, subtitle, author, front, cover, matter: written } = get().book!;
    const { opening, intro, closing } = pages(written);
    const withFront = matter === "both" || matter === "title";
    set({
      printing: {
        path,
        title,
        subtitle,
        author,
        front,
        cover: matter === "none" || matter === "contents" ? "" : cover,
        opening: withFront ? opening : [],
        intro: withFront ? intro : [],
        // The end pages belong with the whole book, not with a few chapters of it.
        closing: wanted.length === present.length ? closing : [],
        titlePage: withFront,
        smart: get().book!.smartPunctuation,
        setup,
        text: { font: font === "editor" ? "" : FONTS[font as keyof typeof FONTS], size, spacing },
        contents: matter === "both" || matter === "contents",
        chapters,
      },
    });
    // Let the pages appear in the document before the dialog opens.
    await new Promise((done) => setTimeout(done, 100));
    const broken = await unloadedImages([...document.querySelectorAll<HTMLImageElement>(".print img")]);
    if (broken.length) {
      const answer = await ask({
        title: "Some images did not load",
        message: broken.map((image) => image.alt || "(no description)").join(", "),
        choices: [{ label: "Print without them", value: "print" }],
      });
      if (!answer) return;
    }
    try {
      const saved = await store.print(setup);
      if (saved) set({ info: `Saved the PDF to ${saved}` });
    } catch (e) {
      set({ notice: `Could not print: ${errorMessage(e)}` });
    }
  });
