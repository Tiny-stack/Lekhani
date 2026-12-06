// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { countWords } from "../session/words";
import { describe as describeFile, imageMarkdown } from "./images";
import { renderMarkdown } from "./render";

const render = (source: string) => renderMarkdown(source, (name) => `bookimg://${name}`);

describe("renderMarkdown", () => {
  it("renders Markdown", () => {
    expect(render("# Title\n\n*a* **b**")).toMatch(/<h1[^>]*>Title<\/h1>/);
  });

  it("removes anything that could run or restyle the app", () => {
    const html = render(
      '<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">\n\n<style>body{}</style>\n\n<a href="javascript:alert(1)">x</a>\n\n<p style="position:fixed" id="root">y</p>\n\n<form><input></form>',
    );
    expect(html).not.toMatch(/<script|onerror|<style|javascript:|style=|id=|<form|<input/);
  });

  it("marks stage directions only", () => {
    expect(render("*(That evening. A table.)*")).toContain('class="direction"');
    expect(render("*(one)* and *(two)*")).not.toContain("direction");
    expect(render("Plain (aside).")).not.toContain("direction");
  });
});

describe("source lines", () => {
  it("marks blocks, captioned images included", () => {
    const box = document.createElement("div");
    box.innerHTML = render('# A\n\n- one\n- two\n\n![x](images/a.png "t")');
    const lines = (selector: string) => box.querySelector<HTMLElement>(selector)!.dataset.line;
    expect([lines("h1"), lines("li + li"), lines("figure")]).toEqual(["0", "3", "5"]);
  });
});

describe("images", () => {
  it("shows a titled image from the book with its caption", () => {
    const line = imageMarkdown("sun.png", " A [bright] *sun* ", 'Fig 1: "Dawn"');
    const box = document.createElement("div");
    box.innerHTML = render(line);
    const image = box.querySelector("figure img")!;
    expect(image.getAttribute("src")).toBe("bookimg://sun.png");
    expect(image.getAttribute("alt")).toBe("A [bright] *sun*");
    expect(box.querySelector("figcaption")!.textContent).toBe('Fig 1: "Dawn"');
    expect(countWords(`Two words\n\n${line}`)).toBe(2);
  });

  it("adds no caption without a title or beside text", () => {
    expect(render(imageMarkdown("a.png", "x", ""))).not.toContain("figure");
    expect(render('See ![x](images/a.png "t") here')).not.toContain("figure");
  });

  it("only rewrites files directly in the images folder", () => {
    for (const src of ["images/../book.json", "images/%2e%2e%2fbook.json", "https://e.com/a.png", "%"]) {
      expect(render(`<img src="${src}" srcset="b.png 2x">`)).not.toMatch(/bookimg|srcset/);
    }
  });

  it("suggests a description from the file name", () => {
    expect(describeFile("solar_system-map.final.png")).toBe("solar system map.final");
  });
});

describe("links to notes", () => {
  const link = (source: string) => renderMarkdown(source, (n) => n, (title) => (title.toLowerCase() === "ann lee" ? "n1" : undefined));

  it("links a note, showing its title or other words", () => {
    expect(link("See [[Ann Lee]].")).toContain('<a href="#" class="note-link" data-note="n1">Ann Lee</a>');
    expect(link("[[ann lee|the captain]]")).toContain('data-note="n1">the captain</a>');
  });

  it("marks a link to nothing, and leaves other brackets alone", () => {
    expect(link("[[Nobody]]")).toContain('class="note-link missing"');
    expect(link("[[a [b]] and [c]")).not.toContain("note-link");
    expect(link("`[[Ann Lee]]`")).not.toContain("note-link");
    expect(link("[[<img src=x onerror=alert(1)>]]")).not.toContain("<img");
  });
});
