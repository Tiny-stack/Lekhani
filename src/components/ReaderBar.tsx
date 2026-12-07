import { useSyncExternalStore } from "react";
import { reader, useSaving } from "../speech/readAloud";
import { speechApi } from "../speech/service";
import { SPEEDS, setSpeech, useSpeech } from "../speech/settings";

/** Shown while text is being read aloud. */
export function ReaderBar() {
  const r = useSyncExternalStore(reader.subscribe, reader.snapshot);
  const speed = useSpeech((s) => s.speed);
  const saving = useSaving((s) => s.saving);
  if (saving) {
    return (
      <div className="reader-bar" role="status">
        <span>Saving audio…</span>
        <progress value={saving.done} max={saving.total} />
        <span className="muted count">{saving.done} of {saving.total}</span>
        <button onClick={() => void speechApi.cancelSave()}>Cancel</button>
      </div>
    );
  }
  if (r.state === "idle") return null;
  if (r.state === "error") {
    return (
      <div className="notice reader-bar" role="alert">
        Read aloud stopped: {r.error}
        <button onClick={() => reader.dismiss()}>Close</button>
      </div>
    );
  }
  return (
    <div className="reader-bar" role="region" aria-label="Read aloud">
      <button aria-label="Previous sentence" title="Previous sentence" onClick={() => reader.previous()}>⏮</button>
      <button aria-label={r.state === "paused" ? "Resume" : "Pause"} title={r.state === "paused" ? "Resume" : "Pause"} onClick={() => reader.togglePause()}>
        {r.state === "paused" ? "▶" : "⏸"}
      </button>
      <button aria-label="Next sentence" title="Next sentence" onClick={() => reader.next()}>⏭</button>
      <button aria-label="Stop reading" title="Stop" onClick={() => reader.stop()}>⏹</button>
      <span className="muted count">{r.unit + 1} of {r.total}</span>
      <span className="sentence" title={r.text}>{r.state === "loading" ? "Getting audio… " : ""}{r.text}</span>
      <select
        aria-label="Reading speed"
        value={speed}
        onChange={(e) => {
          setSpeech({ speed: Number(e.target.value) });
          reader.setSpeed(Number(e.target.value));
        }}
      >
        {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
      </select>
    </div>
  );
}
