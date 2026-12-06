// @vitest-environment jsdom
import { createRef } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { expect, it } from "vitest";
import { Editor, type EditorHandle } from "./Editor";

it("marks the sentence being read", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.append(host);
  const ref = createRef<EditorHandle>();
  await act(async () => {
    createRoot(host).render(<Editor ref={ref} text={"One. Two three.\n\nFour."} generation={1} onEdit={() => {}} onHistory={() => {}} onScroll={() => {}} onCursor={() => {}} onFollowLink={() => {}} />);
  });
  ref.current!.mark({ from: 5, to: 15 });
  expect(host.querySelector(".reading")?.textContent).toBe("Two three.");
  ref.current!.mark(null);
  expect(host.querySelector(".reading")).toBeNull();
});
