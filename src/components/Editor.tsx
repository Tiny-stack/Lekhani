import { defaultKeymap, history, historyKeymap, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

export interface EditorHandle {
  undo(): void;
  redo(): void;
  /** Selects the first occurrence of `text`, ignoring case. */
  reveal(text: string): void;
}

interface Props {
  text: string;
  /** A new value replaces the editor's contents and clears undo history. */
  generation: number;
  onEdit(getText: () => string): void;
  onHistory(canUndo: boolean, canRedo: boolean): void;
}

const highlight = HighlightStyle.define([
  { tag: tags.heading, fontWeight: "bold" },
  { tag: tags.strong, fontWeight: "bold" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.link, color: "var(--accent)" },
  { tag: [tags.processingInstruction, tags.url, tags.quote], color: "var(--muted)" },
]);

/** One CodeMirror view for the whole app; chapters are swapped into it. */
export const Editor = forwardRef<EditorHandle, Props>(function Editor(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    view.current = new EditorView({ parent: host.current! });
    return () => view.current!.destroy();
  }, []);

  useEffect(() => {
    const editor = view.current!;
    const { text } = latest.current;
    editor.setState(
      EditorState.create({
        doc: text,
        extensions: [
          // Keep Windows line endings if the file has them.
          EditorState.lineSeparator.of(text.includes("\r\n") ? "\r\n" : "\n"),
          history(),
          drawSelection(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          markdown(),
          syntaxHighlighting(highlight),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ "aria-label": "Chapter text", spellcheck: "true" }),
          placeholder("Start writing…"),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            const { state } = update;
            latest.current.onEdit(() => state.sliceDoc());
            latest.current.onHistory(undoDepth(state) > 0, redoDepth(state) > 0);
          }),
        ],
      }),
    );
    editor.scrollDOM.scrollTop = 0;
    if (editor.dom.offsetParent) editor.focus();
    latest.current.onHistory(false, false);
  }, [props.generation]);

  useImperativeHandle(ref, () => ({
    reveal: (text: string) => {
      const editor = view.current!;
      const at = editor.state.doc.toString().toLowerCase().indexOf(text.toLowerCase());
      if (at < 0) return;
      editor.dispatch({
        selection: { anchor: at, head: at + text.length },
        effects: EditorView.scrollIntoView(at, { y: "center" }),
      });
      editor.focus();
    },
    undo: () => {
      undo(view.current!);
      view.current!.focus();
    },
    redo: () => {
      redo(view.current!);
      view.current!.focus();
    },
  }));

  return <div className="editor" ref={host} />;
});
