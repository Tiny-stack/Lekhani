// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ setZoom: async () => {} }) }));

describe("nextZoom", () => {
  it("steps up and down, stops at the limits, and resets", async () => {
    // Node's own localStorage shadows jsdom's, so provide one.
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    const { nextZoom } = await import("./view");
    expect(nextZoom(100, 1)).toBe(110);
    expect(nextZoom(100, -1)).toBe(90);
    expect(nextZoom(200, 1)).toBe(200);
    expect(nextZoom(50, -1)).toBe(50);
    expect(nextZoom(175, 0)).toBe(100);
  });
});
