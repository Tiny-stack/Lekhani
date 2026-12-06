import { IMAGE } from "../preview/images";

/** Same rule as the Rust side: a word contains a letter or digit; images are not counted. */
export function countWords(text: string): number {
  return text.replace(IMAGE, " ").split(/\s+/).filter((w) => /[\p{Alphabetic}\p{N}]/u.test(w)).length;
}
