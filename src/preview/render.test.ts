// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./render";

describe("renderMarkdown", () => {
  it("renders Markdown", () => {
    expect(renderMarkdown("# Title\n\n*a* **b**")).toContain("<h1>Title</h1>");
  });

  it("removes anything that could run or restyle the app", () => {
    const html = renderMarkdown(
      '<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">\n\n<style>body{}</style>\n\n<a href="javascript:alert(1)">x</a>\n\n<p style="position:fixed" id="root">y</p>\n\n<form><input></form>',
    );
    expect(html).not.toMatch(/<script|onerror|<style|javascript:|style=|id=|<form|<input/);
  });

  it("marks stage directions only", () => {
    expect(renderMarkdown("*(That evening. A table.)*")).toContain('class="direction"');
    expect(renderMarkdown("*(one)* and *(two)*")).not.toContain("direction");
    expect(renderMarkdown("Plain (aside).")).not.toContain("direction");
  });
});
