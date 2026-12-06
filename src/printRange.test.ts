import { describe, expect, it } from "vitest";
import { parseRange } from "./printRange";

const picks = (text: string, upTo = 10) => {
  const r = parseRange(text);
  if (!r.ok) return r.error;
  return Array.from({ length: upTo + 1 }, (_, n) => n).filter(r.numbers);
};

describe("parseRange", () => {
  it("takes everything when empty or all", () => {
    expect(picks("")).toHaveLength(11);
    expect(picks(" All ")).toHaveLength(11);
  });
  it("reads ranges and single chapters", () => {
    expect(picks("1-4")).toEqual([1, 2, 3, 4]);
    expect(picks("2 – 6")).toEqual([2, 3, 4, 5, 6]);
    expect(picks("3")).toEqual([3]);
    expect(picks("1-3, 5, 8-9")).toEqual([1, 2, 3, 5, 8, 9]);
    expect(picks("2 to 4")).toEqual([2, 3, 4]);
    expect(picks("7-")).toEqual([7, 8, 9, 10]);
    expect(picks("0-1")).toEqual([0, 1]);
  });
  it("explains what it cannot read", () => {
    expect(picks("6-2")).toContain("backwards");
    expect(picks("a-b")).toContain("not a chapter");
    expect(picks("2 6")).toContain("not a chapter");
  });
});
