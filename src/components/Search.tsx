import { useEffect, useRef, useState } from "react";
import * as app from "../bookApp";

/** Text with the parts between U+0001 and U+0002 marked. */
function Snippet({ text }: { text: string }) {
  return (
    <span>
      {text.split(/[\u0001\u0002]/).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}
    </span>
  );
}

export function Search() {
  const search = app.useApp((s) => s.search)!;
  const [query, setQuery] = useState(search.query);
  const typed = useRef(false);

  // Search shortly after typing pauses.
  useEffect(() => {
    if (!typed.current) return;
    const timer = setTimeout(() => void app.setQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  return (
    <div className="search">
      <input
        type="search"
        aria-label="Search the book"
        placeholder="Search chapters and notes"
        autoFocus
        value={query}
        onChange={(e) => {
          typed.current = true;
          setQuery(e.target.value);
        }}
        onKeyDown={(e) => e.key === "Escape" && app.toggleSearch(false)}
      />
      {search.hits && query.trim() && (
        <span className="muted" role="status">
          {search.hits.length ? `Found in ${search.hits.length}` : "Nothing found"}
        </span>
      )}
      <ul>
        {search.hits?.map((hit) => (
          <li key={hit.id}>
            <button onClick={() => app.openHit(hit)}>
              <strong>{hit.title}</strong>
              <Snippet text={hit.snippet} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
