/** Same rule as the Rust side: a word contains at least one letter or digit. */
export function countWords(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{Alphabetic}\p{N}]/u.test(w)).length;
}
