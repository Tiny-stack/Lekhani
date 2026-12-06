import { describe, expect, it } from "vitest";
import { collapse, diffLines } from "./diff";

const text = (pieces: { text: string }[] | null) => pieces?.map((p) => p.text).join("") ?? null;
const marked = (pieces: { text: string; changed: boolean }[] | null) => pieces?.filter((p) => p.changed).map((p) => p.text) ?? null;

describe("diffLines", () => {
  it("shows no change for equal text", () => {
    expect(diffLines("a\nb", "a\nb").every((r) => r.kind === "same")).toBe(true);
  });

  it("marks the words that changed inside a line", () => {
    const [row] = diffLines("The dog ran home.", "The cat ran home.");
    expect(row.kind).toBe("changed");
    expect(text(row.left)).toBe("The dog ran home.");
    expect(marked(row.left)).toEqual(["dog"]);
    expect(marked(row.right)).toEqual(["cat"]);
  });

  it("finds added and removed lines", () => {
    const rows = diffLines("one\ntwo\nthree", "one\nthree\nfour");
    expect(rows.map((r) => r.kind)).toEqual(["same", "removed", "same", "added"]);
    expect(text(rows[1].left)).toBe("two");
    expect(rows[1].right).toBeNull();
    expect(text(rows[3].right)).toBe("four");
  });

  it("copes with empty text and very different long text", () => {
    expect(diffLines("", "a")).toHaveLength(1);
    const a = Array.from({ length: 3000 }, (_, i) => `a${i}`).join("\n");
    const b = Array.from({ length: 3000 }, (_, i) => `b${i}`).join("\n");
    const rows = diffLines(a, b);
    expect(rows.every((r) => r.kind === "changed")).toBe(true);
  });
});

describe("collapse", () => {
  it("hides long unchanged runs and says how many", () => {
    const lines = Array.from({ length: 20 }, (_, i) => `line ${i}`);
    const after = lines.map((l, i) => (i === 10 ? "changed" : l)).join("\n");
    const shown = collapse(diffLines(lines.join("\n"), after));
    expect(shown.filter((s) => s.kind === "gap")).toEqual([
      { kind: "gap", hidden: 8 },
      { kind: "gap", hidden: 7 },
    ]);
  });
});
