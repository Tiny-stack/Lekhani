import { countWords } from "./session/words";

export interface Scene {
  /** The line (from 0) where the scene's text begins. */
  line: number;
  words: number;
  /** The first few words. */
  start: string;
}

const BREAK = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const FENCE = /^ {0,3}(```|~~~)/;

/** Scenes are the parts of a chapter between lines such as `---` or `***`. */
export function scenes(text: string): Scene[] {
  const lines = text.split(/\r?\n/);
  const found: { from: number; to: number }[] = [];
  let from = 0;
  let fenced = false;
  lines.forEach((line, i) => {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced && BREAK.test(line)) {
      found.push({ from, to: i });
      from = i + 1;
    }
  });
  found.push({ from, to: lines.length });
  return found.flatMap(({ from, to }) => {
    const body = lines.slice(from, to);
    const first = body.findIndex((l) => l.trim() !== "");
    if (first < 0) return [];
    const joined = body.join("\n");
    return [{
      line: from + first,
      words: countWords(joined),
      start: joined.trim().split(/\s+/).slice(0, 6).join(" "),
    }];
  });
}
