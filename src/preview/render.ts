import DOMPurify from "dompurify";
import MarkdownIt from "markdown-it";

const md = new MarkdownIt({ html: true, linkify: false, typographer: false });

interface Env {
  /** The id of the note a link names, if there is one. */
  noteId?: (title: string) => string | undefined;
}

// [[Note]] or [[Note|words to show]]: a link to a note. The same rule as the Rust side.
md.inline.ruler.before("link", "note_link", (state, silent) => {
  const { src, pos } = state;
  if (src.charCodeAt(pos) !== 0x5b || src.charCodeAt(pos + 1) !== 0x5b) return false;
  const end = src.indexOf("]]", pos + 2);
  if (end < 0 || end - pos > 122 || src.slice(pos, end).includes("\n")) return false;
  const inner = src.slice(pos + 2, end);
  if (/[[\]]/.test(inner)) return false;
  const bar = inner.indexOf("|");
  const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
  if (!target) return false;
  if (!silent) {
    const token = state.push("note_link", "", 0);
    token.content = (bar < 0 ? "" : inner.slice(bar + 1).trim()) || target;
    token.meta = { id: (state.env as Env).noteId?.(target), target };
  }
  state.pos = end + 2;
  return true;
});

md.renderer.rules.note_link = (tokens, i) => {
  const { content } = tokens[i];
  const { id, target } = tokens[i].meta as { id?: string; target: string };
  const text = md.utils.escapeHtml(content);
  return id
    ? `<a href="#" class="note-link" data-note="${md.utils.escapeHtml(id)}">${text}</a>`
    : `<span class="note-link missing" title="${md.utils.escapeHtml(`There is no note called ${target}`)}">${text}</span>`;
};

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
export function renderMarkdown(
  source: string,
  imageUrl: (name: string) => string,
  noteId?: (title: string) => string | undefined,
): string {
  const clean = DOMPurify.sanitize(md.render(source, { noteId } satisfies Env), {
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
