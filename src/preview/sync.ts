//! Matching places in the Markdown source to places on the rendered page.

/** A source line (counted from 0) and its height on the page. */
export type Point = [line: number, y: number];

/** The height for `line`, which may fall part way through a line. */
export function heightOf(points: Point[], line: number): number {
  // The top of the text is the top of the page, heading included.
  let before: Point = [0, 0];
  for (const point of [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    if (point[0] <= before[0]) continue;
    const after: Point = [point[0], Math.max(point[1], before[1])];
    if (line < after[0]) {
      return before[1] + ((line - before[0]) / (after[0] - before[0])) * (after[1] - before[1]);
    }
    before = after;
  }
  return before[1];
}

/** Where each block of a rendered page starts and ends, in its scrolling box. */
export function pointsIn(box: Element): Point[] {
  const origin = box.getBoundingClientRect().top - box.scrollTop;
  return [...box.querySelectorAll<HTMLElement>("[data-line]")].flatMap((block): Point[] => {
    const { top, bottom } = block.getBoundingClientRect();
    return [
      [Number(block.dataset.line), top - origin],
      [Number(block.dataset.end), bottom - origin],
    ];
  });
}
