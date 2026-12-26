import { expect, it } from "vitest";
import { choice, DEFAULT_MARGINS, DEFAULT_TEXT, parseLength, setupFor, TEXT_FONTS, TEXT_SIZES, TEXT_SPACINGS, textArea } from "./paper";

const made = (...args: Parameters<typeof setupFor>) => {
  const setup = setupFor(...args);
  if (typeof setup === "string") throw new Error(setup);
  return setup;
};

it("reads a length in inches unless it says otherwise", () => {
  expect(parseLength("1")).toBeCloseTo(25.4);
  expect(parseLength("0,5")).toBeCloseTo(12.7);
  expect(parseLength(".5 in")).toBeCloseTo(12.7);
  expect(parseLength('0.5"')).toBeCloseTo(12.7);
  expect(parseLength("20mm")).toBe(20);
  expect(parseLength(" 2 cm ")).toBe(20);
  for (const bad of ["", "abc", "-1", "1 ft", "1..2", "1in2"]) expect(parseLength(bad)).toBeNull();
});

it("gives the paper and margins chosen, with an inner and an outer margin", () => {
  const a4 = made("a4", "1", "1.2", "0.6", false);
  expect(a4).toMatchObject({ width: 210, height: 297, top: 25.4, bottom: 25.4, toFile: false });
  expect(a4.inner).toBeCloseTo(30.48);
  expect(a4.outer).toBeCloseTo(15.24);
  // The margins it began with, in inches, come to what they were in millimetres.
  const usual = made("a4", DEFAULT_MARGINS.vertical, DEFAULT_MARGINS.inner, DEFAULT_MARGINS.outer, true);
  expect(usual.top).toBeCloseTo(22, 0);
  expect(usual.inner).toBeCloseTo(20, 0);
  expect(usual.outer).toBeCloseTo(20, 0);
  // Not a paper we know: A4.
  expect(made("nope", "1", "1", "1", true)).toMatchObject({ width: 210, toFile: true });
});

it("says what is wrong with margins instead of printing with them", () => {
  expect(setupFor("a4", "x", "1", "1", false)).toMatch(/number of inches/);
  expect(setupFor("a4", "1", "", "1", false)).toMatch(/number of inches/);
  expect(setupFor("a4", "1", "5", "5", false)).toMatch(/more than 100 mm/); // five inches
  expect(setupFor("a5", "1", "70mm", "70mm", false)).toMatch(/too little room/);
  expect(setupFor("a5", "100mm", "10mm", "10mm", false)).toMatch(/too little room/);
});

it("gives the text area of the paper chosen", () => {
  const a4 = made("a4", DEFAULT_MARGINS.vertical, DEFAULT_MARGINS.inner, DEFAULT_MARGINS.outer, false);
  const area = textArea(a4);
  // About 253 mm of text on paper is less than that in the style sheet's units, with room to spare.
  expect(area.height).toBeLessThan(253 / (16 / 15));
  expect(area.height).toBeGreaterThan(220);
  const wide = textArea(made("a4", "0.87", "1.5", "1.5", false));
  expect(wide.width).toBeLessThan(area.width);
  expect(textArea(made("a5", "1", "1", "1", false)).height).toBeLessThan(area.height);
});

it("keeps the old look unless the writer chooses otherwise", () => {
  expect(DEFAULT_TEXT).toEqual({ font: "editor", size: 11.5, spacing: 1.55 });
  expect(TEXT_FONTS[0].id).toBe(DEFAULT_TEXT.font);
  expect(TEXT_SIZES).toContain(DEFAULT_TEXT.size);
  expect(TEXT_SPACINGS[0]).toBe(1.1);
  expect(TEXT_SPACINGS).toContain(DEFAULT_TEXT.spacing);
  expect(choice(TEXT_SIZES, "12", 11.5)).toBe(12);
  expect(choice(TEXT_SIZES, "99", 11.5)).toBe(11.5); // not on offer
  expect(choice(TEXT_SIZES, undefined, 11.5)).toBe(11.5);
  expect(choice(TEXT_SPACINGS, "1.1", 1.55)).toBe(1.1);
});
