import katex from "katex";
import MarkdownIt from "markdown-it";

// Formulas: $x^2$ in a line, $$ ... $$ on its own. The rules match the Rust side (pulldown-cmark),
// so a formula in the preview is a formula in the EPUB: after the opening "$" there is no white
// space, and before the closing "$" there is none. "It costs $5 and $10" is not a formula.

/** Puts a formula's source in a placeholder; `showMath` draws it once the page is sanitized. */
function placeholder(tex: string, display: boolean): string {
  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return `<span class="math-src${display ? " display" : ""}" data-tex="${escape(tex)}"></span>`;
}

export function mathPlugin(md: InstanceType<typeof MarkdownIt>): void {
  // $$ alone on a line opens a block that ends at the next line holding $$.
  md.block.ruler.before("fence", "math_block", (state, start, end, silent) => {
    const from = state.bMarks[start] + state.tShift[start];
    const first = state.src.slice(from, state.eMarks[start]);
    if (state.sCount[start] - state.blkIndent >= 4 || !first.startsWith("$$")) return false;
    let tex: string;
    let last = start;
    const close = first.indexOf("$$", 2);
    if (close >= 0) {
      if (first.slice(close + 2).trim()) return false; // text follows: a formula inside a paragraph
      tex = first.slice(2, close);
    } else {
      const lines = [first.slice(2)];
      let found = false;
      for (last = start + 1; last < end; last++) {
        const line = state.src.slice(state.bMarks[last] + state.tShift[last], state.eMarks[last]);
        const at = line.indexOf("$$");
        if (at >= 0) {
          if (line.slice(at + 2).trim()) return false;
          lines.push(line.slice(0, at));
          found = true;
          break;
        }
        lines.push(line);
      }
      if (!found) return false;
      tex = lines.join("\n");
    }
    if (!tex.trim()) return false;
    if (silent) return true;
    const token = state.push("math_block", "", 0);
    token.content = tex.trim();
    token.map = [start, last + 1];
    state.line = last + 1;
    return true;
  });

  md.inline.ruler.before("escape", "math_inline", (state, silent) => {
    const { src, pos } = state;
    if (src.charCodeAt(pos) !== 0x24) return false;
    const double = src.charCodeAt(pos + 1) === 0x24;
    const open = double ? 2 : 1;
    if (!double && /\s/.test(src[pos + 1] ?? " ")) return false;
    // The closing mark: the first one not escaped, and for "$" not after white space.
    for (let i = pos + open; i < src.length; i++) {
      if (src[i] === "\\") {
        i++;
        continue;
      }
      if (src[i] !== "$") continue;
      if (double ? src[i + 1] !== "$" : /\s/.test(src[i - 1])) continue;
      const tex = src.slice(pos + open, i);
      if (!tex.trim() || (!double && tex.includes("\n\n"))) return false;
      if (!silent) {
        const token = state.push("math_inline", "", 0);
        token.content = tex;
        token.meta = { display: double };
      }
      state.pos = i + open;
      return true;
    }
    return false;
  });

  md.renderer.rules.math_block = (tokens, i) => {
    const [from, to] = tokens[i].map ?? [0, 0];
    return `<div class="math-block" data-line="${from}" data-end="${to}">${placeholder(tokens[i].content, true)}</div>\n`;
  };
  md.renderer.rules.math_inline = (tokens, i) => placeholder(tokens[i].content, !!tokens[i].meta?.display);
}

/** Draws every formula placeholder in `root`. A formula that cannot be read is shown as written. */
export function showMath(root: ParentNode): void {
  for (const span of root.querySelectorAll<HTMLElement>("span.math-src")) {
    const tex = span.dataset.tex ?? "";
    const display = span.classList.contains("display");
    try {
      span.innerHTML = katex.renderToString(tex, { displayMode: display, throwOnError: true, output: "htmlAndMathml", trust: false, strict: "ignore" });
      span.removeAttribute("data-tex");
      span.classList.remove("math-src");
      span.classList.add("math");
    } catch {
      span.textContent = display ? `$$${tex}$$` : `$${tex}$`;
      span.classList.add("math-error");
    }
  }
}
