import { useMemo, type MouseEvent } from "react";
import { renderMarkdown } from "./render";

interface Props {
  bookTitle: string;
  heading: string;
  text: string;
}

// Following a link would replace the app with a web page.
const stay = (e: MouseEvent) => {
  if ((e.target as Element).closest("a")) e.preventDefault();
};

export function Preview({ bookTitle, heading, text }: Props) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  return (
    <div className="preview" tabIndex={0} aria-label="Preview" onClick={stay} onAuxClick={stay}>
      <article>
        <p className="running-head">{bookTitle}</p>
        <h1 className="chapter-title">{heading}</h1>
        <hr />
        <div dangerouslySetInnerHTML={{ __html: html }} />
      </article>
    </div>
  );
}
