import { describe, expect, it } from "vitest";
import { heightOf, type Point } from "./sync";

describe("heightOf", () => {
  // Blocks on lines 0–1 and 4–6 of the source.
  const points: Point[] = [[0, 200], [1, 240], [4, 300], [6, 500]];

  it("starts at the top of the page, above the first block", () => {
    expect(heightOf(points, 0)).toBe(0);
    expect(heightOf(points, 0.5)).toBe(120);
  });

  it("moves through blocks and the gaps between them", () => {
    expect(heightOf(points, 1)).toBe(240);
    expect(heightOf(points, 2.5)).toBe(270);
    expect(heightOf(points, 5)).toBe(400);
    expect(heightOf(points, 99)).toBe(500);
  });

  it("never goes backwards", () => {
    expect(heightOf([[2, 100], [3, 50], [4, 200]], 3)).toBe(100);
    expect(heightOf([], 7)).toBe(0);
  });
});
