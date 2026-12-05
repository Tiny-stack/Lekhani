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

/** Markdown to HTML that is safe to put in the app's window. */
export function renderMarkdown(source: string): string {
  return DOMPurify.sanitize(md.render(source), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select"],
    FORBID_ATTR: ["style", "id", "name"],
  });
}
