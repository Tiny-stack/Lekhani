//! "Live" writing: the Markdown signs are hidden on every line but the one being written,
//! and headings, quotes, bold, pictures, formulas and the rest are shown as they will look.
//! The text is never changed; this only decides what is drawn.

import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Extension, type Range, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import katex from "katex";
import { parseTarget } from "../preview/images";
import { renderMarkdown } from "../preview/render";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

class Bullet extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    return el("span", "cm-bullet", "•");
  }
}

class Rule extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    return el("span", "cm-rule");
  }
  ignoreEvent() {
    return false;
  }
}

/** A formula, drawn by KaTeX. One that cannot be read is shown as written. */
class Formula extends WidgetType {
  constructor(
    readonly tex: string,
    readonly display: boolean,
  ) {
    super();
  }
  eq(other: Formula) {
    return other.tex === this.tex && other.display === this.display;
  }
  toDOM() {
    const box = el(this.display ? "div" : "span", this.display ? "cm-math-block" : "cm-math");
    try {
      box.innerHTML = katex.renderToString(this.tex, { displayMode: this.display, throwOnError: true, output: "html", trust: false, strict: "ignore" });
    } catch {
      box.textContent = this.display ? `$$${this.tex}$$` : `$${this.tex}$`;
      box.classList.add("math-error");
    }
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

/** A table, drawn the way the preview and the printed book draw it. */
class Grid extends WidgetType {
  constructor(
    readonly source: string,
    readonly imageSrc: (name: string) => string | undefined,
  ) {
    super();
  }
  eq(o: Grid) {
    return o.source === this.source;
  }
  toDOM() {
    const box = el("div", "cm-table");
    box.innerHTML = renderMarkdown(this.source, (name) => this.imageSrc(name) ?? name);
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

class Picture extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly title: string,
    readonly width: number | undefined,
    readonly align: string,
  ) {
    super();
  }
  eq(o: Picture) {
    return o.src === this.src && o.alt === this.alt && o.title === this.title && o.width === this.width && o.align === this.align;
  }
  toDOM(view: EditorView) {
    const box = el("span", `cm-image ${this.align}`);
    const image = el("img", "");
    image.src = this.src;
    image.alt = this.alt;
    if (this.width) image.style.width = `${this.width}%`;
    // Once it has loaded the line is taller, and the editor must measure again.
    image.addEventListener("load", () => view.requestMeasure());
    box.append(image);
    if (this.title) box.append(el("span", "cm-caption", this.title));
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

const hide = Decoration.replace({});
const bullet = Decoration.replace({ widget: new Bullet() });
const rule = Decoration.replace({ widget: new Rule() });
const code = Decoration.mark({ class: "cm-code" });
const strike = Decoration.mark({ class: "cm-strike" });
const row = Decoration.line({ class: "cm-tablerow" });
const quote = Decoration.line({ class: "cm-quote" });
const block = Decoration.line({ class: "cm-codeblock" });
const fence = Decoration.line({ class: "cm-codeblock cm-fence" });
const heading = [1, 2, 3, 4, 5, 6].map((n) => Decoration.line({ class: `cm-h cm-h${n}` }));

/** More lines than this selected, and every sign is shown: select-all must not be slow. */
const MANY_LINES = 500;

interface Span {
  from: number;
  to: number;
  tex: string;
  display: boolean;
}

/** The formulas in a line of text: `$x^2$`, or `$$x^2$$` in the middle of a paragraph. The same rule as the preview's. */
export function formulasIn(text: string, offset = 0): Span[] {
  const found: Span[] = [];
  for (let pos = 0; pos < text.length; pos++) {
    if (text[pos] === "\\") {
      pos++;
      continue;
    }
    if (text[pos] !== "$") continue;
    const double = text[pos + 1] === "$";
    const open = double ? 2 : 1;
    if (!double && /\s/.test(text[pos + 1] ?? " ")) continue;
    for (let i = pos + open; i < text.length; i++) {
      if (text[i] === "\\") {
        i++;
        continue;
      }
      if (text[i] !== "$") continue;
      if (double ? text[i + 1] !== "$" : /\s/.test(text[i - 1])) continue;
      const tex = text.slice(pos + open, i);
      if (!tex.trim()) break;
      found.push({ from: offset + pos, to: offset + i + open, tex, display: double });
      pos = i + open - 1;
      break;
    }
  }
  return found;
}

/** Whether `pos` is inside code, where nothing is a formula or a sign. */
function inCode(state: EditorState, pos: number): boolean {
  for (let n = syntaxTree(state).resolveInner(pos, 1) as { name: string; parent: unknown } | null; n; n = n.parent as typeof n) {
    if (n.name === "FencedCode" || n.name === "CodeBlock" || n.name === "InlineCode" || n.name === "Table") return true;
  }
  return false;
}

/** The formulas that have lines of their own: `$$` alone on a line opens one that ends at the next `$$`. */
function blockFormulas(state: EditorState): Span[] {
  const { doc } = state;
  const found: Span[] = [];
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    const text = line.text.trimStart();
    if (!text.startsWith("$$") || line.text.length - text.length >= 4) continue;
    const close = text.indexOf("$$", 2);
    if (close >= 0) {
      const tex = text.slice(2, close);
      if (!text.slice(close + 2).trim() && tex.trim() && !inCode(state, line.from)) found.push({ from: line.from, to: line.to, tex, display: true });
      continue;
    }
    const parts = [text.slice(2)];
    for (let m = n + 1; m <= doc.lines; m++) {
      const next = doc.line(m).text;
      const at = next.indexOf("$$");
      if (at < 0) {
        parts.push(next);
        continue;
      }
      if (!next.slice(at + 2).trim()) {
        parts.push(next.slice(0, at));
        const tex = parts.join("\n");
        if (tex.trim() && !inCode(state, line.from)) found.push({ from: line.from, to: doc.line(m).to, tex, display: true });
        n = m;
      }
      break;
    }
  }
  return found;
}

const selectedLines = (state: EditorState) => {
  const active = new Set<number>();
  let all = false;
  for (const r of state.selection.ranges) {
    const first = state.doc.lineAt(r.from).number;
    const last = state.doc.lineAt(r.to).number;
    if (last - first > MANY_LINES) all = true;
    else for (let n = first; n <= last; n++) active.add(n);
  }
  return { active, all };
};

/** Formulas on lines of their own. They span lines, so they come from the state, not from the view. */
const blockMath = StateField.define<{ spans: Span[]; decorations: DecorationSet }>({
  create: (state) => blockMathOf(state),
  update(value, tr) {
    if (!tr.docChanged && !tr.selection && syntaxTree(tr.startState) === syntaxTree(tr.state)) return value;
    return blockMathOf(tr.state);
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decorations),
});

function blockMathOf(state: EditorState) {
  const spans = blockFormulas(state);
  const { active, all } = selectedLines(state);
  const ranges: Range<Decoration>[] = [];
  for (const s of spans) {
    const first = state.doc.lineAt(s.from).number;
    const last = state.doc.lineAt(s.to).number;
    let touched = all;
    for (let n = first; n <= last && !touched; n++) touched = active.has(n);
    if (!touched) ranges.push(Decoration.replace({ widget: new Formula(s.tex.trim(), true), block: true }).range(s.from, s.to));
  }
  return { spans, decorations: Decoration.set(ranges, true) };
}

/** Tables have lines of their own and span them, so they come from the state too. */
const blockTables = (imageSrc: (name: string) => string | undefined) =>
  StateField.define<DecorationSet>({
    create: (state) => tablesOf(state, imageSrc),
    update(value, tr) {
      if (!tr.docChanged && !tr.selection && syntaxTree(tr.startState) === syntaxTree(tr.state)) return value;
      return tablesOf(tr.state, imageSrc);
    },
    provide: (f) => EditorView.decorations.from(f),
  });

function tablesOf(state: EditorState, imageSrc: (name: string) => string | undefined): DecorationSet {
  const { active, all } = selectedLines(state);
  const ranges: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === "Table") {
        const first = state.doc.lineAt(node.from).number;
        const last = state.doc.lineAt(node.to).number;
        let touched = all;
        for (let n = first; n <= last && !touched; n++) touched = active.has(n);
        const from = state.doc.line(first).from;
        const to = state.doc.line(last).to;
        if (!touched) ranges.push(Decoration.replace({ widget: new Grid(state.sliceDoc(from, to), imageSrc), block: true }).range(from, to));
        return false;
      }
      // Paragraphs, headings and code hold no tables; do not walk through them.
      return !/^(Paragraph|ATXHeading\d|SetextHeading\d|FencedCode|CodeBlock|HTMLBlock)$/.test(node.name);
    },
  });
  return Decoration.set(ranges, true);
}

function build(view: EditorView, imageSrc: (name: string) => string | undefined, hasNote: (title: string) => boolean): DecorationSet {
  const { state } = view;
  const { doc } = state;
  const { active, all } = selectedLines(state);
  const shown = (pos: number) => all || active.has(doc.lineAt(pos).number);
  const out: Range<Decoration>[] = [];
  const maths: Span[] = [];
  const insideBlockMath = (pos: number) => state.field(blockMath).spans.some((s) => pos >= s.from && pos <= s.to);
  const inMath = (pos: number) => maths.some((m) => pos >= m.from && pos < m.to);
  /** Hides a sign, and the space after it if `space`, unless the cursor is on its line. */
  const conceal = (from: number, to: number, space = false) => {
    if (shown(from) || inMath(from)) return;
    if (space && doc.sliceString(to, to + 1) === " ") to++;
    if (to > from) out.push(hide.range(from, to));
  };

  for (const { from, to } of view.visibleRanges) {
    // The formulas in the lines in sight, before the signs, so that a `*` in a formula is left alone.
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
      const line = doc.line(n);
      if (!line.text.includes("$") || insideBlockMath(line.from) || inCode(state, line.from)) continue;
      for (const m of formulasIn(line.text, line.from)) {
        if (inCode(state, m.from)) continue;
        maths.push(m);
        if (!shown(m.from)) out.push(Decoration.replace({ widget: new Formula(m.tex, m.display) }).range(m.from, m.to));
      }
    }
    // [[A note]] and [[A note|the words shown]]: the brackets, and the name when words are given, go.
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
      const line = doc.line(n);
      if (!line.text.includes("[[") || insideBlockMath(line.from) || inCode(state, line.from)) continue;
      for (const m of line.text.matchAll(/\[\[([^[\]\n]{1,120}?)\]\]/g)) {
        const start = line.from + m.index;
        const end = start + m[0].length;
        if (inMath(start) || inCode(state, start)) continue;
        const bar = m[1].indexOf("|");
        const target = (bar < 0 ? m[1] : m[1].slice(0, bar)).trim();
        const shownFrom = start + 2 + (bar < 0 ? 0 : bar + 1);
        if (!target || shownFrom >= end - 2) continue;
        out.push(Decoration.mark({ class: hasNote(target) ? "cm-note-link" : "cm-note-link missing" }).range(shownFrom, end - 2));
        if (!shown(start)) {
          out.push(hide.range(start, shownFrom));
          out.push(hide.range(end - 2, end));
        }
      }
    }
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        const name = node.name;
        const parent = node.node.parent?.name ?? "";
        const level = /^ATXHeading([1-6])$/.exec(name);
        if (level) {
          out.push(heading[Number(level[1]) - 1].range(doc.lineAt(node.from).from));
        } else if (name === "Blockquote") {
          for (let n = doc.lineAt(node.from).number; n <= doc.lineAt(node.to).number; n++) out.push(quote.range(doc.line(n).from));
        } else if (name === "HeaderMark" && parent.startsWith("ATXHeading")) {
          conceal(node.from, node.to, true);
        } else if (name === "QuoteMark") {
          conceal(node.from, node.to, true);
        } else if (name === "EmphasisMark" || name === "StrikethroughMark" || (name === "CodeMark" && parent === "InlineCode")) {
          conceal(node.from, node.to);
        } else if (name === "InlineCode") {
          out.push(code.range(node.from, node.to));
        } else if (name === "Strikethrough") {
          out.push(strike.range(node.from, node.to));
        } else if (name === "Image") {
          const url = node.node.getChild("URL");
          const target = url && parseTarget(doc.sliceString(url.from, url.to));
          const src = target && imageSrc(target.name);
          if (src && !shown(node.from)) {
            const alt = doc.sliceString(node.from + 2, node.node.getChild("LinkMark", "]")?.from ?? node.from + 2);
            const titled = node.node.getChild("LinkTitle");
            const title = titled ? doc.sliceString(titled.from + 1, titled.to - 1) : "";
            out.push(Decoration.replace({ widget: new Picture(src, alt, title, target.width, target.align) }).range(node.from, node.to));
          }
          return false;
        } else if (name === "LinkMark" || name === "URL" || name === "LinkTitle") {
          // Only a link with an address is `[words](address)`; `[[a note]]` is left as written.
          if (parent === "Link" && node.node.parent!.getChild("URL")) conceal(node.from, node.to);
        } else if (name === "Table") {
          // Drawn as a grid by the state, or shown as typed while the cursor is in it.
          for (let n = doc.lineAt(node.from).number; n <= doc.lineAt(node.to).number; n++) out.push(row.range(doc.line(n).from));
          return false;
        } else if (name === "HorizontalRule") {
          if (!shown(node.from)) out.push(rule.range(node.from, node.to));
        } else if (name === "ListMark" && parent === "ListItem" && node.node.parent!.parent?.name === "BulletList" && !shown(node.from)) {
          out.push(bullet.range(node.from, node.to));
        } else if (name === "FencedCode") {
          // A block of code: its fences go away unless the cursor is anywhere in it.
          const first = doc.lineAt(node.from);
          const last = doc.lineAt(node.to);
          const marks = node.node.getChildren("CodeMark");
          const closed = marks.length > 1;
          let inside = all;
          for (let n = first.number; n <= last.number && !inside; n++) inside = active.has(n);
          for (let n = first.number; n <= last.number; n++) {
            const line = doc.line(n);
            const isFence = n === first.number || (closed && n === last.number);
            out.push((isFence && !inside ? fence : block).range(line.from));
            if (isFence && !inside && line.to > line.from) out.push(hide.range(line.from, line.to));
          }
          return false;
        }
      },
    });
  }
  return Decoration.set(out, true);
}

/** The pictures' addresses come from the book, so they are asked for when needed. */
function plugin(imageSrc: (name: string) => string | undefined, hasNote: (title: string) => boolean) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view, imageSrc, hasNote);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged || update.selectionSet || syntaxTree(update.startState) !== syntaxTree(update.state)) {
          this.decorations = build(update.view, imageSrc, hasNote);
        }
      }
    },
    { decorations: (p) => p.decorations },
  );
}

/** The extension, or nothing when live writing is off. */
export const live = (on: boolean, imageSrc: (name: string) => string | undefined = () => undefined, hasNote: (title: string) => boolean = () => true): Extension =>
  on ? [blockMath, blockTables(imageSrc), plugin(imageSrc, hasNote)] : [];

