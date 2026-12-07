import { describe, expect, it } from "vitest";
import { anchorOf, locate } from "./comments";

const doc = "The cat sat on the mat. Later, the cat left. The cat came back.";

describe("locate", () => {
  it("finds the words, and tells repeated words apart by what is around them", () => {
    const second = doc.indexOf("the cat left") + 4;
    const anchor = anchorOf(doc, second, second + 3);
    expect(anchor).toMatchObject({ quote: "cat" });
    expect(locate(doc, anchor)).toEqual({ from: second, to: second + 3 });
    // The text is edited above it: the comment follows its own words.
    const edited = "A new first line.\n" + doc;
    expect(locate(edited, anchor)).toEqual({ from: second + 18, to: second + 21 });
  });

  it("gives up when the words are gone or changed", () => {
    const anchor = anchorOf(doc, 4, 7);
    expect(locate("The dog sat.", anchor)).toBeNull();
    expect(locate(doc, { quote: "", before: "", after: "" })).toBeNull();
  });

  it("trims white space around a selection", () => {
    const a = anchorOf("Hello  big world ", 5, 16);
    expect(a.quote).toBe("big world");
    expect(a.before.endsWith("Hello  ")).toBe(true);
  });
});
