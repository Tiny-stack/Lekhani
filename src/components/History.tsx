import { useEffect, useMemo, useRef } from "react";
import * as app from "../bookApp";
import { collapse, diffLines, type Piece } from "../diff";
import type { Version } from "../store/BookStore";

const SOURCES: Record<Version["source"], string> = {
  auto: "Automatic",
  manual: "Saved by you",
  beforeRestore: "Before a restore",
  beforeOverwrite: "Other program's text",
  beforeReplace: "Before find and replace",
  beforeSplit: "Before a split",
  beforeExternal: "Before another program's change",
  beforeAgent: "Before an agent's change",
};

function Pieces({ pieces, kind }: { pieces: Piece[] | null; kind: "del" | "ins" }) {
  if (!pieces) return <div className="side empty" />;
  return (
    <div className="side">
      {pieces.map((p, i) => (p.changed ? <mark key={i} className={kind}>{p.text}</mark> : p.text))}
    </div>
  );
}

function Comparison() {
  const { versions, chosen, compare } = app.useApp((s) => s.history)!;
  const rows = useMemo(
    () => (chosen && compare ? collapse(diffLines(chosen.text, compare.text)) : []),
    [chosen, compare],
  );
  if (!chosen || !compare) return null;
  const when = (v: Version) => new Date(v.createdAt * 1000).toLocaleString();
  const same = rows.length === 0 || rows.every((r) => r.kind === "gap");
  return (
    <div className="compare" tabIndex={0}>
      <div className="compare-head">
        <strong>{when(chosen.version)}</strong>
        <label>
          Compare with{" "}
          <select
            value={String(compare.against)}
            onChange={(e) => void app.compareWith(e.target.value === "current" ? "current" : Number(e.target.value))}
          >
            <option value="current">Current text</option>
            {versions.filter((v) => v.id !== chosen.version.id).map((v) => (
              <option key={v.id} value={v.id}>{when(v)}</option>
            ))}
          </select>
        </label>
      </div>
      {same ? (
        <p className="muted">No differences.</p>
      ) : (
        rows.map((row, i) =>
          row.kind === "gap" ? (
            <div key={i} className="gap muted">{row.hidden} unchanged line{row.hidden === 1 ? "" : "s"}</div>
          ) : (
            <div key={i} className={`pair ${row.kind}`}>
              <Pieces pieces={row.left} kind="del" />
              <Pieces pieces={row.right} kind="ins" />
            </div>
          ),
        )
      )}
    </div>
  );
}

function Panel() {
  const { versions, chosen, compare } = app.useApp((s) => s.history)!;
  const notice = app.useApp((s) => s.notice);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="history"
      aria-label="Version history"
      onCancel={(e) => {
        e.preventDefault();
        app.closeHistory();
      }}
    >
      <header>
        <h2>Version history</h2>
        <button onClick={app.keepVersion}>Save a version now</button>
        <button aria-pressed={!!compare} disabled={!versions.length} onClick={() => void app.compareWith(compare ? null : "current")} title="Show this version beside the current text, with the changes marked">
          Compare
        </button>
        <button className="primary" disabled={!chosen} onClick={app.restoreChosen}>Restore this version</button>
        <button onClick={app.closeHistory}>Close</button>
      </header>
      {notice && <p className="notice" role="alert">{notice}</p>}
      <div className="body">
        <ul>
          {versions.map((v) => (
            <li key={v.id}>
              <button aria-current={chosen?.version.id === v.id} onClick={() => app.chooseVersion(v)}>
                <span>{new Date(v.createdAt * 1000).toLocaleString()}</span>
                <span className="muted">{SOURCES[v.source]} · {v.words.toLocaleString()} words</span>
              </button>
            </li>
          ))}
        </ul>
        {compare && chosen ? (
          <Comparison />
        ) : (
          <pre tabIndex={0}>
            {chosen ? chosen.text : versions.length ? "Choose a version to read it." : "No earlier versions yet."}
          </pre>
        )}
      </div>
    </dialog>
  );
}

export function History() {
  const open = app.useApp((s) => s.history !== null);
  return open && <Panel />;
}
