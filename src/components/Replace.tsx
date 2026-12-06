import { useEffect, useRef, useState } from "react";
import * as app from "../bookApp";
import type { Found } from "../store/BookStore";

/** Text with the parts between U+0001 and U+0002 marked. */
function Sample({ text }: { text: string }) {
  return (
    <span>
      {text.split(/[\u0001\u0002]/).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}
    </span>
  );
}

export function Replace() {
  const [find, setFind] = useState("");
  const [replacement, setReplacement] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [found, setFound] = useState<Found[] | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const latest = useRef(0);

  const look = async () => {
    const mine = ++latest.current;
    if (!find) return setFound(null);
    const result = await app.findAll(find, matchCase);
    if (mine === latest.current) setFound(result);
  };

  // Look shortly after typing pauses.
  useEffect(() => {
    setFound(null);
    const timer = setTimeout(() => void look(), 300);
    return () => clearTimeout(timer);
  }, [find, matchCase]);

  const chosen = found?.filter((f) => !skipped.has(f.id)) ?? [];
  const matches = chosen.reduce((sum, f) => sum + f.count, 0);

  const apply = async () => {
    latest.current++; // drop any look still on its way
    await app.replaceAll(find, replacement, matchCase, chosen.map((f) => f.id));
    setSkipped(new Set());
    await look();
  };

  return (
    <div className="search replace">
      <input
        type="search"
        aria-label="Find"
        placeholder="Find"
        autoFocus
        value={find}
        onChange={(e) => setFind(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && app.toggleReplace(false)}
      />
      <input
        type="text"
        aria-label="Replace with"
        placeholder="Replace with"
        value={replacement}
        onChange={(e) => setReplacement(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && app.toggleReplace(false)}
      />
      <label>
        <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} /> Match case
      </label>
      {found && find && (
        <span className="muted" role="status">
          {found.length ? `${matches} in ${chosen.length} of ${found.length} chapters. Untick any to leave out.` : "Nothing found"}
        </span>
      )}
      {found && found.length > 0 && (
        <button className="primary" disabled={!chosen.length} onClick={() => void apply()}>
          Replace {matches} {matches === 1 ? "match" : "matches"}
        </button>
      )}
      <ul>
        {found?.map((f) => (
          <li key={f.id}>
            <label>
              <input
                type="checkbox"
                checked={!skipped.has(f.id)}
                onChange={(e) =>
                  setSkipped((s) => {
                    const next = new Set(s);
                    if (e.target.checked) next.delete(f.id);
                    else next.add(f.id);
                    return next;
                  })
                }
              />
              <strong>{f.title}</strong> <span className="muted">×{f.count}</span>
              <Sample text={f.sample} />
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
