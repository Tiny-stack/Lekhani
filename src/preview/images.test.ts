import { describe, expect, it } from "vitest";
import { imageMarkdown, optionsText, parseTarget, pastedFileLines, placementOf, withPlacement } from "./images";

describe("image placement", () => {
  it("reads and writes the options after a name", () => {
    expect(parseTarget("images/a.png#w=50&a=right")).toEqual({ name: "a.png", width: 50, align: "right" });
    expect(parseTarget("images/my%20pic.png")).toEqual({ name: "my pic.png", align: "center" });
    expect(parseTarget("images/a.png#w=5&a=up")).toEqual({ name: "a.png", align: "center" });
    expect(parseTarget("images/../a.png")).toBeNull();
    expect(parseTarget("https://e.com/a.png")).toBeNull();
    expect(optionsText({ width: 50, align: "left" })).toBe("#w=50&a=left");
    expect(optionsText({ width: 100, align: "center" })).toBe("");
    expect(imageMarkdown("a.png", "A pic", "Cap", { width: 75, align: "right" })).toBe('![A pic](images/a.png#w=75&a=right "Cap")');
    expect(imageMarkdown("a.png", "A pic", "")).toBe("![A pic](images/a.png)");
  });

  it("changes the placement of an image already written", () => {
    const md = '![A pic](images/a.png#w=50 "Cap")';
    expect(placementOf(md)).toEqual({ width: 50, align: "center" });
    expect(withPlacement(md, { width: 25, align: "left" })).toBe('![A pic](images/a.png#w=25&a=left "Cap")');
    expect(withPlacement(md, { align: "center" })).toBe('![A pic](images/a.png "Cap")');
    expect(withPlacement("![x](https://e.com/a.png)", { align: "left" })).toBeNull();
  });
});

describe("pasted file names", () => {
  it("accepts only text that is nothing but picture files", () => {
    expect(pastedFileLines("file:///home/a/my%20pic.PNG\r\nfile:///home/a/b.jpg\n")).toEqual(["file:///home/a/my%20pic.PNG", "file:///home/a/b.jpg"]);
    expect(pastedFileLines("# comment\n/home/a/b.webp")).toEqual(["/home/a/b.webp"]);
    expect(pastedFileLines("C:\\Users\\a\\b.gif")).toEqual(["C:\\Users\\a\\b.gif"]);
    for (const text of ["Hello world", "/home/a/notes.txt", "see /home/a/b.png for it", "relative/b.png", "/home/a/b.png\nand words", ""]) {
      expect(pastedFileLines(text)).toBeNull();
    }
  });
});
