/** Markdown formatting as plain functions: text and a selection in, one edit and a new selection out. */

export interface Edit {
  from: number;
  to: number;
  insert: string;
  /** The selection after the edit, in the new text. */
  anchor: number;
  head: number;
}

const WORD = /[\p{L}\p{N}'’_-]/u;

/** Puts `mark` round the selection (or the word at the cursor), or takes it off if it is already there. */
export function wrap(doc: string, from: number, to: number, mark: string): Edit {
  if (from === to) {
    // A cursor inside a word formats the word; elsewhere it opens an empty pair to type into.
    let a = from;
    let b = to;
    while (a > 0 && WORD.test(doc[a - 1])) a--;
    while (b < doc.length && WORD.test(doc[b])) b++;
    if (a === b) return { from, to, insert: mark + mark, anchor: from + mark.length, head: from + mark.length };
    from = a;
    to = b;
  }
  const text = doc.slice(from, to);
  // Stars before and after: one is italic, two bold, three both. Other marks are matched as written.
  const stars = mark.startsWith("*");
  const run = (at: number, step: number) => {
    let n = 0;
    while (doc[at + step * n - (step < 0 ? 1 : 0)] === "*") n++;
    return n;
  };
  const near = Math.min(run(from, -1), run(to, 1));
  const around = stars ? (mark === "*" ? near % 2 === 1 : near >= 2) : doc.slice(from - mark.length, from) === mark && doc.slice(to, to + mark.length) === mark;
  if (around) return { from: from - mark.length, to: to + mark.length, insert: text, anchor: from - mark.length, head: from - mark.length + text.length };
  const inside = Math.min(text.length - text.replace(/^\*+/, "").length, text.length - text.replace(/\*+$/, "").length);
  if (stars ? (mark === "*" ? inside % 2 === 1 : inside >= 2) && text.length > inside * 2 : text.length > mark.length * 2 && text.startsWith(mark) && text.endsWith(mark)) {
    const inner = text.slice(mark.length, -mark.length);
    return { from, to, insert: inner, anchor: from, head: from + inner.length };
  }
  return { from, to, insert: mark + text + mark, anchor: from + mark.length, head: from + mark.length + text.length };
}

export type LineStyle = "heading" | "quote" | "bullet" | "number";

const PREFIX: Record<LineStyle, RegExp> = {
  heading: /^#{1,6} /,
  quote: /^> ?/,
  bullet: /^[-*+] /,
  number: /^\d+[.)] /,
};
const ANY_LIST = /^(?:[-*+] |\d+[.)] |> ?)/;

/** Starts each line of the selection with a heading, quote, bullet or number, or takes that off if all have it. */
export function lines(doc: string, from: number, to: number, style: LineStyle): Edit {
  const start = doc.lastIndexOf("\n", from - 1) + 1;
  const stop = doc.indexOf("\n", Math.max(to, from)) < 0 ? doc.length : doc.indexOf("\n", Math.max(to, from));
  const rows = doc.slice(start, stop).split("\n");
  const filled = rows.filter((r) => r.trim());
  const marked = filled.length > 0 && filled.every((r) => PREFIX[style].test(r));
  let n = 0;
  const out = rows.map((row) => {
    if (!row.trim()) return row;
    if (style === "heading") {
      const level = /^(#{1,6}) /.exec(row)?.[1].length ?? 0;
      // One press adds a heading, the next makes it a smaller one, and the last takes it off.
      const bare = row.replace(PREFIX.heading, "");
      return level === 0 ? `## ${bare}` : level < 3 ? `${"#".repeat(level + 1)} ${bare}` : bare;
    }
    const bare = row.replace(marked ? PREFIX[style] : ANY_LIST, "");
    if (marked) return bare;
    return style === "quote" ? `> ${bare}` : style === "bullet" ? `- ${bare}` : `${++n}. ${bare}`;
  });
  const insert = out.join("\n");
  return { from: start, to: stop, insert, anchor: start, head: start + insert.length };
}

/** `[words](https://)` with the web address selected, ready to be typed over. */
export function link(doc: string, from: number, to: number): Edit {
  const text = doc.slice(from, to) || "words";
  const url = "https://";
  const insert = `[${text}](${url})`;
  const urlStart = from + text.length + 3;
  return { from, to, insert, anchor: urlStart, head: urlStart + url.length };
}
