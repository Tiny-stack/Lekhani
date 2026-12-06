import type { BookStore, ChapterText, StoreError } from "../store/BookStore";

export type SaveStatus = "saved" | "unsaved" | "saving" | "conflict" | "error";

export interface SessionState {
  id: string | null;
  /** Text as loaded; changes only when a chapter is opened or reloaded. */
  loaded: string;
  /** Goes up each time `loaded` is replaced, so the editor knows to reset. */
  generation: number;
  status: SaveStatus;
  error: string | null;
  /** The last save worked, but something else did not. */
  warning: string | null;
}

const AUTOSAVE_DELAY = 1000;

export function errorMessage(e: unknown): string {
  return (e as StoreError)?.message ?? String(e);
}

/** Owns the open chapter and every write of its text. */
export class ChapterSession {
  state: SessionState = { id: null, loaded: "", generation: 0, status: "saved", error: null, warning: null };
  private revision = "";
  private getText: () => string = () => "";
  private edits = 0;
  private savedEdits = 0;
  private autosave = true;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();

  constructor(private store: BookStore) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  snapshot = () => this.state;

  get dirty() {
    return this.edits !== this.savedEdits;
  }

  get text() {
    return this.getText();
  }

  /** Shows a chapter that has just been read. Any current changes are dropped. */
  show(id: string, chapter: ChapterText) {
    clearTimeout(this.timer);
    this.revision = chapter.revision;
    this.getText = () => chapter.text;
    this.edits = this.savedEdits = 0;
    this.set({ id, loaded: chapter.text, generation: this.state.generation + 1, status: "saved", error: null, warning: null });
  }

  close() {
    this.show("", { text: "", revision: "" });
    this.set({ id: null });
  }

  edit(getText: () => string) {
    if (!this.state.id) return;
    this.getText = getText;
    this.edits++;
    if (this.state.status !== "conflict" && this.state.status !== "saving") {
      this.set({ status: "unsaved", error: null });
    }
    this.schedule();
  }

  setAutosave(on: boolean) {
    this.autosave = on;
    this.schedule();
  }

  /** Saves until nothing is pending. Resolves false if the text could not be written. */
  save(): Promise<boolean> {
    const result = this.queue.then(async () => {
      while (this.dirty) {
        if (!(await this.writeOnce())) return false;
      }
      return true;
    });
    this.queue = result;
    return result;
  }

  /**
   * Looks for a change another program made to the open text. With nothing unsaved the new text
   * is shown, and the text that was on screen goes to the chapter's history. With unsaved changes
   * they are kept, and the conflict choice (keep mine, or load the file) is offered.
   */
  async checkDisk(): Promise<"same" | "reloaded" | "conflict"> {
    const id = this.state.id;
    if (!id || this.state.status === "conflict") return "same";
    await this.queue; // let a save that is running finish first
    const status = (): SaveStatus => this.state.status; // read again: it can change while waiting
    if (this.state.id !== id || status() === "conflict") return "same";
    let disk: ChapterText;
    try {
      disk = await this.store.readChapter(id);
    } catch {
      return "same"; // missing or unreadable: the lists show that
    }
    if (disk.revision === this.revision || this.state.id !== id) return "same";
    if (this.dirty || status() === "saving") {
      this.set({ status: "conflict", error: null });
      return "conflict";
    }
    const before = this.getText();
    // The old text must be recoverable. If that fails, leave the screen alone and try again later.
    if (before) await this.store.keepBeforeExternal(id, before);
    this.show(id, disk);
    return "reloaded";
  }

  /** Conflict choice: keep the editor's text and replace the file. */
  async overwrite(): Promise<boolean> {
    const id = this.state.id;
    if (!id) return true;
    try {
      this.revision = (await this.store.readChapter(id)).revision;
      // The other program's text must be recoverable before it is replaced.
      await this.store.saveVersion(id, true);
    } catch (e) {
      if ((e as StoreError).kind !== "notFound") {
        this.set({ error: errorMessage(e) });
        return false;
      }
      this.revision = ""; // the file is gone; write it again
    }
    this.set({ status: "unsaved", error: null });
    return this.save();
  }

  /** Conflict choice: take the file's text and drop the editor's. */
  async reload(): Promise<void> {
    const id = this.state.id;
    if (!id) return;
    try {
      this.show(id, await this.store.readChapter(id));
    } catch (e) {
      this.set({ error: errorMessage(e) });
    }
  }

  private async writeOnce(): Promise<boolean> {
    const { id, status, generation } = this.state;
    if (!id) return true;
    if (status === "conflict") return false;
    clearTimeout(this.timer);
    const edits = this.edits;
    this.set({ status: "saving", error: null });
    try {
      const { revision, warning } = await this.store.saveChapter(id, this.getText(), this.revision);
      if (generation !== this.state.generation) return true;
      this.revision = revision;
      this.savedEdits = edits;
      this.set({ status: this.dirty ? "unsaved" : "saved", warning });
      return true;
    } catch (e) {
      if (generation !== this.state.generation) return false;
      const conflict = (e as StoreError).kind === "conflict";
      this.set({ status: conflict ? "conflict" : "error", error: errorMessage(e) });
      return false;
    }
  }

  private schedule() {
    clearTimeout(this.timer);
    if (this.autosave && this.dirty && this.state.status !== "conflict") {
      this.timer = setTimeout(() => void this.save(), AUTOSAVE_DELAY);
    }
  }

  private set(change: Partial<SessionState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((l) => l());
  }
}
