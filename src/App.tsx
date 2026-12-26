import { listen as onEvent } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as app from "./bookApp";
import { Appearance } from "./components/Appearance";
import { ContextMenu } from "./components/ContextMenu";
import { Comments } from "./components/Comments";
import { Dialog } from "./components/Dialog";
import { Editor, type EditorHandle, type Format } from "./components/Editor";
import { History } from "./components/History";
import { closeMenu, Menu } from "./components/Menu";
import { ReaderBar } from "./components/ReaderBar";
import { SidebarResizer } from "./components/SidebarResizer";
import { PrintBook } from "./components/PrintBook";
import { Sidebar } from "./components/Sidebar";
import { Preview, type PreviewHandle } from "./preview/Preview";
import { countWords } from "./session/words";
import { NOTES } from "./store/BookStore";
import { findNote } from "./notesIndex";
import { locate } from "./comments";
import { plainLine } from "./speech/text";
import { flatten, itemId } from "./parts";
import { scenes } from "./scenes";
import { reader, readAloud, saveAudio } from "./speech/readAloud";
import { Icon } from "./components/Icons";
import { setView, toggleFullscreen, useView, zoom, type Mode } from "./view";

const FORMATS: [Format, string, string, string][] = [
  ["bold", "B", "Bold (Ctrl+B)", "bold"],
  ["italic", "I", "Italic (Ctrl+I)", "italic"],
  ["strike", "S", "Strikethrough", "strike"],
  ["heading", "H", "Heading: press again for a smaller one, then none", ""],
  ["quote", "❝", "Quotation", ""],
  ["bullet", "•", "Bullet list", ""],
  ["number", "1.", "Numbered list", ""],
  ["link", "🔗", "Web link (Ctrl+K)", ""],
  ["code", "‹›", "Code", ""],
];

const MODES: [Mode, string][] = [["read", "Read"], ["write", "Write"], ["split", "Split"]];
const STATUS = { saved: "Saved", unsaved: "Unsaved", saving: "Saving…", conflict: "Conflict", error: "Save failed" };

export default function App() {
  const { book, chapters, parts, notes, mentions, comments, autosave, notice, info, backupError, find } = app.useApp();
  const session = useSyncExternalStore(app.session.subscribe, app.session.snapshot);
  const editor = useRef<EditorHandle>(null);
  const preview = useRef<PreviewHandle>(null);
  const [text, setText] = useState("");
  const [history, setHistory] = useState({ undo: false, redo: false });
  const words = useMemo(() => countWords(text), [text]);
  const index = chapters.findIndex((c) => c.id === session.id);
  const chapter = chapters[index];
  const flat = flatten(chapters, parts);
  const flatIndex = flat.findIndex((i) => itemId(i) === chapter?.id);
  const sceneList = useMemo(() => (chapter ? scenes(text) : []), [chapter, text]);
  const fixedNote = NOTES.find((n) => n.id === session.id);
  const bibleNote = notes.find((n) => n.id === session.id);
  const note = fixedNote ?? bibleNote;
  /** Heading of whatever is open, chapter or note. */
  const heading = chapter ? `Chapter ${chapter.number}: ${chapter.title}` : note?.title;
  const { mode, sidebar, focus, fullscreen } = useView();
  const writing = mode !== "read";
  const spoken = useSyncExternalStore(reader.subscribe, reader.snapshot);
  /** Whether the sentence being read can be shown in the editor (it can't if the text came from the preview). */
  const markEditor = useRef(true);
  const [context, setContext] = useState<{ x: number; y: number; from: number; to: number; text: string; inEditor: boolean } | null>(null);

  // Reading stops when another chapter is shown, and the sentence read is marked in the editor.
  useEffect(() => reader.stop(), [session.id, session.generation]);
  useEffect(() => {
    const reading = spoken.state !== "idle" && spoken.state !== "error";
    editor.current?.mark(markEditor.current && reading ? spoken.range : null);
    preview.current?.mark(reading ? { text: spoken.text, nth: spoken.nth } : null);
  }, [spoken.state, spoken.unit, spoken.range, mode]);

  // Underline the commented passages, in the editor and (for those that can be found) the preview.
  const commentPlaces = useMemo(() => comments.filter((c) => !c.resolved).flatMap((c) => locate(text, c) ?? []), [comments, text]);
  const commentQuotes = useMemo(
    () =>
      comments.filter((c) => !c.resolved).flatMap((c) => {
        const at = locate(text, c);
        if (!at) return [];
        const plain = c.quote.split("\n").flatMap((l) => plainLine(l)?.text ?? []).join(" ");
        let nth = 0;
        for (let i = text.indexOf(c.quote); i >= 0 && i < at.from; i = text.indexOf(c.quote, i + 1)) nth++;
        return plain ? [{ text: plain, nth }] : [];
      }),
    [comments, text],
  );
  useEffect(() => {
    editor.current?.markComments(commentPlaces);
    preview.current?.markComments(commentQuotes);
  }, [commentPlaces, commentQuotes, mode, session.generation]);

  const addCommentHere = () => {
    const ed = editor.current;
    if (!ed) return;
    const { from, to } = ed.selection();
    void app.addComment(ed.docText(), from, to);
  };
  const goToComment = (from: number, to: number) => {
    if (useView.getState().mode === "read") setView({ mode: "write" });
    requestAnimationFrame(() => editor.current?.goTo(from, to));
  };

  /** The selected text, or from the cursor to the end of the chapter. */
  const listen = () => {
    const ed = editor.current;
    if (!ed) return;
    const doc = ed.docText();
    const { from, to } = ed.selection();
    const picked = useView.getState().mode === "read" ? (window.getSelection()?.toString() ?? "").trim() : "";
    markEditor.current = !picked;
    if (picked) void readAloud(picked);
    else if (from !== to) void readAloud(doc.slice(from, to), from);
    else void readAloud(doc.slice(from), from);
  };

  useLayoutEffect(() => setText(session.loaded), [session.generation]);

  // Runs after the editor has taken in a newly opened chapter.
  useEffect(() => {
    if (!find) return;
    if (useView.getState().mode === "read") setView({ mode: "write" });
    requestAnimationFrame(() => editor.current?.reveal(find.text));
  }, [find]);

  // In Split view the preview follows the editor, never the other way round,
  // so it can still be scrolled on its own.
  const followScroll = () => {
    if (useView.getState().mode !== "split" || !editor.current) return;
    const { line, at } = editor.current.scrollPlace();
    preview.current?.follow(line, at);
  };
  const followCursor = () => {
    if (useView.getState().mode !== "split") return;
    const line = editor.current?.cursorLine() ?? null;
    if (line !== null) preview.current?.reveal(line);
    else followScroll();
  };
  // Waits for the editor to have laid itself out.
  const followSoon = () => void requestAnimationFrame(followCursor);
  useEffect(followSoon, [mode]);

  // Recount shortly after typing pauses, not on every key.
  const recount = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onEdit = (getText: () => string) => {
    app.session.edit(getText);
    clearTimeout(recount.current);
    recount.current = setTimeout(() => setText(app.session.text), 300);
  };

  useEffect(() => {
    void app.reopenLastBook();
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void app.save();
      }
      const step = ({ "+": 1, "=": 1, "-": -1, _: -1, "0": 0 } as const)[e.key as "+"];
      if ((e.ctrlKey || e.metaKey) && step !== undefined) {
        e.preventDefault();
        zoom(step);
        return;
      }
      if (app.useApp.getState().prompt || app.useApp.getState().history) return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setView({ sidebar: true, focus: false });
        app.toggleSearch(true);
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        setView({ sidebar: true, focus: false });
        app.toggleReplace(true);
      } else if (e.ctrlKey || e.metaKey) {
        const chosen = MODES[Number(e.key) - 1];
        if (chosen) setView({ mode: chosen[0] });
        else if (e.key === "\\") setView({ sidebar: !useView.getState().sidebar });
        else return;
        e.preventDefault();
      } else if (e.key === "F11") {
        e.preventDefault();
        void toggleFullscreen();
      } else if (e.key === "F9") {
        e.preventDefault();
        setView({ focus: !useView.getState().focus });
      } else if (e.key === "Escape" && useView.getState().focus) {
        setView({ focus: false });
      }
    };
    window.addEventListener("keydown", onKey);
    // Ctrl and the mouse wheel (or a touchpad pinch). Small movements add up.
    let turned = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      turned += e.deltaY;
      if (Math.abs(turned) < 50) return;
      zoom(turned < 0 ? 1 : -1);
      turned = 0;
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    // Closing the window must not lose text.
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      if (!(await app.prepareToClose())) event.preventDefault();
    });
    // Pictures dragged in from the file manager go in at the cursor.
    const stopDrops = onEvent<string[]>("images-dropped", (e) => {
      if (!app.session.state.id || !editor.current) {
        app.showNotice("Open a chapter first, then drop the picture into it.");
        return;
      }
      if (useView.getState().mode === "read") setView({ mode: "write" });
      void app.insertDroppedImages(e.payload, (markdown) => editor.current?.insertBlock(markdown));
    });
    const stopBackups = app.startBackups();
    const stopWatching = app.startWatching();
    return () => {
      stopBackups();
      stopWatching();
      void stopDrops.then((stop) => stop());
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", onWheel);
      void unlisten.then((stop) => stop());
    };
  }, []);

  if (!book) {
    return (
      <main className="welcome">
        <h1>Lekhani</h1>
        <p className="muted">A quiet place to write your book.</p>
        <div className="buttons">
          <button className="primary" onClick={app.newBook}>New book…</button>
          <button onClick={app.openBook}>Open book…</button>
          <button onClick={app.openGuide} title="A book that shows what Lekhani can do">User guide</button>
        </div>
        {notice && <p className="notice" role="alert">{notice}</p>}
        <Dialog />
      </main>
    );
  }

  const status = <span className={`status ${session.status}`} role="status">{STATUS[session.status]}</span>;

  return (
    <div className={`app${sidebar && !focus ? "" : " alone"}`}>
      {sidebar && !focus && <Sidebar currentId={session.id} liveWords={words} />}
      {sidebar && !focus && <SidebarResizer />}
      <main className="work">
        {focus ? (
          <div className="focus-bar">
            <span className="muted">{words.toLocaleString()} words</span>
            {heading && status}
            <button onClick={() => setView({ focus: false })} title="Esc">Exit focus</button>
          </div>
        ) : (
          <header className="toolbar">
            <button className="icon" aria-label="Sidebar" aria-pressed={sidebar} title="Show or hide the sidebar (Ctrl+\)" onClick={() => setView({ sidebar: !sidebar })}><Icon name="sidebar" /></button>
            {MODES.map(([value, label], i) => (
              <button key={value} className="icon" aria-label={label} aria-pressed={mode === value} title={`${label} (Ctrl+${i + 1})`} onClick={() => setView({ mode: value })}><Icon name={value} /></button>
            ))}
            <button className="icon" aria-label="Focus" title="Focus: hide everything but the text (F9)" onClick={() => setView({ focus: true })}><Icon name="focus" /></button>
            <button className="icon" aria-label="Full screen" aria-pressed={fullscreen} title="Fill the whole screen with the window (F11)" onClick={() => void toggleFullscreen()}><Icon name={fullscreen ? "exitFullscreen" : "fullscreen"} /></button>
            <Appearance />
            {heading && (
              <button className="icon" aria-label="Listen" title="Listen: read aloud the selected text, or from the cursor to the end" disabled={spoken.state !== "idle" && spoken.state !== "error"} onClick={listen}>
                <Icon name="listen" />
              </button>
            )}
            <span className="spacer" />
            {heading && (
              <>
                {writing && (
                  <>
                    <button className="icon" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.undo} onClick={() => editor.current?.undo()}><Icon name="undo" /></button>
                    <button className="icon" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!history.redo} onClick={() => editor.current?.redo()}><Icon name="redo" /></button>
                    <button className="icon" aria-label="Insert image" title="Insert image…" onClick={() => app.insertImage((markdown) => editor.current?.insertBlock(markdown))}>
                      <Icon name="image" />
                    </button>
                  </>
                )}
                {chapter && writing && (
                  <Menu key={`scenes-${chapter.id}`} label={<Icon name="scenes" />} title="Scenes of this chapter" className="scenes-menu">
                    {sceneList.length === 0 && <p className="muted">Nothing written yet.</p>}
                    {sceneList.map((s, i) => (
                      <button key={s.line} onClick={(e) => { closeMenu(e); editor.current?.goToLine(s.line); }}>
                        <span className="muted">{i + 1}.</span> {s.start} <span className="muted">{s.words.toLocaleString()}</span>
                      </button>
                    ))}
                    {sceneList.length > 0 && <p className="muted hint">Scenes are split by a line of ---</p>}
                  </Menu>
                )}
                <Comments menuKey={`comments-${session.id}`} comments={comments} text={text} onAdd={addCommentHere} onGo={goToComment} />
                {writing && (
                  <Menu key={`link-${session.id}`} label={<Icon name="link" />} title="Link to a note: character, place or other" className="link-menu">
                    {[...NOTES, ...notes].map((n) => (
                      <button key={n.id} onClick={(e) => { closeMenu(e); editor.current?.linkTo(n.title); }}>{n.title}</button>
                    ))}
                    <p className="muted hint">Selected words stay as the words shown. Ctrl+click a link to open it.</p>
                  </Menu>
                )}
                {note && mentions.length > 0 && (
                  <Menu key={`mentions-${note.id}`} label={`Linked from ${mentions.length}`} title="The chapters that link to this note" className="scenes-menu">
                    {mentions.map((m) => (
                      <button key={m.id} onClick={(e) => { closeMenu(e); void app.selectChapter(m.id); }}>
                        <span className="muted">{m.number}.</span> {m.title}
                      </button>
                    ))}
                  </Menu>
                )}
                {bibleNote && (
                  <Menu key={`note-${bibleNote.id}`} label="⋯" title="More note actions" className="actions-menu">
                    <button onClick={(e) => { closeMenu(e); void app.renameNote(bibleNote); }}>Rename…</button>
                    <button className="danger" onClick={(e) => { closeMenu(e); void app.deleteNote(bibleNote); }}>Delete note…</button>
                  </Menu>
                )}
                <span className="muted">{words.toLocaleString()} words</span>
                {status}
                <label>
                  <input type="checkbox" checked={autosave} onChange={(e) => app.setAutosave(e.target.checked)} /> Autosave
                </label>
                <button className="primary icon" aria-label="Save" title="Save (Ctrl+S)" disabled={session.status === "saved" || session.status === "saving"} onClick={app.save}><Icon name="save" /></button>
                <button className="icon" aria-label="History" title="History: earlier versions of this text" onClick={app.openHistory}><Icon name="history" /></button>
                {chapter && (
                  <>
                    <button className="icon" aria-label="Insert after" onClick={() => app.addChapter(chapter.id)} title="Add a chapter after this one"><Icon name="insertAfter" /></button>
                    {/* A new menu for each chapter, so it never stays open over another. */}
                    <Menu key={chapter.id} label="⋯" title="More chapter actions" className="actions-menu">
                      <button onClick={(e) => { closeMenu(e); void app.renameChapter(chapter); }}>Rename…</button>
                      <button onClick={(e) => { closeMenu(e); void app.editDetails(chapter); }}>Status and synopsis…</button>
                      <button
                        onClick={(e) => {
                          closeMenu(e);
                          const at = editor.current?.imageAtCursor();
                          if (!at) app.showNotice("Put the cursor on the line of a picture first.");
                          else void app.editImagePlacement(at.markdown, (markdown) => editor.current?.replaceRange(at.from, at.to, markdown));
                        }}
                        title="Put the cursor on a picture's line first"
                      >
                        Image size and position…
                      </button>
                      <button onClick={(e) => { closeMenu(e); void saveAudio(editor.current?.docText() ?? "", chapter.title); }} title="Speak the whole chapter and save it as a WAV file">Save chapter as audio…</button>
                      <button disabled={flatIndex <= 0} onClick={() => app.stepChapter(chapter.id, -1)}>↑ Move up</button>
                      <button disabled={flatIndex < 0 || flatIndex === flat.length - 1} onClick={() => app.stepChapter(chapter.id, 1)}>↓ Move down</button>
                      <button onClick={(e) => { closeMenu(e); void app.addPart(chapter.id); }} title="This chapter and the ones after it in its part move into a new part">Start a part here…</button>
                      <button onClick={(e) => { closeMenu(e); void app.splitChapter(editor.current?.cursorIndex() ?? 0); }} title="The text from the cursor's line on becomes a new chapter after this one">Split chapter here…</button>
                      <button className="danger" onClick={(e) => { closeMenu(e); void app.trashChapter(chapter.id); }}>Remove to trash</button>
                    </Menu>
                  </>
                )}
              </>
            )}
          </header>
        )}
        {!focus && heading && writing && (
          <div className="format-bar" role="toolbar" aria-label="Formatting">
            {FORMATS.map(([kind, label, title, look]) => (
              <button key={kind} className={look} aria-label={title} title={title} onClick={() => editor.current?.format(kind)}>{label}</button>
            ))}
            <button aria-label="Scene break" title="Scene break: a line of ---" onClick={() => editor.current?.insertBlock("---")}>⁂</button>
          </div>
        )}
        {notice && <p className="notice" role="alert">{notice}</p>}
        {session.status === "conflict" && (
          <div className="notice" role="alert">
            This file was changed by another program.
            <button onClick={app.overwriteFile}>Keep my text</button>
            <button onClick={app.reloadFromDisk}>Load the file (drops my changes)</button>
          </div>
        )}
        {info && <p className="notice info" role="status">{info}</p>}
        {backupError && <p className="notice" role="alert">Backup failed: {backupError}</p>}
        {session.warning && <p className="notice" role="alert">{session.warning}</p>}
        {session.status === "error" && <p className="notice" role="alert">Could not save: {session.error}</p>}
        <ReaderBar />
        {heading && mode === "write" && <h1 className="heading">{heading}</h1>}
        <div
          className={`panes ${mode}`}
          hidden={!heading}
          onContextMenu={(e) => {
            // Only with words selected, so the usual menu (and spelling suggestions) stays otherwise.
            const inEditor = !!(e.target as Element).closest(".editor");
            const ed = editor.current;
            if (!ed) return;
            const { from, to } = inEditor ? ed.selection() : { from: 0, to: 0 };
            const text = inEditor ? ed.docText().slice(from, to) : (window.getSelection()?.toString() ?? "");
            if (!text.trim()) return;
            e.preventDefault();
            setContext({ x: e.clientX, y: e.clientY, from, to, text, inEditor });
          }}
        >
          {/* Kept mounted so there is only ever one editor. */}
          <div className="page" hidden={!writing}>
            <Editor
              ref={editor}
              text={session.loaded}
              generation={session.generation}
              onEdit={onEdit}
              onHistory={(undo, redo) => setHistory({ undo, redo })}
              onScroll={followScroll}
              onCursor={followSoon}
              onPasteProblem={(types) =>
                app.showNotice(
                  types.length
                    ? `There is no picture Lekhani can read on the clipboard. It holds: ${types.join(", ")}. If you copied a picture file, drag it onto the window instead.`
                    : "The clipboard is empty, or the system would not give Lekhani its contents. If you copied a picture file, drag it onto the window instead.",
                )
              }
              onPasteFiles={(lines, text) =>
                void app.insertPastedFiles(lines, (markdown) => editor.current?.insertBlock(markdown), () => editor.current?.insertText(text))
              }
              onPasteImage={(file) => void app.insertPastedImage(file, (markdown) => editor.current?.insertBlock(markdown))}
              imageSrc={(name) => app.imageUrl(book.path, name)}
              hasNote={(title) => !!findNote(title, notes)}
              onFollowLink={(target) => {
                const found = findNote(target, notes);
                if (found) void app.openNote(found.id);
                else app.showNotice(`There is no note called “${target}”. Add it from the sidebar.`);
              }}
            />
          </div>
          {heading && mode !== "write" && (
            <Preview
              ref={preview}
              onRender={followSoon}
              key={session.generation}
              bookPath={book.path}
              bookTitle={book.title}
              heading={heading}
              text={text}
              figures={book.numberFigures && chapter ? chapter.number : undefined}
              smart={book.smartPunctuation}
            />
          )}
        </div>
        {!heading && (
          <p className="empty muted">{chapters.length ? "Select a chapter." : "Add your first chapter to begin."}</p>
        )}
      </main>
      {context && (
        <ContextMenu
          x={context.x}
          y={context.y}
          onClose={() => setContext(null)}
          items={[
            { label: "Cut", disabled: !context.inEditor, run: () => editor.current?.cut() },
            { label: "Copy", run: () => (context.inEditor ? editor.current?.copy() : void navigator.clipboard.writeText(context.text)) },
            { label: "Paste", disabled: !context.inEditor, run: () => editor.current?.paste() },
            { label: "Comment…", disabled: !context.inEditor, run: () => void app.addComment(editor.current?.docText() ?? "", context.from, context.to) },
            { label: "Save audio…", run: () => void saveAudio(context.text.trim(), "Selection") },
            {
              label: "Read aloud",
              run: () => {
                markEditor.current = context.inEditor;
                void readAloud(context.text.trim(), context.inEditor ? context.from : 0);
              },
            },
          ]}
        />
      )}
      <History />
      <Dialog />
      <PrintBook />
    </div>
  );
}
