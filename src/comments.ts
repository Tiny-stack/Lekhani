import type { Comment } from "./store/BookStore";

export interface Place {
  from: number;
  to: number;
}

const shared = (a: string, b: string) => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
};

const reverse = (s: string) => [...s].reverse().join("");

/**
 * Where a comment's words are now, or null if they have been changed or removed. When the words
 * appear more than once, the place whose surrounding text matches best is chosen.
 */
export function locate(text: string, c: Pick<Comment, "quote" | "before" | "after">): Place | null {
  if (!c.quote) return null;
  const places: number[] = [];
  for (let i = text.indexOf(c.quote); i >= 0; i = text.indexOf(c.quote, i + 1)) places.push(i);
  if (!places.length) return null;
  let best = places[0];
  if (places.length > 1) {
    let top = -1;
    const before = reverse(c.before);
    for (const i of places) {
      const score = shared(reverse(text.slice(Math.max(0, i - c.before.length), i)), before) + shared(text.slice(i + c.quote.length, i + c.quote.length + c.after.length), c.after);
      if (score > top) [best, top] = [i, score];
    }
  }
  return { from: best, to: best + c.quote.length };
}

/** What a comment needs to remember about a selection: the words (trimmed) and the text around them. */
export function anchorOf(doc: string, from: number, to: number) {
  const raw = doc.slice(from, to);
  const quote = raw.trim();
  const start = from + (raw.length - raw.trimStart().length);
  return {
    quote,
    before: doc.slice(Math.max(0, start - 80), start),
    after: doc.slice(start + quote.length, start + quote.length + 80),
  };
}
