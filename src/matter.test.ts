import { describe, expect, it } from "vitest";
import { copyrightText, pages } from "./matter";

const none = { copyright: "", dedication: "", epigraph: "", note: "", thanks: "", about: "" };

describe("pages", () => {
  it("has nothing for a book without them", () => {
    expect(pages(none)).toEqual({ opening: [], intro: [], closing: [] });
    expect(pages({ ...none, dedication: " \n" }).opening).toEqual([]);
  });

  it("puts them in the order of a printed book, with headings only where they belong", () => {
    const all = { copyright: "c", dedication: "d", epigraph: "e", note: "n", thanks: "t", about: "a" };
    const { opening, intro, closing } = pages(all);
    expect(opening.map((p) => [p.kind, p.heading])).toEqual([["copyright", ""], ["dedication", ""], ["epigraph", ""]]);
    expect(intro.map((p) => [p.kind, p.heading])).toEqual([["note", "Author’s Note"]]);
    expect(closing.map((p) => [p.kind, p.heading])).toEqual([["thanks", "Acknowledgments"], ["about", "About the Author"]]);
  });
});

describe("copyrightText", () => {
  it("names the author and the year", () => {
    expect(copyrightText(" Ann Lee ", 2026)).toMatch(/^Copyright © 2026 Ann Lee\n\nAll rights reserved/);
    expect(copyrightText("", 2026)).toContain("Copyright © 2026 Author name");
  });
});
