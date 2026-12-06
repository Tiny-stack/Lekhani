// @vitest-environment jsdom
import { expect, it } from "vitest";
import { findText } from "./findText";

it("finds a sentence across formatting, ignoring white space, and the nth repeat", () => {
  const root = document.createElement("div");
  root.innerHTML = "<p>He came. She <em>left</em>\n  at noon.</p><p>He came.</p>";
  expect(findText(root, "She left at noon.")?.toString()).toBe("She left\n  at noon.");
  expect(findText(root, "He came.", 1)?.startContainer.parentElement?.tagName).toBe("P");
  expect(findText(root, "He came.", 1)?.startContainer).toBe(root.lastElementChild!.firstChild);
  expect(findText(root, "He came.", 2)).toBeNull();
  expect(findText(root, "nothing here")).toBeNull();
});
