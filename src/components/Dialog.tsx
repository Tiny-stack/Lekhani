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
        {fields.map((f, i) => (
          <input
            key={f.label}
            aria-label={f.label}
            placeholder={f.optional ? `${f.label} (optional)` : f.label}
            value={inputs[i]}
            autoFocus={i === 0}
            onChange={(e) => setInputs(inputs.with(i, e.target.value))}
          />
        ))}
        <div className="buttons">
          <button type="button" autoFocus={!asksText} onClick={() => prompt.resolve(null)}>Cancel</button>
          {prompt.choices.map((c) => (
            <button
              key={c.value}
              type={asksText ? "submit" : "button"}
              className={c.danger ? "danger" : "primary"}
              disabled={asksText && !complete}
              onClick={asksText ? undefined : () => prompt.resolve({ choice: c.value, inputs })}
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
