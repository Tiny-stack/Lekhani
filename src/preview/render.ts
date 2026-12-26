import DOMPurify from "dompurify";
import MarkdownIt from "markdown-it";
import { parseTarget } from "./images";
import { mathPlugin, showMath } from "./math";

const md = new MarkdownIt({ html: true, linkify: false, typographer: false }).use(mathPlugin);
// "Typographer" would also turn (c) into ©; only the quotes are wanted, and the dashes and dots below.
md.disable("replacements");
md.core.ruler.after("smartquotes", "smart_dashes", (state) => {
  if (!state.md.options.typographer) return;
  for (const token of state.tokens) {
    for (const child of token.children ?? []) {
      if (child.type === "text") child.content = child.content.replace(/---/g, "—").replace(/--/g, "–").replace(/\.\.\./g, "…");
    }
  }
});

interface Env {
  /** The id of the note a link names, if there is one. */
  noteId?: (title: string) => string | undefined;
  /** Keep every line break typed, as verse and addresses need. */
  lines?: boolean;
}

md.renderer.rules.softbreak = (_tokens, _i, _options, env) => ((env as Env).lines ? "<br>\n" : "\n");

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


/**
 * Markdown to HTML that is safe to put in the app's window. `imageUrl` gives the
 * address of an image in the book. An image alone in its paragraph that has a
 * title is shown with the title as its caption, numbered "Figure 2.1" when `figures` is the
 * chapter's number. A width and position written after an image's name are applied.
 */
export function renderMarkdown(
  source: string,
  imageUrl: (name: string) => string,
  noteId?: (title: string) => string | undefined,
  figures?: number,
  lines?: boolean,
  smart?: boolean,
): string {
  md.set({ typographer: !!smart });
  const clean = DOMPurify.sanitize(md.render(source, { noteId, lines } satisfies Env), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select"],
    FORBID_ATTR: ["style", "id", "name", "srcset"], // our own style, set below, is only ever a number of percent
    RETURN_DOM_FRAGMENT: true,
  })!;
  // The fragment's own document is inert, so nothing loads while it is changed.
  const page = clean.ownerDocument!;
  const box = page.createElement("div");
  box.append(clean);
  let count = 0;
  for (const image of box.querySelectorAll("img")) {
    const target = parseTarget(image.getAttribute("src") ?? "");
    if (target) image.setAttribute("src", imageUrl(target.name));
    const paragraph = image.parentElement;
    const alone = paragraph?.tagName === "P" && paragraph.children.length === 1 && !paragraph.textContent?.trim();
    // Where the picture is placed: its own paragraph or figure, or else just the picture itself.
    let holder: HTMLElement = image;
    if (alone && image.title) {
      const figure = page.createElement("figure");
      const caption = page.createElement("figcaption");
      count++;
      caption.textContent = figures === undefined ? image.title : `Figure ${figures}.${count}: ${image.title}`;
      image.removeAttribute("title");
      figure.append(image, caption);
      Object.assign(figure.dataset, paragraph.dataset);
      paragraph.replaceWith(figure);
      holder = figure;
    } else if (alone) {
      holder = paragraph;
    }
    if (target && (target.width || target.align !== "center")) {
      holder.classList.add("placed", target.align);
      if (target.width) {
        holder.setAttribute("style", `width:${target.width}%`);
        if (holder !== image) holder.classList.add("sized");
      }
    }
  }
  showMath(box); // after sanitizing: what KaTeX writes is its own, and needs the styles the sanitizer removes
  return box.innerHTML;
}
