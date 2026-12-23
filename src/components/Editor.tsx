import { defaultKeymap, history, historyKeymap, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { Strikethrough, Table } from "@lezer/markdown";
import { live } from "./live";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState, StateEffect, StateField } from "@codemirror/state";
import { useView } from "../view";
import { Decoration, drawSelection, EditorView, keymap, lineNumbers, placeholder } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { lines as formatLines, link as formatLink, wrap, type Edit, type LineStyle } from "../format";
import { IMAGE, pastedFileLines } from "../preview/images";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

export type Format = "bold" | "italic" | "strike" | "code" | "link" | LineStyle;

export interface EditorHandle {
  /** Applies a formatting tool to the selection, or the line the cursor is on. */
  format(kind: Format): void;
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
  /** Underlines the places that have comments. */
  markComments(places: { from: number; to: number }[]): void;
  /** Selects a range and brings it to the middle of the screen. */
  goTo(from: number, to: number): void;
  /** The picture written on the cursor's line: where it is and its Markdown. Null if there is none. */
  imageAtCursor(): { from: number; to: number; markdown: string } | null;
  /** Replaces a range of the text. */
  replaceRange(from: number, to: number, text: string): void;
  /** Inserts text at the cursor, replacing the selection. */
  insertText(text: string): void;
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
  /** A picture was pasted. */
  onPasteImage(file: File): void;
  /** Text that names picture files was pasted (a file manager's Copy); `text` is what to insert if they are not usable. */
  onPasteFiles(lines: string[], text: string): void;
  /** Something was pasted that holds no text and no picture the app can read; `types` is what it holds. */
  onPasteProblem(types: string[]): void;
  /** Ctrl or Cmd and a click on [[a link]]. */
  onFollowLink(target: string): void;
  /** Where a picture in the book's images folder can be loaded from. */
  imageSrc?(name: string): string;
  /** Whether a note has this title, to tell a link that leads somewhere from one that does not. */
  hasNote?(title: string): boolean;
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

const setComments = StateEffect.define<{ from: number; to: number }[]>();
/** The places that have comments. They follow the text as it is edited. */
const commented = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    value = value.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setComments)) continue;
      const len = tr.state.doc.length;
      const mark = Decoration.mark({ class: "commented" });
      value = Decoration.set(e.value.filter((p) => p.from < p.to && p.to <= len).map((p) => mark.range(p.from, p.to)), true);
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

/** A picture on the clipboard, if there is one: as a file, or as an item that is a file. */
export function imageIn(data: DataTransfer | null): File | null {
  if (!data) return null;
  const file = [...(data.files ?? [])].find((f) => f.type.startsWith("image/"));
  if (file) return file;
  for (const item of [...(data.items ?? [])]) {
    if (item.kind === "file" && item.type.startsWith("image/")) return item.getAsFile();
  }
  return null;
}

/** For systems that only hand pictures over through the newer clipboard interface. */
async function clipboardImage(): Promise<File | null> {
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => t.startsWith("image/"));
      if (type) return new File([await item.getType(type)], "pasted-image", { type });
    }
  } catch {
    // Not offered, or not allowed.
  }
  return null;
}

/** One CodeMirror view for the whole app; chapters are swapped into it. */
/** Line numbers can be switched on and off while a chapter is open. */
const numbers = new Compartment();
const numbersOn = (on: boolean) => (on ? lineNumbers() : []);
/** So can live writing, which hides the Markdown signs away from the cursor. */
const liveMode = new Compartment();

function formatView(editor: EditorView, kind: Format) {
  const { from, to } = editor.state.selection.main;
  const doc = editor.state.doc.toString();
  const edit: Edit =
    kind === "bold" ? wrap(doc, from, to, "**")
    : kind === "italic" ? wrap(doc, from, to, "*")
    : kind === "strike" ? wrap(doc, from, to, "~~")
    : kind === "code" ? wrap(doc, from, to, "`")
    : kind === "link" ? formatLink(doc, from, to)
    : formatLines(doc, from, to, kind);
  editor.dispatch({
    changes: { from: edit.from, to: edit.to, insert: edit.insert },
    selection: { anchor: edit.anchor, head: edit.head },
    userEvent: "input",
    scrollIntoView: true,
  });
  editor.focus();
}

export const Editor = forwardRef<EditorHandle, Props>(function Editor(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  /** Always asks for the newest address, because the book can change under the editor. */
  const pictureAt = (name: string) => latest.current.imageSrc?.(name);
  const noteExists = (title: string) => latest.current.hasNote?.(title) ?? true;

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

  const showNumbers = useView((v) => v.lineNumbers);
  useEffect(() => {
    view.current?.dispatch({ effects: numbers.reconfigure(numbersOn(showNumbers)) });
  }, [showNumbers]);

  const showLive = useView((v) => v.live);
  useEffect(() => {
    view.current?.dispatch({ effects: liveMode.reconfigure(live(showLive, pictureAt, noteExists)) });
  }, [showLive]);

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
          numbers.of(numbersOn(useView.getState().lineNumbers)),
          liveMode.of(live(useView.getState().live, pictureAt, noteExists)),
          keymap.of([
            { key: "Mod-b", run: (v) => (formatView(v, "bold"), true) },
            { key: "Mod-i", run: (v) => (formatView(v, "italic"), true) },
            { key: "Mod-k", run: (v) => (formatView(v, "link"), true) },
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          markdown({ extensions: [Strikethrough, Table] }),
          syntaxHighlighting(highlight),
          EditorView.lineWrapping,
          EditorView.domEventHandlers({
            paste: (event) => {
              // A copied screenshot or picture arrives as a file; pasted text does not.
              const file = imageIn(event.clipboardData);
              if (file) {
                event.preventDefault();
                latest.current.onPasteImage(file);
                return true;
              }
              const data = event.clipboardData;
              // Copying a file in a file manager puts its path on the clipboard, not its picture.
              const named = data ? pastedFileLines(data.getData("text/uri-list") || data.getData("text/plain")) : null;
              if (data && named) {
                event.preventDefault();
                latest.current.onPasteFiles(named, data.getData("text/plain"));
                return true;
              }
              if (data && (data.getData("text/plain") || data.getData("text/html"))) return false; // text: the editor pastes it
              // Nothing readable here. The picture may only be reachable the other way.
              event.preventDefault();
              const types = [...(data?.types ?? [])];
              void clipboardImage().then((found) => (found ? latest.current.onPasteImage(found) : latest.current.onPasteProblem(types)));
              return true;
            },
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
          commented,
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
    format: (kind) => formatView(view.current!, kind),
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
    markComments: (places) => view.current!.dispatch({ effects: setComments.of(places) }),
    goTo: (from, to) => {
      const editor = view.current!;
      editor.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: "center" }) });
      editor.focus();
    },
    imageAtCursor: () => {
      const editor = view.current!;
      const line = editor.state.doc.lineAt(editor.state.selection.main.head);
      const found = [...line.text.matchAll(IMAGE)];
      // The one the cursor is in, else the first on the line.
      const at = editor.state.selection.main.head - line.from;
      const pick = found.find((m) => at >= m.index && at <= m.index + m[0].length) ?? found[0];
      return pick ? { from: line.from + pick.index, to: line.from + pick.index + pick[0].length, markdown: pick[0] } : null;
    },
    replaceRange: (from, to, text) => {
      const editor = view.current!;
      editor.dispatch({ changes: { from, to, insert: text }, userEvent: "input" });
      editor.focus();
    },
    insertText: (text) => {
      const editor = view.current!;
      editor.dispatch(editor.state.replaceSelection(text), { userEvent: "input.paste", scrollIntoView: true });
      editor.focus();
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
