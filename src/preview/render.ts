import DOMPurify from "dompurify";
import MarkdownIt from "markdown-it";

const md = new MarkdownIt({ html: true, linkify: false, typographer: false });

// A paragraph that is wholly "*(…)*" is set apart as a stage direction.
md.core.ruler.push("direction", (state) => {
  state.tokens.forEach((token, i) => {
    const inline = state.tokens[i + 1];
    if (token.type !== "paragraph_open" || !inline?.children) return;
    const parts = inline.children.filter((c) => c.type !== "text" || c.content !== "");
    const wrapped = parts[0]?.type === "em_open" && parts.at(-1)?.type === "em_close";
    const only = parts.filter((c) => c.type === "em_open").length === 1;
    if (wrapped && only && /^\*\(.*\)\*$/s.test(inline.content.trim())) token.attrJoin("class", "direction");
  });
});

// Notes which source lines each block came from, so the preview can follow the editor.
md.core.ruler.push("source_lines", (state) => {
  for (const token of state.tokens) {
    if (!token.map || token.nesting < 0 || token.type === "inline") continue;
    token.attrSet("data-line", String(token.map[0]));
    token.attrSet("data-end", String(token.map[1]));
  }
});

/** The name of an image in the book's `images` folder, if `src` points to one. */
function bookImage(src: string): string | null {
  try {
    return /^images\/([^/\\]+)$/.exec(decodeURIComponent(src))?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * Markdown to HTML that is safe to put in the app's window. `imageUrl` gives the
 * address of an image in the book. An image alone in its paragraph that has a
 * title is shown with the title as its caption.
 */
export function renderMarkdown(source: string, imageUrl: (name: string) => string): string {
  const clean = DOMPurify.sanitize(md.render(source), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select"],
    FORBID_ATTR: ["style", "id", "name", "srcset"],
    RETURN_DOM_FRAGMENT: true,
  })!;
  // The fragment's own document is inert, so nothing loads while it is changed.
  const page = clean.ownerDocument!;
  const box = page.createElement("div");
  box.append(clean);
  for (const image of box.querySelectorAll("img")) {
    const name = bookImage(image.getAttribute("src") ?? "");
    if (name) image.setAttribute("src", imageUrl(name));
    const paragraph = image.parentElement;
    const alone = paragraph?.tagName === "P" && paragraph.children.length === 1 && !paragraph.textContent?.trim();
    if (!alone || !image.title) continue;
    const figure = page.createElement("figure");
    const caption = page.createElement("figcaption");
    caption.textContent = image.title;
    image.removeAttribute("title");
    figure.append(image, caption);
    Object.assign(figure.dataset, paragraph.dataset);
    paragraph.replaceWith(figure);
  }
  return box.innerHTML;
}
