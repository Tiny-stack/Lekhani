/** Which chapter numbers a writer asked for, such as "1-4", "2-6" or "1-3, 5, 8-10". */
export type Range = { ok: true; numbers: (n: number) => boolean } | { ok: false; error: string };

export function parseRange(text: string): Range {
  const input = text.trim().toLowerCase();
  if (input === "" || input === "all") return { ok: true, numbers: () => true };
  const spans: [number, number][] = [];
  for (const part of input.split(/[,;]/)) {
    const m = /^\s*(\d+)\s*(?:[-–—]|to)?\s*(\d+)?\s*$/.exec(part);
    // "2 6" or "2to6" are not ranges; a dash or "to" is required between two numbers.
    const dashed = /[-–—]|\bto\b/.test(part);
    if (!m || (m[2] !== undefined && !dashed)) {
      return { ok: false, error: `"${part.trim()}" is not a chapter or a range. Use something like 1-4 or 2, 5-7.` };
    }
    const from = Number(m[1]);
    const to = m[2] === undefined ? (dashed ? Infinity : from) : Number(m[2]);
    if (to < from) return { ok: false, error: `"${part.trim()}" goes backwards. Write it as ${m[2]}-${m[1]}.` };
    spans.push([from, to]);
  }
  return { ok: true, numbers: (n) => spans.some(([a, b]) => n >= a && n <= b) };
}
