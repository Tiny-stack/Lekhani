// @vitest-environment jsdom
import { createRef } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { expect, it } from "vitest";
import { Editor, imageIn, type EditorHandle } from "./Editor";

it("marks the sentence being read", async () => {
  const pasted: string[] = [];
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.append(host);
  const ref = createRef<EditorHandle>();
  await act(async () => {
    createRoot(host).render(<Editor ref={ref} text={"One. Two three.\n\nFour."} generation={1} onEdit={() => {}} onHistory={() => {}} onScroll={() => {}} onCursor={() => {}} onPasteFiles={() => {}} onPasteProblem={() => {}} onPasteImage={(f) => pasted.push(f.name)} onFollowLink={() => {}} />);
  });
  ref.current!.mark({ from: 5, to: 15 });
  expect(host.querySelector(".reading")?.textContent).toBe("Two three.");
  ref.current!.mark(null);
  expect(host.querySelector(".reading")).toBeNull();
  ref.current!.markComments([{ from: 0, to: 3 }, { from: 5, to: 8 }]);
  expect([...host.querySelectorAll(".commented")].map((e) => e.textContent)).toEqual(["One", "Two"]);
  ref.current!.markComments([]);
  expect(host.querySelector(".commented")).toBeNull();
  // A pasted picture is handed over; pasted text is left to the editor.
  const paste = (files: File[]) => {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files, getData: () => "" } });
    host.querySelector(".cm-content")!.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(paste([new File(["x"], "shot.png", { type: "image/png" })])).toBe(true);
  expect(pasted).toEqual(["shot.png"]);
  // A picture that arrives as an item rather than a file is found too.
  const item = { kind: "file", type: "image/png", getAsFile: () => new File(["y"], "item.png", { type: "image/png" }) };
  expect(imageIn({ files: [], items: [item], types: ["Files"] } as unknown as DataTransfer)?.name).toBe("item.png");
  expect(imageIn({ files: [], items: [{ kind: "string", type: "text/plain" }], types: ["text/plain"] } as unknown as DataTransfer)).toBeNull();
  const at = ref.current!.imageAtCursor();
  expect(at).toBeNull();
});
