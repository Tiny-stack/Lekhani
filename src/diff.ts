/** Compares two versions of a chapter line by line, then word by word inside changed lines. */

export interface Piece {
  text: string;
  changed: boolean;
}

export interface Row {
  kind: "same" | "changed" | "removed" | "added";
  /** Null where this side has no line. */
  left: Piece[] | null;
  right: Piece[] | null;
}

/** Above this many cells a comparison would be slow; the part is shown as wholly changed. */
const LIMIT = 4_000_000;

type Op = [kind: "keep" | "drop" | "add", a: number, b: number];

/** The longest common subsequence of two lists, as a walk through both. */
function walk<T>(a: T[], b: T[]): Op[] | null {
  const n = a.length;
  const m = b.length;
  if ((n + 1) * (m + 1) > LIMIT) return null;
  const w = m + 1;
  const table = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * w + j] = a[i] === b[j] ? table[(i + 1) * w + j + 1] + 1 : Math.max(table[(i + 1) * w + j], table[i * w + j + 1]);
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) ops.push(["keep", i++, j++]);
    else if (table[(i + 1) * w + j] >= table[i * w + j + 1]) ops.push(["drop", i++, j]);
    else ops.push(["add", i, j++]);
  }
  while (i < n) ops.push(["drop", i++, j]);
  while (j < m) ops.push(["add", i, j++]);
  return ops;
}

/** Like `walk`, but common beginnings and ends are skipped first, which is most of any real edit. */
function compare<T>(a: T[], b: T[]): Op[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const middle = walk(a.slice(start, a.length - end), b.slice(start, b.length - end));
  const ops: Op[] = [];
  for (let i = 0; i < start; i++) ops.push(["keep", i, i]);
  if (middle) {
    for (const [kind, i, j] of middle) ops.push([kind, i + start, j + start]);
  } else {
    for (let i = start; i < a.length - end; i++) ops.push(["drop", i, start]);
    for (let j = start; j < b.length - end; j++) ops.push(["add", a.length - end, j]);
  }
  for (let k = end; k > 0; k--) ops.push(["keep", a.length - k, b.length - k]);
  return ops;
}

const WORDS = /\p{L}[\p{L}\p{N}'’]*|\p{N}+|\s+|./gsu;

/** One changed line in two, with the words that differ marked. */
function words(left: string, right: string): [Piece[], Piece[]] {
  const a = left.match(WORDS) ?? [];
  const b = right.match(WORDS) ?? [];
  const ops = compare(a, b);
  const l: Piece[] = [];
  const r: Piece[] = [];
  const push = (side: Piece[], text: string, changed: boolean) => {
    const last = side[side.length - 1];
    if (last && last.changed === changed) last.text += text;
    else side.push({ text, changed });
  };
  for (const [kind, i, j] of ops) {
    if (kind === "keep") {
      push(l, a[i], false);
      push(r, b[j], false);
    } else if (kind === "drop") push(l, a[i], true);
    else push(r, b[j], true);
  }
  return [l, r];
}

export function diffLines(before: string, after: string): Row[] {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  const rows: Row[] = [];
  let dropped: string[] = [];
  let added: string[] = [];
  const flush = () => {
    const pairs = Math.min(dropped.length, added.length);
    for (let k = 0; k < pairs; k++) {
      const [left, right] = words(dropped[k], added[k]);
      rows.push({ kind: "changed", left, right });
    }
    for (const line of dropped.slice(pairs)) rows.push({ kind: "removed", left: [{ text: line, changed: true }], right: null });
    for (const line of added.slice(pairs)) rows.push({ kind: "added", left: null, right: [{ text: line, changed: true }] });
    dropped = [];
    added = [];
  };
  for (const [kind, i, j] of compare(a, b)) {
    if (kind === "drop") dropped.push(a[i]);
    else if (kind === "add") added.push(b[j]);
    else {
      flush();
      rows.push({ kind: "same", left: [{ text: a[i], changed: false }], right: [{ text: b[j], changed: false }] });
    }
  }
  flush();
  return rows;
}

export type Shown = Row | { kind: "gap"; hidden: number };

/** Hides long runs of unchanged lines, keeping `context` lines beside each change. */
export function collapse(rows: Row[], context = 2): Shown[] {
  const keep = rows.map((r) => r.kind !== "same");
  const near = rows.map((_, i) => keep.slice(Math.max(0, i - context), i + context + 1).some(Boolean));
  const out: Shown[] = [];
  let hidden = 0;
  rows.forEach((row, i) => {
    if (near[i]) {
      if (hidden) out.push({ kind: "gap", hidden });
      hidden = 0;
      out.push(row);
    } else hidden++;
  });
  if (hidden) out.push({ kind: "gap", hidden });
  return out;
}
