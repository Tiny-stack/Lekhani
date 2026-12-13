//! Turns Markdown into the sentences to be read, remembering where each one is in the source so the
//! one being read can be highlighted.

export interface Sentence {
  /** What is spoken: no Markdown marks, white space collapsed. */
  text: string;
  /** Where it is in the source: from the first character to just after the last. */
  from: number;
  to: number;
}

export interface Chunk {
  text: string;
  /** The index of the sentence this piece belongs to. */
  unit: number;
}

/** A piece sent to the server is at most this long. */
export const LIMIT = 300;

interface Plain {
  text: string;
  /** For each character of `text`, its index in the source line. */
  at: number[];
}

const SKIPPED_LINE = [
  /^\s*!\[[^\]]*\]\([^)]*\)\s*$/, // an image
  /^\s*([-*_])(\s*\1){2,}\s*$/, // a scene break or rule
  /^\s*[-:| ]+\s*$/, // the line under a table's header
];

/** A line with its Markdown marks taken out. Null if the line is not to be read. */
export function plainLine(line: string): Plain | null {
  if (SKIPPED_LINE.some((r) => r.test(line))) return null;
  const gone = new Array<boolean>(line.length).fill(false);
  const drop = (from: number, to: number) => gone.fill(true, from, to);
  const lead = /^(\s{0,3}(#{1,6}\s+|>\s?))+|^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/.exec(line);
  if (lead) drop(0, lead[0].length);
  for (const m of line.matchAll(/!\[[^\]]*\]\([^)]*\)/g)) drop(m.index, m.index + m[0].length);
  // Formulas are not read out: $$ ... $$, and $ ... $ with no space inside its marks.
  for (const m of line.matchAll(/\$\$.+?\$\$|(?<![\\$])\$(?=\S)(?:\\.|[^$\\])*?(?<=\S)\$(?!\$)/g)) drop(m.index, m.index + m[0].length);
  for (const m of line.matchAll(/<\/?[A-Za-z][^>]*>/g)) drop(m.index, m.index + m[0].length);
  for (const m of line.matchAll(/\[\[([^[\]\n]{1,120}?)\]\]/g)) {
    const bar = m[1].indexOf("|");
    drop(m.index, m.index + (bar < 0 ? 2 : 3 + bar)); // "[[" or "[[Title|"
    drop(m.index + m[0].length - 2, m.index + m[0].length);
  }
  for (const m of line.matchAll(/\[([^\]]*)\]\(([^)]*)\)/g)) {
    drop(m.index, m.index + 1);
    drop(m.index + 1 + m[1].length, m.index + m[0].length);
  }
  const word = /[\p{L}\p{N}]/u;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "*" || c === "`" || (c === "~" && line[i + 1] === "~") || (c === "~" && line[i - 1] === "~")) drop(i, i + 1);
    // An underscore inside a word (snake_case) is not emphasis.
    else if (c === "_" && !(word.test(line[i - 1] ?? "") && word.test(line[i + 1] ?? ""))) drop(i, i + 1);
  }
  let text = "";
  const at: number[] = [];
  for (let i = 0; i < line.length; i++) {
    if (!gone[i]) {
      text += line[i];
      at.push(i);
    }
  }
  return text.trim() ? { text, at } : null;
}

// These end in a full stop that does not end the sentence.
const ABBREVIATION = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|Inc|Ltd|Co|Fig|No|e\.g|i\.e)|\b\p{Lu})\.$/u;

function segments(text: string): { index: number; segment: string }[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    return [...new Intl.Segmenter(undefined, { granularity: "sentence" }).segment(text)];
  }
  return [...text.matchAll(/[^.!?…]+(?:[.!?…]+["'”’)\]]*\s*|$)/g)].map((m) => ({ index: m.index, segment: m[0] }));
}

/** The sentences of `source`, in order. Positions are counted from `base` as the start of the source. */
export function sentences(source: string, base = 0): Sentence[] {
  const found: Sentence[] = [];
  let offset = 0;
  let fenced = false;
  let mathOpen = false;
  for (const raw of source.split("\n")) {
    const lineStart = offset;
    offset += raw.length + 1;
    const line = raw.replace(/\r$/, "");
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    // A formula over several lines: from a line that opens $$ to the one that closes it.
    if (mathOpen || /^\s*\$\$(?!.*\$\$)/.test(line)) {
      mathOpen = !(mathOpen && line.includes("$$"));
      continue;
    }
    const plain = plainLine(line);
    if (!plain) continue;
    let carried = null as { start: number; end: number } | null;
    const add = (start: number, end: number) => {
      // `start` and `end` count characters of plain.text; trim the white space around them.
      const piece = plain.text.slice(start, end);
      const lead = piece.length - piece.trimStart().length;
      const trimmed = piece.trim();
      if (!/[\p{L}\p{N}]/u.test(trimmed)) return; // nothing to say
      const first = start + lead;
      const last = first + trimmed.length - 1;
      found.push({
        text: trimmed.replace(/\s+/g, " "),
        from: base + lineStart + plain.at[first],
        to: base + lineStart + plain.at[last] + 1,
      });
    };
    for (const { index, segment } of segments(plain.text)) {
      const start: number = carried?.start ?? index;
      const end = index + segment.length;
      const so_far = plain.text.slice(start, end).trim();
      if (ABBREVIATION.test(so_far)) {
        carried = { start, end };
      } else {
        carried = null;
        add(start, end);
      }
    }
    if (carried) add(carried.start, carried.end);
  }
  return found;
}

/** Cuts a sentence that is too long for one request, at punctuation if it can, else at a space. */
export function splitLong(sentence: string, limit = LIMIT): string[] {
  const parts: string[] = [];
  let rest = sentence;
  while (rest.length > limit) {
    const head = rest.slice(0, limit + 1);
    let cut = Math.max(...[", ", "; ", ": "].map((mark) => head.lastIndexOf(mark) + 1));
    if (cut < limit / 3) cut = head.lastIndexOf(" ");
    if (cut <= 0) cut = limit;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export function chunks(list: Sentence[]): Chunk[] {
  return list.flatMap((s, unit) => splitLong(s.text).map((text) => ({ text, unit })));
}
