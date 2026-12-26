//! How the book is shown. Kept on this computer, not in the book.

import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { create } from "zustand";

export type Mode = "read" | "write" | "split";

export interface View {
  mode: Mode;
  sidebar: boolean;
  theme: Theme;
  font: "serif" | "sans" | "mono";
  size: number; // px
  width: number; // characters per line, approximately
  spacing: number; // line height, as a multiple of the text size
  zoom: number; // percent, for the whole window
  spell: boolean; // underline misspelled words
  sidebarWidth: number; // px
  lineNumbers: boolean; // number the lines in the editor
  typewriter: boolean; // keep the line being written in the middle of the screen
  live: boolean; // hide the Markdown signs away from the cursor and show the formatting
}

/** Each has its colours in styles.css under `:root[data-theme="…"]`; "dark" is the default there. */
export const THEMES = {
  Dark: [["dark", "Dark"], ["dim", "Dim grey"], ["nord", "Nord"], ["solarized-dark", "Solarized dark"]],
  Light: [["light", "Light"], ["sepia", "Sepia paper"], ["sage", "Sage green"], ["solarized-light", "Solarized light"]],
} as const;
export type Theme = (typeof THEMES)[keyof typeof THEMES][number][0];

export const SPACINGS = { min: 1.1, max: 2.2, step: 0.1 };
export const SIZES = { min: 14, max: 28, step: 1 };
export const SIDEBAR = { min: 220, max: 640, initial: 304 };
export const clampSidebar = (px: number) => Math.round(Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, px)));

export const WIDTHS = { min: 45, max: 110, step: 5 };

const ZOOMS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];

const KEY = "lekhani.view";
const DEFAULTS: View = { mode: "write", sidebar: true, theme: "dark", font: "serif", size: 18, width: 70, spacing: 1.7, zoom: 100, spell: true, sidebarWidth: SIDEBAR.initial, typewriter: false, lineNumbers: true, live: true };
export const FONTS = {
  serif: "Georgia, 'Times New Roman', 'Noto Serif', serif",
  sans: "system-ui, 'Noto Sans', sans-serif",
  mono: "ui-monospace, 'Fira Code', monospace",
};

function stored(): View {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

function apply(view: View) {
  const root = document.documentElement;
  root.dataset.theme = view.theme;
  root.style.setProperty("--writing-font", FONTS[view.font]);
  root.style.setProperty("--writing-size", `${view.size}px`);
  root.style.setProperty("--writing-width", `${view.width}ch`);
  root.style.setProperty("--writing-line", `${view.spacing}`);
  root.style.setProperty("--sidebar-width", `${clampSidebar(view.sidebarWidth)}px`);
  applyZoom(view.zoom);
}

let zoomed = 100;
function applyZoom(zoom: number) {
  if (zoom === zoomed) return;
  zoomed = zoom;
  getCurrentWebview()
    .setZoom(zoom / 100)
    .catch((e) => console.error("could not zoom", e));
}

/** What is not remembered: the app never starts with its controls hidden, or full screen. */
type Passing = { focus: boolean; fullscreen: boolean };
export const useView = create<View & Passing>(() => ({ ...stored(), focus: false, fullscreen: false }));

export function setView(change: Partial<View & Passing>) {
  useView.setState(change);
  const { focus: _, fullscreen: __, ...view } = useView.getState();
  localStorage.setItem(KEY, JSON.stringify(view));
  apply(view);
}

/** The next step up (1) or down (-1); 0 goes back to normal size. */
export function nextZoom(zoom: number, direction: -1 | 0 | 1): number {
  if (direction === 0) return 100;
  const next = direction > 0 ? ZOOMS.find((z) => z > zoom) : ZOOMS.findLast((z) => z < zoom);
  return next ?? zoom;
}

export const zoom = (direction: -1 | 0 | 1) => setView({ zoom: nextZoom(useView.getState().zoom, direction) });

apply(useView.getState());

/** Fills the screen with the window, or gives the screen back. */
export async function toggleFullscreen() {
  try {
    const window = getCurrentWindow();
    const on = !(await window.isFullscreen());
    await window.setFullscreen(on);
    setView({ fullscreen: on });
  } catch (e) {
    console.error("could not change full screen", e);
  }
}
