/** Parts are headings between chapters. These helpers lay the book out as one flat list. */
import type { ChapterMeta, PartMeta } from "./store/BookStore";

export type Item =
  | { kind: "part"; part: PartMeta; number: number }
  | { kind: "chapter"; chapter: ChapterMeta };

export const itemId = (item: Item) => (item.kind === "part" ? item.part.id : item.chapter.id);

export function roman(n: number): string {
  const table: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let out = "";
  for (const [value, letters] of table) {
    while (n >= value) {
      out += letters;
      n -= value;
    }
  }
  return out;
}

export const partLabel = (number: number, title: string) => `Part ${roman(number)}: ${title}`;

/** Chapters before the first part, then each part's heading and its chapters. */
export function flatten(chapters: ChapterMeta[], parts: PartMeta[]): Item[] {
  const items: Item[] = chapters.filter((c) => !c.part).map((chapter) => ({ kind: "chapter", chapter }));
  parts.forEach((part, i) => {
    items.push({ kind: "part", part, number: i + 1 });
    chapters.filter((c) => c.part === part.id).forEach((chapter) => items.push({ kind: "chapter", chapter }));
  });
  return items;
}

/** What a chapter put at `index` among the other items (the list without it) would follow:
 *  a chapter, a part heading, or null for the very start. */
export function followed(items: Item[], id: string, index: number): string | null {
  const others = items.filter((i) => itemId(i) !== id);
  const before = others[Math.min(Math.max(index, 0), others.length) - 1];
  return before ? itemId(before) : null;
}

/** Where a chapter lands when moved one place up (-1) or down (1) in the flat list;
 *  null when it cannot move. The answer is what it then follows. */
export function step(items: Item[], id: string, delta: -1 | 1): { after: string | null } | null {
  const from = items.findIndex((i) => itemId(i) === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= items.length) return null;
  return { after: followed(items, id, to) };
}

/** The same rule the book uses when it moves a chapter, to show the result at once. */
export function moved(chapters: ChapterMeta[], parts: PartMeta[], id: string, after: string | null): ChapterMeta[] {
  const moving = chapters.find((c) => c.id === id);
  if (!moving || after === id) return chapters;
  const rest = chapters.filter((c) => c !== moving);
  const rank = (part: string) => (part ? 1 + parts.findIndex((p) => p.id === part) : 0);
  if (after === null) return [{ ...moving, part: "" }, ...rest];
  if (parts.some((p) => p.id === after)) {
    const at = rest.filter((c) => rank(c.part) < rank(after)).length;
    return [...rest.slice(0, at), { ...moving, part: after }, ...rest.slice(at)];
  }
  const at = rest.findIndex((c) => c.id === after);
  if (at < 0) return chapters;
  return [...rest.slice(0, at + 1), { ...moving, part: rest[at].part }, ...rest.slice(at + 1)];
}
