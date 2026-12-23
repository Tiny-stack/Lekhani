// @vitest-environment jsdom
import { createRef, act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { setView, useView } from "../view";
import { Editor, type EditorHandle } from "./Editor";

// jsdom does not measure text, and moving the cursor asks for it.
Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

const TEXT = "# Title\n\nSome **bold** and *slanted* and `code` and ~~gone~~, [a link](https://x.org), [[A Note]].\n\n> quoted\n\n- item\n\nLast line.";

async function open(live: boolean) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setView({ live });
  const host = document.createElement("div");
  document.body.append(host);
  const ref = createRef<EditorHandle>();
  await act(async () => {
    createRoot(host).render(<Editor ref={ref} text={TEXT} generation={1} onEdit={() => {}} onHistory={() => {}} onScroll={() => {}} onCursor={() => {}} onPasteFiles={() => {}} onPasteProblem={() => {}} onPasteImage={() => {}} onFollowLink={() => {}} />);
  });
  return { host, ref };
}

it("hides the signs away from the cursor and shows them on its line", async () => {
  const { host, ref } = await open(true);
  const shown = () => host.querySelector(".cm-content")!.textContent!;
  // The cursor starts on the first line: its sign is shown, the others are hidden.
  expect(host.querySelector(".cm-h1")).not.toBeNull();
  expect(shown()).toContain("# Title");
  expect(shown()).toContain("Some bold and slanted and code and gone, a link, A Note.");
  expect(shown()).toContain("quoted");
  expect(shown()).not.toContain("> quoted");
  expect(shown()).toContain("•");
  expect(host.querySelector(".cm-quote")).not.toBeNull();
  expect(host.querySelector(".cm-code")?.textContent).toBe("code");
  // On the line with the signs, they come back.
  await act(async () => ref.current!.goToLine(2));
  expect(shown()).toContain("Some **bold** and *slanted* and `code` and ~~gone~~, [a link](https://x.org)");
  expect(shown()).not.toContain("# Title");
  // The text itself was never touched.
  expect(ref.current!.docText()).toBe(TEXT);
});

it("is on unless the writer turned it off", () => {
  expect(useView.getState().live).toBe(true);
});

it("shows everything as written when it is off", async () => {
  const { host } = await open(false);
  expect(host.querySelector(".cm-content")!.textContent).toContain("> quoted");
  expect(host.querySelector(".cm-h1")).toBeNull();
});

it("switches on while a chapter is open", async () => {
  const { host } = await open(false);
  expect(host.querySelector(".cm-h1")).toBeNull();
  await act(async () => setView({ live: true }));
  expect(host.querySelector(".cm-h1")).not.toBeNull();
  await act(async () => setView({ live: false }));
  expect(host.querySelector(".cm-h1")).toBeNull();
});

const RICH = "Intro $a*b*c$ and $x^2$ and costs $5 and $10.\n\n$$\n\\frac{1}{2}\n$$\n\n![A rose](images/rose.png#w=50 \"A rose\")\n\n---\n\n```js\nlet a = **1**;\n```\n\nLast.";

async function openRich() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setView({ live: true });
  const host = document.createElement("div");
  document.body.append(host);
  const ref = createRef<EditorHandle>();
  await act(async () => {
    createRoot(host).render(<Editor ref={ref} text={RICH} generation={1} imageSrc={(name) => `/pics/${name}`} onEdit={() => {}} onHistory={() => {}} onScroll={() => {}} onCursor={() => {}} onPasteFiles={() => {}} onPasteProblem={() => {}} onPasteImage={() => {}} onFollowLink={() => {}} />);
  });
  await act(async () => ref.current!.goToLine(RICH.split("\n").length - 1)); // the cursor to the last line
  return { host, ref };
}

it("draws formulas, pictures, rules and code, and leaves the text alone", async () => {
  const { host, ref } = await openRich();
  const shown = () => host.querySelector(".cm-content")!.textContent!;
  // Two formulas on the first line; the "$5 and $10" is not one; the * inside is not a sign.
  expect([...host.querySelectorAll(".cm-math")].length).toBe(2);
  expect(host.querySelectorAll(".cm-math .katex").length).toBe(2);
  expect(host.querySelector(".cm-math-block .katex")).not.toBeNull();
  expect(shown()).not.toContain("\\frac");
  expect(shown()).toContain("costs $5 and $10.");
  expect(host.querySelector(".cm-image img")?.getAttribute("src")).toBe("/pics/rose.png");
  expect(host.querySelector(".cm-image img")?.getAttribute("style")).toContain("50%");
  expect(host.querySelector(".cm-caption")?.textContent).toBe("A rose");
  expect(host.querySelector(".cm-rule")).not.toBeNull();
  expect(shown()).not.toContain("```");
  expect(shown()).toContain("let a = **1**;"); // nothing in code is a sign
  expect(host.querySelectorAll(".cm-codeblock").length).toBe(3);
  expect(ref.current!.docText()).toBe(RICH);
  // The cursor in the formula brings back what was typed.
  await act(async () => ref.current!.goToLine(0));
  expect(shown()).toContain("$a*b*c$");
  await act(async () => ref.current!.goToLine(3));
  expect(shown()).toContain("\\frac{1}{2}");
  await act(async () => ref.current!.goToLine(11));
  expect(shown()).toContain("```js");
});

const MORE = "See [[Maya]] and [[Maya|her]] and [[Nobody]].\n\n| Name | Age |\n|---|---|\n| Ann | 30 |\n\nLast.";

it("draws note links and tables, and shows them as typed under the cursor", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setView({ live: true });
  const host = document.createElement("div");
  document.body.append(host);
  const ref = createRef<EditorHandle>();
  await act(async () => {
    createRoot(host).render(<Editor ref={ref} text={MORE} generation={1} hasNote={(t) => t === "Maya"} onEdit={() => {}} onHistory={() => {}} onScroll={() => {}} onCursor={() => {}} onPasteFiles={() => {}} onPasteProblem={() => {}} onPasteImage={() => {}} onFollowLink={() => {}} />);
  });
  await act(async () => ref.current!.goToLine(7));
  const shown = () => host.querySelector(".cm-content")!.textContent!;
  expect(shown()).toContain("See Maya and her and Nobody.");
  expect([...host.querySelectorAll(".cm-note-link")].map((e) => e.textContent)).toEqual(["Maya", "her", "Nobody"]);
  expect([...host.querySelectorAll(".cm-note-link.missing")].map((e) => e.textContent)).toEqual(["Nobody"]);
  expect(host.querySelector(".cm-table table")).not.toBeNull();
  expect([...host.querySelectorAll(".cm-table td")].map((e) => e.textContent)).toEqual(["Ann", "30"]);
  expect(shown()).not.toContain("|---|");
  await act(async () => ref.current!.goToLine(0));
  expect(shown()).toContain("[[Maya|her]]");
  await act(async () => ref.current!.goToLine(4));
  expect(host.querySelector(".cm-table")).toBeNull();
  expect(shown()).toContain("| Ann | 30 |");
  expect(ref.current!.docText()).toBe(MORE);
});
