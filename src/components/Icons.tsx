//! The pictures on the toolbar. Each is drawn in a 16 by 16 square with a line, so it takes the colour of the text.

const PATHS = {
  sidebar: "M2.5 3h11v10h-11z M6 3v10",
  read: "M2 3.5c2-1 4-1 6 0v9c-2-1-4-1-6 0z M8 3.5c2-1 4-1 6 0v9c-2-1-4-1-6 0z",
  write: "M3 13l.7-3L11 2.7 13.3 5 6 12.3z M9.6 4.1l2.3 2.3",
  split: "M2.5 3h11v10h-11z M8 3v10",
  focus: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 1 0 0-11z M8 6a2 2 0 1 0 0 4 2 2 0 1 0 0-4z",
  fullscreen: "M9.5 2.5h4v4 M13.5 2.5 9 7 M6.5 13.5h-4v-4 M2.5 13.5 7 9",
  exitFullscreen: "M13.5 6.5h-4v-4 M9.5 6.5 14 2 M2.5 9.5h4v4 M6.5 9.5 2 14",
  listen: "M2.5 6h2.5L9 3v10L5 10H2.5z M11.5 5.5a3.5 3.5 0 0 1 0 5 M13 3.5a6 6 0 0 1 0 9",
  undo: "M5.5 3 2.5 6l3 3 M2.5 6H10a3.5 3.5 0 0 1 0 7H6",
  redo: "M10.5 3l3 3-3 3 M13.5 6H6a3.5 3.5 0 0 0 0 7h4",
  image: "M2 2.5h12a.5.5 0 0 1 .5.5v10a.5.5 0 0 1-.5.5H2a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z M5.5 5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 1 0 0-2.4z M2 12l4-4 3 3 2-2 3 3",
  scenes: "M5.5 4h8.5 M5.5 8h8.5 M5.5 12h8.5 M2 4h.01 M2 8h.01 M2 12h.01",
  comments: "M2.5 3h11v7.5H8l-3 3v-3H2.5z",
  link: "M6.8 9.2l2.4-2.4 M7.4 5.2l.9-.9a2.4 2.4 0 0 1 3.4 3.4l-.9.9 M8.6 10.8l-.9.9a2.4 2.4 0 0 1-3.4-3.4l.9-.9",
  insertAfter: "M3.5 2.5h6l3 3v8h-9z M8 7v4 M6 9h4",
  save: "M2.5 2.5h9l2 2v9h-11z M5 2.5v3.5h5V2.5 M5 13.5v-4h6v4",
  history: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 1 0 0-11z M8 5v3l2 1.5",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
