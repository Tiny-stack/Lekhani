import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookStore } from "../store/BookStore";
import { ChapterSession } from "./ChapterSession";
import { countWords } from "./words";

function fakeStore() {
  const disk = { text: "old", rev: 1 };
  const store = {
    readChapter: vi.fn(async () => ({ text: disk.text, revision: String(disk.rev) })),
    saveChapter: vi.fn(async (_id: string, text: string, revision: string) => {
      if (revision !== String(disk.rev)) throw { kind: "conflict", message: "changed" };
      disk.text = text;
      return { revision: String(++disk.rev), warning: null };
    }),
    saveVersion: vi.fn(async () => {}),
    keepBeforeExternal: vi.fn(async () => {}),
  };
  const session = new ChapterSession(store as unknown as BookStore);
  session.show("a", { text: "old", revision: "1" });
  return { disk, store, session };
}

describe("ChapterSession", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("autosaves after a pause in typing", async () => {
    const { disk, store, session } = fakeStore();
    session.edit(() => "n");
    await vi.advanceTimersByTimeAsync(500);
    session.edit(() => "new");
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.saveChapter).toHaveBeenCalledTimes(1);
    expect(disk.text).toBe("new");
    expect(session.state.status).toBe("saved");
  });

  it("waits for a manual save when autosave is off", async () => {
    const { disk, session } = fakeStore();
    session.setAutosave(false);
    session.edit(() => "new");
    await vi.advanceTimersByTimeAsync(5000);
    expect(disk.text).toBe("old");
    expect(await session.save()).toBe(true);
    expect(disk.text).toBe("new");
  });

  it("keeps text typed while a save is running", async () => {
    const { disk, store, session } = fakeStore();
    const write = store.saveChapter.getMockImplementation()!;
    store.saveChapter.mockImplementationOnce(async (...args) => {
      session.edit(() => "second");
      return write(...args);
    });
    session.edit(() => "first");
    expect(await session.save()).toBe(true);
    expect(disk.text).toBe("second");
    expect(session.dirty).toBe(false);
  });

  it("does not overwrite an outside change until told to", async () => {
    const { disk, store, session } = fakeStore();
    Object.assign(disk, { text: "theirs", rev: 7 });
    session.edit(() => "mine");
    expect(await session.save()).toBe(false);
    expect(session.state.status).toBe("conflict");
    session.edit(() => "mine too");
    await vi.advanceTimersByTimeAsync(5000);
    expect(disk.text).toBe("theirs");
    expect(await session.overwrite()).toBe(true);
    expect(store.saveVersion).toHaveBeenCalledWith("a", true);
    expect(disk.text).toBe("mine too");
  });

  it("stays unsaved when writing fails, and can retry", async () => {
    const { disk, store, session } = fakeStore();
    store.saveChapter.mockRejectedValueOnce({ kind: "io", message: "disk full" });
    session.edit(() => "new");
    expect(await session.save()).toBe(false);
    expect(session.dirty).toBe(true);
    expect(session.state.error).toBe("disk full");
    expect(await session.save()).toBe(true);
    expect(disk.text).toBe("new");
  });
});

describe("countWords", () => {
  it("ignores punctuation and counts other scripts", () => {
    expect(countWords("# Heading\n\nOne two — three. नमस्ते दुनिया")).toBe(6);
  });

  it("shows another program's change, keeping the old text in history", async () => {
    const { disk, store, session } = fakeStore();
    expect(await session.checkDisk()).toBe("same");
    disk.text = "by an agent";
    disk.rev = 2;
    expect(await session.checkDisk()).toBe("reloaded");
    expect(session.state.loaded).toBe("by an agent");
    expect(store.keepBeforeExternal).toHaveBeenCalledWith("a", "old");
    expect(await session.checkDisk()).toBe("same");
  });

  it("never replaces unsaved typing with another program's change", async () => {
    const { disk, store, session } = fakeStore();
    session.setAutosave(false);
    session.edit(() => "mine");
    disk.text = "theirs";
    disk.rev = 2;
    expect(await session.checkDisk()).toBe("conflict");
    expect(session.state.status).toBe("conflict");
    expect(session.text).toBe("mine");
    expect(store.keepBeforeExternal).not.toHaveBeenCalled();
    expect(await session.overwrite()).toBe(true);
    expect(disk.text).toBe("mine");
  });
});
