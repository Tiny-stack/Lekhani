import { useEffect, useRef, useState } from "react";
import { useApp, type Prompt } from "../bookApp";

function Open({ prompt }: { prompt: Prompt }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fields = prompt.fields ?? [];
  const [inputs, setInputs] = useState(fields.map((f) => f.initial ?? ""));
  const asksText = fields.length > 0;
  const complete = fields.every((f, i) => f.optional || inputs[i].trim());

  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        prompt.resolve(null);
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (asksText && complete) prompt.resolve({ choice: prompt.choices[0].value, inputs });
        }}
      >
        <h2>{prompt.title}</h2>
        {prompt.message && <p>{prompt.message}</p>}
        {prompt.image && <img className="dialog-image" src={prompt.image.src} alt={prompt.image.alt} />}
        {fields.map((f, i) =>
          f.options ? (
            <label key={f.label} className="field">
              {f.label}
              <select value={inputs[i]} onChange={(e) => setInputs(inputs.with(i, e.target.value))}>
                {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          ) : f.long ? (
            <label key={f.label} className="field">
              {f.rows ? f.label : null}
              <textarea
                aria-label={f.label}
                placeholder={f.optional ? `${f.label} (optional)` : f.label}
                rows={f.rows ?? 5}
                autoFocus={i === 0}
                maxLength={f.maxLength ?? 2000}
                value={inputs[i]}
                onChange={(e) => setInputs(inputs.with(i, e.target.value))}
              />
            </label>
          ) : (
          <input
            key={f.label}
            aria-label={f.label}
            placeholder={f.optional ? `${f.label} (optional)` : f.label}
            value={inputs[i]}
            autoFocus={i === 0}
            onChange={(e) => setInputs(inputs.with(i, e.target.value))}
          />
          ),
        )}
        <div className="buttons">
          <button type="button" autoFocus={!asksText} onClick={() => prompt.resolve(null)}>Cancel</button>
          {prompt.choices.map((c) => (
            <button
              key={c.value}
              type={asksText && c === prompt.choices[0] ? "submit" : "button"}
              className={c.danger ? "danger" : "primary"}
              disabled={asksText && c === prompt.choices[0] && !complete}
              onClick={asksText && c === prompt.choices[0] ? undefined : () => prompt.resolve({ choice: c.value, inputs })}
            >
              {c.label}
            </button>
          ))}
        </div>
      </form>
    </dialog>
  );
}

export function Dialog() {
  const prompt = useApp((s) => s.prompt);
  return prompt && <Open key={prompt.title} prompt={prompt} />;
}
