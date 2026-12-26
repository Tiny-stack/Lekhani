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

describe("placed and numbered pictures", () => {
  const out = (source: string, figures?: number) => renderMarkdown(source, (n) => `bookimg://${n}`, undefined, figures);

  it("applies a width and position, and keeps them out of the address", () => {
    const html = out('![a](images/a.png#w=50&a=right "Cap")');
    expect(html).toMatch(/<figure[^>]*class="placed right sized"/);
    expect(html).toContain('style="width:50%"');
    expect(html).toContain('src="bookimg://a.png"');
    expect(out("![a](images/a.png#a=left)")).toMatch(/<p[^>]*class="placed left"/);
    expect(out("text ![a](images/a.png#w=30) more")).toContain('<img src="bookimg://a.png" alt="a" class="placed center" style="width:30%">');
    // Plain pictures are left as they were, and silly values do nothing.
    expect(out("![a](images/a.png)")).not.toContain("placed");
    expect(out("![a](images/a.png#w=5&a=up)")).not.toContain("placed");
  });

  it("numbers captions within the chapter, only when asked", () => {
    const source = '![a](images/a.png "One")\n\n![b](images/b.png)\n\n![c](images/c.png "Two")';
    expect(out(source)).toContain("<figcaption>One</figcaption>");
    const numbered = out(source, 4);
    expect(numbered).toContain("<figcaption>Figure 4.1: One</figcaption>");
    expect(numbered).toContain("<figcaption>Figure 4.2: Two</figcaption>");
  });
});

describe("formulas", () => {
  const html = (text: string) => renderMarkdown(text, (n) => n);

  it("draws a formula alone, written with $$, and keeps its source line", () => {
    const out = html("Before.\n\n$$\\text{For any path: } \\quad c^2\\,dt^2 - dx^2 = 0$$\n\nAfter.");
    expect(out).toContain("katex-display");
    expect(out).toContain('<div class="math-block" data-line="2" data-end="3">');
    expect(out).not.toContain("$$");
    expect(out).toContain("<p");
  });

  it("draws a formula that runs over several lines", () => {
    const out = html("$$\nx^2 +\ny^2 = z^2\n$$\n");
    expect(out).toContain("katex-display");
    expect(out).toContain('data-line="0" data-end="4"');
  });

  it("draws a formula in a line, and $$ in the middle of a paragraph", () => {
    const out = html("Mass is $E = mc^2$ and so $$a^2$$ too.");
    expect(out.match(/class="katex"/g)).toHaveLength(2);
    expect(out).toContain("Mass is ");
  });

  it("leaves money and escaped dollar signs alone", () => {
    expect(html("It costs $5 and $10, or \\$x\\$.")).toBe("<p data-line=\"0\" data-end=\"1\">It costs $5 and $10, or $x$.</p>\n");
    expect(html("Just a lone $ here.")).not.toContain("katex");
    expect(html("`$x$` in code")).toContain("<code>$x$</code>");
  });

  it("shows a formula that cannot be read as written, and cannot run anything", () => {
    const bad = html("$\\frac{1$ and $\\badcommand$");
    expect(bad).toContain("math-error");
    expect(bad).toContain("$\\badcommand$");
    const sneaky = html('$\\href{javascript:alert(1)}{x}$ $\\includegraphics{a.png}$ <script>alert(1)</script>');
    expect(sneaky).not.toMatch(/<script|<a |href=|<img/);
  });
});

it("keeps every line only when asked to", () => {
  const render = (lines?: boolean) => renderMarkdown("One\ntwo", (n) => n, undefined, undefined, lines);
  expect(render(true)).toContain("<br>");
  expect(render()).not.toContain("<br>");
});

it("sets curly quotes and dashes only when asked, and leaves code alone", () => {
  const text = "He said \"hi\" -- it's 'fine'... and --- `\"code\"` (c)";
  const plain = renderMarkdown(text, (n) => n);
  expect(plain).toContain("\"hi\" -- it's");
  expect(plain).not.toContain("“");
  const smart = renderMarkdown(text, (n) => n, undefined, undefined, false, true);
  expect(smart).toContain("“hi” – it’s ‘fine’… and —");
  expect(smart).toContain("<code>\"code\"</code>");
  expect(smart).toContain("(c)"); // not turned into ©
  // The setting does not stay on for the next page.
  expect(renderMarkdown("\"x\"", (n) => n)).toContain("\"x\"");
});
