import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, type MouseEvent } from "react";
import { imageUrl, openNote, useApp } from "../bookApp";
import { findNote } from "../notesIndex";
import { renderMarkdown } from "./render";
import { findText } from "./findText";
import { heightOf, pointsIn } from "./sync";

type Highlights = Map<string, unknown> & { delete(name: string): boolean };
const highlights = () => (CSS as unknown as { highlights?: Highlights }).highlights;

export interface PreviewHandle {
  /** Puts source line `line` the fraction `at` of the way down the preview. */
  follow(line: number, at: number): void;
  /** Scrolls only if `line` is not comfortably in sight. */
  reveal(line: number): void;
  /** Shows the sentence being read aloud (the `nth` time that text is written); null clears it. */
  mark(sentence: { text: string; nth: number } | null): void;
  /** Underlines the passages that have comments (the `nth` time each text is written). */
  markComments(passages: { text: string; nth: number }[]): void;
}

interface Props {
  bookPath: string;
  bookTitle: string;
  heading: string;
  text: string;
  /** The chapter's number when figures are numbered. */
  figures?: number;
  /** Curly quotes and real dashes. */
  smart?: boolean;
  /** The page has changed height: new text, or an image has arrived. */
  onRender(): void;
}

// Following a link would replace the app with a web page; a link to a note opens the note.
const stay = (e: MouseEvent) => {
  const link = (e.target as Element).closest("a");
  if (!link) return;
  e.preventDefault();
  const note = link.getAttribute("data-note");
  if (note) void openNote(note);
};

export const Preview = forwardRef<PreviewHandle, Props>(function Preview(props, ref) {
  const { bookPath, bookTitle, heading, text, figures, smart, onRender } = props;
  const box = useRef<HTMLDivElement>(null);
  const notes = useApp((s) => s.notes);
  const html = useMemo(
    () => renderMarkdown(text, (name) => imageUrl(bookPath, name), (title) => findNote(title, notes)?.id, figures, false, smart),
    [bookPath, text, notes, figures, smart],
  );

  useLayoutEffect(onRender, [html]);

  useImperativeHandle(ref, () => ({
    follow: (line: number, at: number) => {
      const page = box.current!;
      page.scrollTop = heightOf(pointsIn(page), line) - at * page.clientHeight;
    },
    markComments: (passages) => {
      const page = box.current;
      const all = highlights();
      all?.delete("commented");
      const Highlighter = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
      if (!all || !Highlighter || !page) return;
      const root = page.querySelector("article > div") ?? page;
      const ranges = passages.flatMap((p) => findText(root, p.text, p.nth) ?? []);
      if (ranges.length) all.set("commented", new Highlighter(...ranges));
    },
    mark: (sentence) => {
      const page = box.current;
      const all = highlights();
      all?.delete("reading");
      const range = sentence && page ? findText(page.querySelector("article > div") ?? page, sentence.text, sentence.nth) : null;
      if (!range || !page) return;
      const Highlighter = (globalThis as unknown as { Highlight?: new (r: Range) => unknown }).Highlight;
      if (all && Highlighter) all.set("reading", new Highlighter(range));
      const seen = page.getBoundingClientRect();
      const box_ = range.getBoundingClientRect();
      if (box_.top < seen.top + 40 || box_.bottom > seen.bottom - 40) page.scrollTop += box_.top - seen.top - page.clientHeight * 0.35;
    },
    reveal: (line: number) => {
      const page = box.current!;
      const y = heightOf(pointsIn(page), line);
      const down = (y - page.scrollTop) / page.clientHeight;
      if (down < 0.1 || down > 0.8) page.scrollTop = y - 0.6 * page.clientHeight;
    },
  }));

  return (
    <div className="preview" ref={box} tabIndex={0} aria-label="Preview" onClick={stay} onAuxClick={stay} onLoad={onRender}>
      <article>
        <p className="running-head">{bookTitle}</p>
        <h1 className="chapter-title">{heading}</h1>
        <hr />
        <div dangerouslySetInnerHTML={{ __html: html }} />
      </article>
    </div>
  );
});
