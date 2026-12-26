import { Fragment, useMemo } from "react";
import { imageUrl, useApp } from "../bookApp";
import { findNote } from "../notesIndex";
import { keepsLines, type Page } from "../matter";
import { textArea } from "../paper";
import { renderMarkdown } from "../preview/render";

/** The book, hidden on screen and shown only on paper. */
export function PrintBook() {
  const book = useApp((s) => s.printing);
  const notes = useApp((s) => s.notes);
  const html = useMemo(
    () => {
      if (!book) return null;
      const render = (text: string, figures?: number, lines?: boolean) => renderMarkdown(text, (name) => imageUrl(book.path, name), (title) => findNote(title, notes)?.id, figures, lines, book.smart);
      return {
        front: render(book.front),
        opening: book.opening.map((p) => render(p.text, undefined, keepsLines(p.kind))),
        intro: book.intro.map((p) => render(p.text, undefined, keepsLines(p.kind))),
        closing: book.closing.map((p) => render(p.text, undefined, keepsLines(p.kind))),
        chapters: book.chapters.map((c) => render(c.text, c.figures ?? undefined)),
      };
    },
    [book, notes],
  );
  if (!book || !html) return null;
  const matter = (list: Page[], rendered: string[]) =>
    list.map((p, i) => (
      <section key={p.kind} id={`print-${p.kind}`} className={`matter ${p.kind}`}>
        {p.heading && <h2 className="chapter-title">{p.heading}</h2>}
        <div dangerouslySetInnerHTML={{ __html: rendered[i] }} />
      </section>
    ));
  const entry = (p: Page) => (
    <li key={p.kind}>
      <a href={`#print-${p.kind}`}>{p.heading}</a>
    </li>
  );
  const { setup } = book;
  const area = textArea(setup);
  return (
    <div className="print" style={{ "--ph": `${area.height.toFixed(1)}mm`, "--pw": `${area.width.toFixed(1)}mm`, "--print-size": `${book.text.size}pt`, "--print-line": book.text.spacing, ...(book.text.font ? { "--print-font": book.text.font } : {}) } as import("react").CSSProperties}>
      {/* Where the system lets a style sheet say it (not WebKitGTK, which is given the paper by the app). */}
      <style>{`@page { size: ${setup.width}mm ${setup.height}mm; margin: ${setup.top}mm ${(setup.inner + setup.outer) / 2}mm ${setup.bottom}mm; }`}</style>
      {book.cover && (
        <section className="cover">
          <img src={imageUrl(book.path, book.cover)} alt="Cover" />
        </section>
      )}
      {book.titlePage && (
        <>
          <section className="title-page">
            <h1 className="book-name">{book.title}</h1>
            {book.subtitle && <p className="subtitle">{book.subtitle}</p>}
            {book.author && <p className="author">{book.author}</p>}
          </section>
          {book.front && <section className="front" dangerouslySetInnerHTML={{ __html: html.front }} />}
          {matter(book.opening, html.opening)}
        </>
      )}
      {book.contents && (
        <section className="contents">
          <h2 className="chapter-title">Contents</h2>
          <ol>
            {book.intro.map(entry)}
            {book.chapters.map((c) => (
              <li key={c.id} className={c.part ? "starts-part" : undefined}>
                {c.part && <strong className="part-name">{c.part}</strong>}
                <a href={`#print-${c.id}`}>{c.heading}</a>
              </li>
            ))}
            {book.closing.filter((p) => p.heading).map(entry)}
          </ol>
        </section>
      )}
      {matter(book.intro, html.intro)}
      {book.chapters.map((c, i) => (
        <Fragment key={c.id}>
          {c.part && (
            <section className="part-page">
              <h1>{c.part}</h1>
            </section>
          )}
          <section id={`print-${c.id}`}>
            <h2 className="chapter-title">{c.heading}</h2>
            <div dangerouslySetInnerHTML={{ __html: html.chapters[i] }} />
          </section>
        </Fragment>
      ))}
      {matter(book.closing, html.closing)}
    </div>
  );
}
