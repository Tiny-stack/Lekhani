//! How the book is shown. Kept on this computer, not in the book.

import { create } from "zustand";

export type Mode = "read" | "write" | "split";

export interface View {
  mode: Mode;
  sidebar: boolean;
  theme: "dark" | "light";
  font: "serif" | "sans" | "mono";
  size: number; // px
  width: number; // characters per line, approximately
}

export const SIZES = { min: 14, max: 28, step: 1 };
export const WIDTHS = { min: 45, max: 110, step: 5 };

const KEY = "lekhani.view";
const DEFAULTS: View = { mode: "write", sidebar: true, theme: "dark", font: "serif", size: 18, width: 70 };
const FONTS = {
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
}

/** Focus mode is not remembered, so the app never starts with its controls hidden. */
export const useView = create<View & { focus: boolean }>(() => ({ ...stored(), focus: false }));

export function setView(change: Partial<View & { focus: boolean }>) {
  useView.setState(change);
  const { focus: _, ...view } = useView.getState();
  localStorage.setItem(KEY, JSON.stringify(view));
  apply(view);
}

apply(useView.getState());
