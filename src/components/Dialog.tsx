import { useEffect, useRef, useState } from "react";
import { useApp, type Prompt } from "../app";

function Open({ prompt }: { prompt: Prompt }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [input, setInput] = useState(prompt.input ?? "");
  const asksText = prompt.input !== undefined;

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
          if (asksText && input.trim()) prompt.resolve({ choice: prompt.choices[0].value, input });
        }}
      >
        <h2>{prompt.title}</h2>
        {prompt.message && <p>{prompt.message}</p>}
        {asksText && (
          <input aria-label="Title" placeholder="Title" value={input} autoFocus onChange={(e) => setInput(e.target.value)} />
        )}
        <div className="buttons">
          <button type="button" autoFocus={!asksText} onClick={() => prompt.resolve(null)}>Cancel</button>
          {prompt.choices.map((c) => (
            <button
              key={c.value}
              type={asksText ? "submit" : "button"}
              className={c.danger ? "danger" : "primary"}
              disabled={asksText && !input.trim()}
              onClick={asksText ? undefined : () => prompt.resolve({ choice: c.value, input })}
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
