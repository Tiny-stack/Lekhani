import { useEffect, useRef } from "react";
import * as app from "../bookApp";
import type { Version } from "../store/BookStore";

const SOURCES: Record<Version["source"], string> = {
  auto: "Automatic",
  manual: "Saved by you",
  beforeRestore: "Before a restore",
  beforeOverwrite: "Other program's text",
};

function Panel() {
  const { versions, chosen } = app.useApp((s) => s.history)!;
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
        <button className="primary" disabled={!chosen} onClick={app.restoreChosen}>Restore this version</button>
        <button onClick={app.closeHistory}>Close</button>
      </header>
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
        <pre tabIndex={0}>
          {chosen ? chosen.text : versions.length ? "Choose a version to read it." : "No earlier versions yet."}
        </pre>
      </div>
    </dialog>
  );
}

export function History() {
  const open = app.useApp((s) => s.history !== null);
  return open && <Panel />;
}
