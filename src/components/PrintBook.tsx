import { Fragment, useMemo } from "react";
import { imageUrl, useApp } from "../bookApp";
import { findNote } from "../notesIndex";
import { renderMarkdown } from "../preview/render";

/** The book, hidden on screen and shown only on paper. */
export function PrintBook() {
  const book = useApp((s) => s.printing);
  const notes = useApp((s) => s.notes);
  const html = useMemo(
    () => {
      if (!book) return null;
      const render = (text: string, figures?: number) => renderMarkdown(text, (name) => imageUrl(book.path, name), (title) => findNote(title, notes)?.id, figures);
      return { front: render(book.front), chapters: book.chapters.map((c) => render(c.text, c.figures ?? undefined)) };
    },
    [book, notes],
  );
  if (!book || !html) return null;
  return (
    <div className="print">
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
        </>
      )}
      {book.contents && (
        <section className="contents">
          <h2 className="chapter-title">Contents</h2>
          <ol>
            {book.chapters.map((c) => (
              <li key={c.id} className={c.part ? "starts-part" : undefined}>
                {c.part && <strong className="part-name">{c.part}</strong>}
                <a href={`#print-${c.id}`}>{c.heading}</a>
              </li>
            ))}
          </ol>
        </section>
      )}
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
    </div>
  );
}
