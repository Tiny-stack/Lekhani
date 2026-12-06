import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, type MouseEvent } from "react";
import { imageUrl } from "../bookApp";
import { renderMarkdown } from "./render";
import { heightOf, pointsIn } from "./sync";

export interface PreviewHandle {
  /** Puts source line `line` the fraction `at` of the way down the preview. */
  follow(line: number, at: number): void;
  /** Scrolls only if `line` is not comfortably in sight. */
  reveal(line: number): void;
}

interface Props {
  bookPath: string;
  bookTitle: string;
  heading: string;
  text: string;
  /** The page has changed height: new text, or an image has arrived. */
  onRender(): void;
}

// Following a link would replace the app with a web page.
const stay = (e: MouseEvent) => {
  if ((e.target as Element).closest("a")) e.preventDefault();
};

export const Preview = forwardRef<PreviewHandle, Props>(function Preview(props, ref) {
  const { bookPath, bookTitle, heading, text, onRender } = props;
  const box = useRef<HTMLDivElement>(null);
  const html = useMemo(() => renderMarkdown(text, (name) => imageUrl(bookPath, name)), [bookPath, text]);

  useLayoutEffect(onRender, [html]);

  useImperativeHandle(ref, () => ({
    follow: (line: number, at: number) => {
      const page = box.current!;
      page.scrollTop = heightOf(pointsIn(page), line) - at * page.clientHeight;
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
