import { defaultKeymap, history, historyKeymap, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState, StateEffect, StateField } from "@codemirror/state";
import { useView } from "../view";
import { Decoration, drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

export interface EditorHandle {
  undo(): void;
  redo(): void;
  /** Puts `block` in a paragraph of its own after the cursor's line. */
  insertBlock(block: string): void;
  /** The source line (from 0, with a fraction) at the cursor; null if out of sight. */
  cursorLine(): number | null;
  /** How far through its scrolling the editor is (0 to 1), and the line that far down it. */
  scrollPlace(): { line: number; at: number };
  /** The line (from 0) the cursor is on, whether or not it is in sight. */
  cursorIndex(): number;
  /** Moves the cursor to the start of a line (from 0) and brings it to the middle of the screen. */
  goToLine(line: number): void;
  /** Puts a link to the note at the cursor; selected words become the words the link shows. */
  linkTo(title: string): void;
  /** Selects the first occurrence of `text`, ignoring case. */
  reveal(text: string): void;
  /** The whole text, with positions that match the editor's (a line break counts as one). */
  docText(): string;
  /** The selected range; empty (`from === to`) if nothing is selected. */
  selection(): { from: number; to: number };
  /** Shows a range as the part being read aloud, scrolling to it if it is out of sight. Null clears it. */
  mark(range: { from: number; to: number } | null): void;
  cut(): void;
  copy(): void;
  paste(): void;
}

interface Props {
  text: string;
  /** A new value replaces the editor's contents and clears undo history. */
  generation: number;
  onEdit(getText: () => string): void;
  onHistory(canUndo: boolean, canRedo: boolean): void;
  onScroll(): void;
  /** The cursor moved without the text changing. */
  onCursor(): void;
  /** Ctrl or Cmd and a click on [[a link]]. */
  onFollowLink(target: string): void;
}

const setMark = StateEffect.define<{ from: number; to: number } | null>();
/** The sentence being read aloud. It follows the text if the writer types meanwhile. */
const marked = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    value = value.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setMark)) continue;
      const len = tr.state.doc.length;
      value = e.value && e.value.from < len ? Decoration.set([Decoration.mark({ class: "reading" }).range(e.value.from, Math.min(e.value.to, len))]) : Decoration.none;
    }
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const highlight = HighlightStyle.define([
  { tag: tags.heading, fontWeight: "bold" },
  { tag: tags.strong, fontWeight: "bold" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.link, color: "var(--accent)" },
  { tag: [tags.processingInstruction, tags.url, tags.quote], color: "var(--muted)" },
]);

/** The source line at `height` in the document, counted from 0, with a fraction. */
/** Scrolls so the caret's line is in the middle of the editor. */
function centreCaret(view: EditorView) {
  const caret = view.coordsAtPos(view.state.selection.main.head);
  if (!caret) return;
  const scroller = view.scrollDOM;
  const box = scroller.getBoundingClientRect();
  const change = (caret.top + caret.bottom) / 2 - (box.top + scroller.clientHeight / 2);
  if (Math.abs(change) > 2) scroller.scrollTop += change;
}

function lineAt(view: EditorView, height: number) {
  const block = view.lineBlockAtHeight(height);
  const part = Math.min(Math.max((height - block.top) / block.height, 0), 1);
  return view.state.doc.lineAt(block.from).number - 1 + part;
}

/** One CodeMirror view for the whole app; chapters are swapped into it. */
export const Editor = forwardRef<EditorHandle, Props>(function Editor(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    view.current = new EditorView({ parent: host.current! });
    view.current.scrollDOM.addEventListener("scroll", () => latest.current.onScroll(), { passive: true });
    return () => view.current!.destroy();
  }, []);

  // The setting can change while a chapter is open.
  const spell = useView((v) => v.spell);
  useEffect(() => {
    if (view.current) view.current.contentDOM.spellcheck = spell;
  }, [spell]);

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
          EditorView.domEventHandlers({
            mousedown: (event, view) => {
              if (!(event.ctrlKey || event.metaKey)) return false;
              const at = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (at === null) return false;
              const line = view.state.doc.lineAt(at);
              for (const m of line.text.matchAll(/\[\[([^[\]\n]{1,120}?)\]\]/g)) {
                const from = line.from + m.index;
                if (at >= from && at <= from + m[0].length) {
                  event.preventDefault();
                  latest.current.onFollowLink(m[1].split("|")[0].trim());
                  return true;
                }
              }
              return false;
            },
          }),
          EditorView.contentAttributes.of({ "aria-label": "Chapter text" }),
          placeholder("Start writing…"),
          marked,
          EditorView.updateListener.of((update) => {
            // Typing, or moving with the keys (not a mouse click, which would make the text jump).
            const moved = update.transactions.some((t) => t.isUserEvent("select") && !t.isUserEvent("select.pointer"));
            if (useView.getState().typewriter && update.view.hasFocus && (update.docChanged || moved)) {
              requestAnimationFrame(() => centreCaret(update.view));
            }
            if (!update.docChanged) {
              if (update.selectionSet) latest.current.onCursor();
              return;
            }
            const { state } = update;
            latest.current.onEdit(() => state.sliceDoc());
            latest.current.onHistory(undoDepth(state) > 0, redoDepth(state) > 0);
          }),
        ],
      }),
    );
    editor.contentDOM.spellcheck = useView.getState().spell;
    editor.scrollDOM.scrollTop = 0;
    if (editor.dom.offsetParent) editor.focus();
    latest.current.onHistory(false, false);
  }, [props.generation]);

  useImperativeHandle(ref, () => ({
    cursorLine: () => {
      const editor = view.current!;
      const { head } = editor.state.selection.main;
      const cursor = editor.coordsAtPos(head);
      const seen = editor.scrollDOM.getBoundingClientRect();
      if (!cursor || cursor.bottom < seen.top || cursor.top > seen.bottom) return null;
      return lineAt(editor, cursor.bottom - editor.documentTop);
    },
    scrollPlace: () => {
      const editor = view.current!;
      const { scrollTop, scrollHeight, clientHeight } = editor.scrollDOM;
      const room = scrollHeight - clientHeight;
      const at = room > 0 ? Math.min(scrollTop / room, 1) : 0;
      const top = editor.scrollDOM.getBoundingClientRect().top;
      return { line: lineAt(editor, top + at * clientHeight - editor.documentTop), at };
    },
    cursorIndex: () => {
      const editor = view.current!;
      return editor.state.doc.lineAt(editor.state.selection.main.head).number - 1;
    },
    goToLine: (line: number) => {
      const editor = view.current!;
      const target = editor.state.doc.line(Math.min(Math.max(line + 1, 1), editor.state.doc.lines));
      editor.dispatch({ selection: { anchor: target.from }, effects: EditorView.scrollIntoView(target.from, { y: "start", yMargin: 80 }) });
      editor.focus();
    },
    linkTo: (title: string) => {
      const editor = view.current!;
      const { from, to } = editor.state.selection.main;
      const picked = editor.state.sliceDoc(from, to).replace(/\s+/g, " ").trim();
      const link = picked && picked.toLowerCase() !== title.toLowerCase() && !/[[\]|]/.test(picked) ? `[[${title}|${picked}]]` : `[[${title}]]`;
      editor.dispatch({ changes: { from, to, insert: link }, selection: { anchor: from + link.length } });
      editor.focus();
    },
    docText: () => view.current!.state.doc.toString(),
    selection: () => {
      const { from, to } = view.current!.state.selection.main;
      return { from, to };
    },
    mark: (range) => {
      const editor = view.current!;
      const effects: StateEffect<unknown>[] = [setMark.of(range)];
      if (range && editor.dom.offsetParent && range.from < editor.state.doc.length) {
        effects.push(EditorView.scrollIntoView(range.from, { y: "nearest", yMargin: 120 }));
      }
      editor.dispatch({ effects });
    },
    cut: () => {
      const editor = view.current!;
      const { from, to } = editor.state.selection.main;
      if (from === to) return;
      void navigator.clipboard.writeText(editor.state.sliceDoc(from, to)).then(() => {
        editor.dispatch({ changes: { from, to }, userEvent: "delete.cut" });
        editor.focus();
      });
    },
    copy: () => {
      const editor = view.current!;
      const { from, to } = editor.state.selection.main;
      if (from !== to) void navigator.clipboard.writeText(editor.state.sliceDoc(from, to));
      editor.focus();
    },
    paste: () => {
      const editor = view.current!;
      void navigator.clipboard.readText().then(
        (text) => {
          editor.dispatch(editor.state.replaceSelection(text), { userEvent: "input.paste", scrollIntoView: true });
          editor.focus();
        },
        () => editor.focus(), // the system may refuse; Ctrl+V still works
      );
    },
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
    insertBlock: (block: string) => {
      const editor = view.current!;
      const { doc, selection, lineBreak } = editor.state;
      const line = doc.lineAt(selection.main.head);
      const filled = (n: number) => n >= 1 && n <= doc.lines && doc.line(n).text.trim() !== "";
      const empty = line.text.trim() === "";
      const before = empty ? (filled(line.number - 1) ? ["", ""] : [""]) : [line.text, "", ""];
      // The cursor goes to an empty paragraph below, ready for more writing.
      const start = [before.join(lineBreak) + block, "", ""].join(lineBreak);
      const end = filled(line.number + 1) ? lineBreak : "";
      editor.dispatch({
        changes: { from: line.from, to: line.to, insert: editor.state.toText(start + end) },
        // A line break is one position in the editor, however it is written.
        selection: { anchor: line.from + editor.state.toText(start).length },
        scrollIntoView: true,
        userEvent: "input",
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
