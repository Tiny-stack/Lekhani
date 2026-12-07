import { describe, expect, it } from "vitest";
import { flatten, followed, itemId, moved, roman, step } from "./parts";
import { scenes } from "./scenes";
import type { ChapterMeta, PartMeta } from "./store/BookStore";

const chapter = (id: string, part = ""): ChapterMeta =>
  ({ id, title: id, number: 1, words: 0, missing: false, part, status: "", synopsis: "", comments: 0 });
const parts: PartMeta[] = [{ id: "p1", title: "One" }, { id: "p2", title: "Two" }];
const chapters = [chapter("a"), chapter("b", "p1"), chapter("c", "p1"), chapter("d", "p2")];
const order = (list: ChapterMeta[]) => list.map((c) => `${c.part || "-"}:${c.id}`);

describe("parts", () => {
  it("writes roman numerals", () => {
    expect([1, 4, 9, 14, 40, 1994].map(roman)).toEqual(["I", "IV", "IX", "XIV", "XL", "MCMXCIV"]);
  });

  it("lays out headings between chapters", () => {
    expect(flatten(chapters, parts).map(itemId)).toEqual(["a", "p1", "b", "c", "p2", "d"]);
  });

  it("works out what a moved chapter follows", () => {
    const items = flatten(chapters, parts);
    expect(step(items, "b", -1)).toEqual({ after: "a" }); // up over its heading: ends the part before
    expect(step(items, "c", 1)).toEqual({ after: "p2" }); // down over the next heading: starts the next part
    expect(step(items, "a", -1)).toBeNull();
    expect(step(items, "d", 1)).toBeNull();
    expect(followed(items, "d", 0)).toBeNull();
  });

  it("shows a move the way the book will make it", () => {
    expect(order(moved(chapters, parts, "a", "p2"))).toEqual(["p1:b", "p1:c", "p2:a", "p2:d"]);
    expect(order(moved(chapters, parts, "d", "c"))).toEqual(["-:a", "p1:b", "p1:c", "p1:d"]);
    expect(order(moved(chapters, parts, "c", null))).toEqual(["-:c", "-:a", "p1:b", "p2:d"]);
    expect(order(moved(chapters, parts, "d", "p1"))).toEqual(["-:a", "p1:d", "p1:b", "p1:c"]);
  });
});

describe("scenes", () => {
  it("splits at scene breaks, counts words, and skips code and empty scenes", () => {
    const text = "One two three.\n\n---\n\n\nFour five.\n***\n```\n---\n```\nsix\n---\n---\n";
    expect(scenes(text).map((s) => [s.line, s.words])).toEqual([[0, 3], [5, 2], [7, 1]]);
    expect(scenes("Just one scene here.")[0].start).toBe("Just one scene here.");
    expect(scenes("")).toEqual([]);
  });
});
