import { useMemo } from "react";
import { imageUrl, useApp } from "../bookApp";
import { renderMarkdown } from "../preview/render";

/** The whole book, hidden on screen and shown only on paper. */
export function PrintBook() {
  const book = useApp((s) => s.printing);
  const chapters = useMemo(
    () => book?.chapters.map((c) => ({ heading: c.heading, html: renderMarkdown(c.text, (name) => imageUrl(book.path, name)) })),
    [book],
  );
  if (!book) return null;
  return (
    <div className="print">
      <h1 className="book-name">{book.title}</h1>
      {chapters!.map((c, i) => (
        <section key={i}>
          <h2 className="chapter-title">{c.heading}</h2>
          <div dangerouslySetInnerHTML={{ __html: c.html }} />
        </section>
      ))}
    </div>
  );
}
