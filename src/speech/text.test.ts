import { describe, expect, it } from "vitest";
import { chunks, plainLine, sentences, splitLong } from "./text";

describe("plainLine", () => {
  it("takes out Markdown marks and keeps where each character was", () => {
    const line = "## The **old** _man_ saw [a link](http://x.com) and [[Ann Lee|Ann]].";
    const plain = plainLine(line)!;
    expect(plain.text).toBe("The old man saw a link and Ann.");
    expect(line[plain.at[0]]).toBe("T");
    expect(line[plain.at.at(-1)!]).toBe(".");
  });

  it("does not read images, rules, scene breaks or table dividers", () => {
    for (const line of ['![A cat](images/cat.png "Title")', "---", "*   *   *", "| --- | --- |", "   "]) expect(plainLine(line)).toBeNull();
  });

  it("keeps underscores inside words and drops list markers and quote marks", () => {
    expect(plainLine("- use snake_case here")!.text).toBe("use snake_case here");
    expect(plainLine("> 1. quoted")!.text).toBe("1. quoted");
    expect(plainLine("3) third")!.text).toBe("third");
  });
});

describe("sentences", () => {
  const source = "# Title\n\nHe came. She left!\n\n![x](images/a.png)\n\n```\ncode here.\n```\n\nDr. Who said *hello*. Done";

  it("splits into sentences with their place in the source", () => {
    const found = sentences(source);
    expect(found.map((s) => s.text)).toEqual(["Title", "He came.", "She left!", "Dr. Who said hello.", "Done"]);
    expect(source.slice(found[1].from, found[1].to)).toBe("He came.");
    expect(source.slice(found[3].from, found[3].to)).toBe("Dr. Who said *hello*.");
    expect(sentences("abc. Def", 100)[1].from).toBe(105);
  });

  it("keeps a sentence that holds only symbols out", () => {
    expect(sentences("... \n\n— — —\n\nOk.").map((s) => s.text)).toEqual(["Ok."]);
  });
});

describe("chunks", () => {
  it("cuts a long sentence at punctuation and keeps the sentence number", () => {
    const long = Array.from({ length: 80 }, (_, i) => `word${i}`).join(" ").replace(/word9 /, "word9, ");
    const parts = splitLong(long);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 300)).toBe(true);
    expect(parts.join(" ").replace(/\s+/g, " ")).toBe(long.replace(/\s+/g, " "));
    const list = chunks([{ text: "One.", from: 0, to: 4 }, { text: long, from: 5, to: 99 }]);
    expect(list[0]).toEqual({ text: "One.", unit: 0 });
    expect(list.slice(1).every((c) => c.unit === 1)).toBe(true);
  });

  it("does not read formulas, but reads money", () => {
    const text = (src: string) => sentences(src).map((x) => x.text);
    expect(text("Mass is $E = mc^2$ here. It costs $5 and $10.")).toEqual(["Mass is here.", "It costs $5 and $10."]);
    expect(text("Before.\n\n$$\\text{path: } c^2 = 0$$\n\nAfter.")).toEqual(["Before.", "After."]);
    expect(text("Before.\n\n$$\nx^2 +\ny^2 = z^2\n$$\n\nAfter.")).toEqual(["Before.", "After."]);
  });
});
