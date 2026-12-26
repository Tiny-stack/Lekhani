//! The paper a book is printed on, and the margins around the text.

export interface Paper {
  id: string;
  label: string;
  /** Millimetres. */
  width: number;
  height: number;
}

export const PAPERS: Paper[] = [
  { id: "a4", label: "A4 (210 × 297 mm)", width: 210, height: 297 },
  { id: "letter", label: "US Letter (8.5 × 11 in)", width: 215.9, height: 279.4 },
  { id: "a5", label: "A5 (148 × 210 mm)", width: 148, height: 210 },
  { id: "b5", label: "B5 (176 × 250 mm)", width: 176, height: 250 },
  { id: "trade", label: "US Trade (6 × 9 in)", width: 152.4, height: 228.6 },
  { id: "pocket", label: "Pocket (5 × 8 in)", width: 127, height: 203.2 },
];

/** What the margins are when nothing else is chosen, in inches (as they were: 22 mm above and below, 20 mm at the sides). */
export const DEFAULT_MARGINS = { vertical: "0.87", inner: "0.79", outer: "0.79" };

const MM_PER = { in: 25.4, mm: 1, cm: 10 } as const;

/**
 * A length written by the writer, in millimetres: `0.8` is inches, and `20mm`, `2 cm` or `0.8 in`
 * say what they are. Null if it is not a length.
 */
export function parseLength(text: string): number | null {
  const match = /^\s*(\d+(?:[.,]\d+)?|[.,]\d+)\s*(in|"|mm|cm)?\s*$/i.exec(text);
  if (!match) return null;
  const unit = (match[2] ?? "in").toLowerCase();
  return Number(match[1].replace(",", ".")) * MM_PER[unit === '"' ? "in" : (unit as keyof typeof MM_PER)];
}

/** How the text is set in the printed book. The first of each list is what it was before there was a choice. */
export const TEXT_FONTS = [
  { id: "editor", label: "The font used for writing" },
  { id: "serif", label: "Serif" },
  { id: "sans", label: "Sans serif" },
  { id: "mono", label: "Monospace" },
] as const;
export const TEXT_SIZES = [10, 10.5, 11, 11.5, 12, 13, 14];
export const TEXT_SPACINGS = [1.1, 1.2, 1.3, 1.4, 1.55, 1.7, 2];
export const DEFAULT_TEXT = { font: "editor", size: 11.5, spacing: 1.55 };

/** The size or spacing the writer chose, if it is one on offer; the usual one if not. */
export const choice = (list: number[], value: string | undefined, usual: number) => {
  const n = Number(value);
  return list.includes(n) ? n : usual;
};

export interface PrintSetup {
  /** Millimetres. */
  width: number;
  height: number;
  top: number;
  bottom: number;
  /** By the binding, and by the outer edge. Page 1 is a right-hand page. */
  inner: number;
  outer: number;
  /** Save a PDF without the system dialog. */
  toFile: boolean;
}

/** The least of the page that must be left for text, so that margins cannot swallow it. */
const LEAST_TEXT = 0.4;

/** The paper and margins as the writer wrote them, or what is wrong with them. */
export function setupFor(paperId: string, vertical: string, inner: string, outer: string, toFile: boolean): PrintSetup | string {
  const paper = PAPERS.find((p) => p.id === paperId) ?? PAPERS[0];
  const mm = { vertical: parseLength(vertical), inner: parseLength(inner), outer: parseLength(outer) };
  if (mm.vertical === null || mm.inner === null || mm.outer === null) return "Write each margin as a number of inches, such as 0.8, or with its unit: 20mm, 2cm.";
  if (mm.vertical > 100 || mm.inner > 100 || mm.outer > 100) return "A margin of more than 100 mm leaves little room for text. Write it in inches, such as 0.8.";
  if (paper.width - mm.inner - mm.outer < paper.width * LEAST_TEXT || paper.height - 2 * mm.vertical < paper.height * LEAST_TEXT) {
    return "Those margins leave too little room for the text on this paper.";
  }
  return { width: paper.width, height: paper.height, top: mm.vertical, bottom: mm.vertical, inner: mm.inner, outer: mm.outer, toFile };
}

/**
 * Printing makes a length in the style sheet come out a little larger than it says: 100 mm
 * is 106.7 mm on paper (measured with WebKitGTK). The text area in the units of the style sheet,
 * with a few percent to spare, so that what is sized to the page fits it.
 */
const PRINT_SCALE = 16 / 15;
export function textArea(setup: PrintSetup): { width: number; height: number } {
  const room = 0.97 / PRINT_SCALE;
  return { width: (setup.width - setup.inner - setup.outer) * room, height: (setup.height - setup.top - setup.bottom) * room };
}
