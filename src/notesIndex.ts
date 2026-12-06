import { NOTES, type NoteMeta } from "./store/BookStore";

/** Finds the note a `[[link]]` names, ignoring case. */
export function findNote(title: string, notes: NoteMeta[]): { id: string; title: string } | undefined {
  const wanted = title.trim().toLowerCase();
  return [...NOTES, ...notes].find((n) => n.title.toLowerCase() === wanted);
}
