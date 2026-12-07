import { describe, expect, it } from "vitest";
import { lines, link, wrap, type Edit } from "./format";

const apply = (doc: string, e: Edit) => doc.slice(0, e.from) + e.insert + doc.slice(e.to);
const sel = (doc: string, e: Edit) => apply(doc, e).slice(e.anchor, e.head);

describe("formatting", () => {
  it("wraps and unwraps a selection", () => {
    const doc = "a big dog";
    const bold = wrap(doc, 2, 5, "**");
    expect(apply(doc, bold)).toBe("a **big** dog");
    expect(sel(doc, bold)).toBe("big");
    const back = wrap("a **big** dog", 4, 7, "**");
    expect(apply("a **big** dog", back)).toBe("a big dog");
    // The marks inside the selection come off too.
    expect(apply("a **big** dog", wrap("a **big** dog", 2, 9, "**"))).toBe("a big dog");
  });

  it("formats the word at a cursor, and opens an empty pair elsewhere", () => {
    expect(apply("a big dog", wrap("a big dog", 4, 4, "*"))).toBe("a *big* dog");
    const empty = wrap("a  b", 2, 2, "*");
    expect(apply("a  b", empty)).toBe("a ** b");
    expect(empty.anchor).toBe(3);
  });

  it("keeps italics and bold apart", () => {
    expect(apply("**big**", wrap("**big**", 2, 5, "*"))).toBe("***big***");
    expect(apply("***big***", wrap("***big***", 3, 6, "*"))).toBe("**big**");
  });

  it("starts lines with a quote, bullet or number and takes them off again", () => {
    const doc = "one\n\ntwo\nthree";
    const quoted = apply(doc, lines(doc, 0, doc.length, "quote"));
    expect(quoted).toBe("> one\n\n> two\n> three");
    expect(apply(quoted, lines(quoted, 0, quoted.length, "quote"))).toBe(doc);
    expect(apply(doc, lines(doc, 0, doc.length, "number"))).toBe("1. one\n\n2. two\n3. three");
    // Changing the kind of list replaces the old marks.
    expect(apply("- a\n- b", lines("- a\n- b", 0, 7, "number"))).toBe("1. a\n2. b");
    // Only the lines touched are changed.
    expect(apply("x\ny\nz", lines("x\ny\nz", 2, 2, "bullet"))).toBe("x\n- y\nz");
  });

  it("steps a heading down through the levels and off", () => {
    let doc = "Title";
    const seen = [];
    for (let i = 0; i < 4; i++) {
      doc = apply(doc, lines(doc, 0, 0, "heading"));
      seen.push(doc);
    }
    expect(seen).toEqual(["## Title", "### Title", "Title", "## Title"]);
  });

  it("makes a link and selects its address", () => {
    const e = link("see this", 4, 8);
    expect(apply("see this", e)).toBe("see [this](https://)");
    expect(sel("see this", e)).toBe("https://");
  });
});
