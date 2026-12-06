// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/path", () => ({ join: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ setZoom: vi.fn() }) }));
vi.mock("../store/tauriBookStore", () => ({
  tauriBookStore: {
    readChapter: async () => ({ text: "The cat ran home.\nSame line.", revision: "r" }),
    readVersion: async () => "The dog ran home.\nSame line.",
    listVersions: async () => [],
  },
}));

it("shows the comparison after Compare is pressed, even before a version is chosen", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  const app = await import("../bookApp");
  const { History } = await import("./History");
  const version = { id: 1, createdAt: 1, source: "auto", words: 4 } as never;
  app.useApp.setState({ history: { id: "c", versions: [version], chosen: null, compare: null } });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<History />));
  const button = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Compare"))!;
  expect(button).toBeTruthy();
  await act(async () => button.click());
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  expect(host.querySelector(".compare")).toBeTruthy();
});
