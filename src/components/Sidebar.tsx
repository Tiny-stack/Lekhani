import { setupSpeech, turnOffSpeech } from "../speech/readAloud";
import { useSpeech } from "../speech/settings";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import * as app from "../bookApp";
import { flatten, followed, itemId, partLabel } from "../parts";
import { NOTES, type ChapterMeta, type NoteKind, type PartMeta } from "../store/BookStore";
import { closeMenu, Menu } from "./Menu";
import { Search } from "./Search";
import { Replace } from "./Replace";

const GROUPS: { kind: NoteKind; label: string }[] = [
  { kind: "character", label: "Characters" },
  { kind: "place", label: "Places" },
  { kind: "note", label: "Other notes" },
];

function PartRow({ part, number, first, last }: { part: PartMeta; number: number; first: boolean; last: boolean }) {
  // A heading can be dropped on, so a chapter can become the first of its part, but not dragged.
  const sortable = useSortable({ id: part.id, disabled: { draggable: true } });
  return (
    <li
      ref={sortable.setNodeRef}
      className="part-row"
      style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
    >
      <span className="part-title">{partLabel(number, part.title)}</span>
      <Menu key={part.id} label="⋯" title={`Part ${number} actions`} className="actions-menu">
        <button onClick={(e) => { closeMenu(e); void app.renamePart(part); }}>Rename…</button>
        <button disabled={first} onClick={(e) => { closeMenu(e); void app.movePart(part, -1); }}>↑ Move up</button>
        <button disabled={last} onClick={(e) => { closeMenu(e); void app.movePart(part, 1); }}>↓ Move down</button>
        <button className="danger" onClick={(e) => { closeMenu(e); void app.deletePart(part); }}>Remove heading</button>
      </Menu>
    </li>
  );
}

function Row({ chapter, words, current }: { chapter: ChapterMeta; words: number; current: boolean }) {
  const sortable = useSortable({ id: chapter.id });
  return (
    <li
      ref={sortable.setNodeRef}
      className={`row${current ? " current" : ""}${sortable.isDragging ? " dragging" : ""}`}
      style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
    >
      <button
        className="grip"
        ref={sortable.setActivatorNodeRef}
        {...sortable.attributes}
        {...sortable.listeners}
        aria-label={`Reorder ${chapter.title}`}
        title="Drag, or press Space and use the arrow keys"
      >
        ⠿
      </button>
      <button className="chapter" title={chapter.synopsis || undefined} aria-current={current} onClick={() => app.selectChapter(chapter.id)}>
        <span className="number">{chapter.number}</span>
        <span className="title">{chapter.title}</span>
        {chapter.comments > 0 && <span className="badge" title={`${chapter.comments} open comment${chapter.comments === 1 ? "" : "s"}`}>💬{chapter.comments}</span>}
        {chapter.status && <span className={`dot ${chapter.status}`} role="img" aria-label={chapter.status} title={chapter.status} />}
        <span className="count">{chapter.missing ? "missing" : words.toLocaleString()}</span>
      </button>
    </li>
  );
}

export function Sidebar({ currentId, liveWords }: { currentId: string | null; liveWords: number }) {
  const { book, chapters, parts, notes, trash, search, replacing, lastBackup, progress } = app.useApp();
  const speechOn = useSpeech((s) => s.enabled);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  if (!book) return null;
  const words = (c: ChapterMeta) => (c.id === currentId ? liveWords : c.words);
  const items = flatten(chapters, parts);
  const total = chapters.reduce((sum, c) => sum + words(c), 0);
  const saved = chapters.reduce((sum, c) => sum + c.words, 0);
  // What was written today, as recorded, plus what has been typed since.
  const today = Math.max(0, (progress?.today ?? 0) + total - saved);

  return (
    <aside className="sidebar">
      <button className="book-title" onClick={app.renameBook} title="Rename book">
        {book.title}
      </button>
      <div className="sidebar-buttons">
        <button className="primary" onClick={() => app.addChapter()}>+ New chapter</button>
        <button aria-pressed={!!search} onClick={() => app.toggleSearch()} title="Search the book (Ctrl+Shift+F)">Search</button>
        <button aria-pressed={replacing} onClick={() => app.toggleReplace()} title="Find and replace in the book">Replace</button>
        <Menu label="⋯" title="Import, open or create a book" className="actions-menu">
          <button onClick={(e) => { closeMenu(e); void app.editGoals(); }}>Writing goals…</button>
          <button onClick={(e) => { closeMenu(e); void app.editFront(); }}>Title page…</button>
          <button onClick={(e) => { closeMenu(e); void app.editMatter(); }} title="Copyright, dedication, epigraph, author’s note, acknowledgments, about the author">Front and back matter…</button>
          <button onClick={(e) => { closeMenu(e); void app.addPart(); }}>New part…</button>
          <button onClick={(e) => { closeMenu(e); void app.importChapters(); }}>Import chapters…</button>
          <button onClick={(e) => { closeMenu(e); void app.setNumberFigures(!book?.numberFigures); }} title="Captions begin Figure 2.1, 2.2… within each chapter">{book?.numberFigures ? "Stop numbering figures" : "Number figures"}</button>
          <button onClick={(e) => { closeMenu(e); void app.setSmartPunctuation(!book?.smartPunctuation); }} title="Curly quotes “ ”, – and … in the preview, print, EPUB and Word. The Markdown stays as typed">{book?.smartPunctuation ? "Straight quotes" : "Curly quotes"}</button>
          <button onClick={(e) => { closeMenu(e); void app.removeUnusedImages(); }} title="Delete pictures that no chapter uses">Unused images…</button>
          <button onClick={(e) => { closeMenu(e); void app.agentAccess(); }} title="Let Claude Code, Codex or another agent work on this book">Agent access…</button>
          <button onClick={(e) => { closeMenu(e); void app.writeAgentInstructions(); }} title="Rules for AI tools that work on the book's files">Agent instructions…</button>
          <button onClick={(e) => { closeMenu(e); void setupSpeech(); }} title="Choose the speech server and voice">Read aloud settings…</button>
          {speechOn && <button onClick={(e) => { closeMenu(e); turnOffSpeech(); }}>Turn off read aloud</button>}
          <button onClick={(e) => { closeMenu(e); void app.openBook(); }}>Open book…</button>
          <button onClick={(e) => { closeMenu(e); void app.openGuide(); }} title="A book that shows what Lekhani can do">User guide</button>
          <button onClick={(e) => { closeMenu(e); void app.newBook(); }}>New book…</button>
        </Menu>
      </div>

      {search && <Search />}
      {replacing && <Replace />}
      <div className="scroll" hidden={!!search || replacing}>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id) return;
            const id = String(active.id);
            const from = items.findIndex((i) => itemId(i) === id);
            const to = items.findIndex((i) => itemId(i) === over.id);
            if (from < 0 || to < 0) return;
            // Where it lands in the list shows what it follows: a chapter, a part heading, or nothing.
            const order = arrayMove(items, from, to);
            void app.moveChapterAfter(id, followed(order, id, to));
          }}
        >
          <SortableContext items={items.map(itemId)} strategy={verticalListSortingStrategy}>
            <ol className="chapters">
              {items.map((item) =>
                item.kind === "part" ? (
                  <PartRow key={item.part.id} part={item.part} number={item.number} first={item.number === 1} last={item.number === parts.length} />
                ) : (
                  <Row key={item.chapter.id} chapter={item.chapter} words={words(item.chapter)} current={item.chapter.id === currentId} />
                ),
              )}
            </ol>
          </SortableContext>
        </DndContext>

        <section className="notes">
          <h2>Notes</h2>
          {NOTES.map((note) => (
            <button key={note.id} aria-current={note.id === currentId} onClick={() => app.selectChapter(note.id)}>
              ✎ {note.title}
            </button>
          ))}
          {GROUPS.map(({ kind, label }) => {
            const mine = notes.filter((n) => n.kind === kind);
            return (
              <details key={kind} className="bible" open={mine.length > 0 || undefined}>
                <summary>{label} ({mine.length})</summary>
                {mine.map((note) => (
                  <button key={note.id} aria-current={note.id === currentId} onClick={() => app.openNote(note.id)}>
                    {note.title}
                  </button>
                ))}
                <button className="add-note" onClick={() => app.addNote(kind)}>+ Add</button>
              </details>
            );
          })}
        </section>

        {trash.length > 0 && (
          <details className="trash">
            <summary>Trash ({trash.length})</summary>
            <ul>
              {trash.map((t) => (
                <li key={t.id}>
                  <span className="title">{t.title}</span>
                  <button onClick={() => app.restoreChapter(t.id)}>Restore</button>
                  <button className="danger" onClick={() => app.deleteChapter(t)}>Delete</button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <footer>
        {progress && (book.dailyGoal > 0 || book.target > 0 || progress.streak > 0) && (
          <div className="goals" role="group" aria-label="Writing goals">
            {book.dailyGoal > 0 && (
              <>
                <span>
                  Today {today.toLocaleString()} of {book.dailyGoal.toLocaleString()} words{today >= book.dailyGoal ? " ✓" : ""}
                </span>
                <progress max={book.dailyGoal} value={Math.min(today, book.dailyGoal)} aria-label="Today's goal" />
              </>
            )}
            {progress.streak > 0 && <span>{progress.streak} day{progress.streak === 1 ? "" : "s"} in a row</span>}
            {book.target > 0 && (
              <>
                <span>
                  Book {total.toLocaleString()} of {book.target.toLocaleString()} words
                  {total >= book.target ? " ✓" : ""}
                </span>
                <progress max={book.target} value={Math.min(total, book.target)} aria-label="Book goal" />
              </>
            )}
            {book.deadline && progress.daysLeft !== null && (
              <span>
                {progress.daysLeft >= 1
                  ? `${progress.daysLeft} day${progress.daysLeft === 1 ? "" : "s"} left${progress.perDay ? ` · ${progress.perDay.toLocaleString()} words a day` : ""}`
                  : "Deadline passed"}
              </span>
            )}
          </div>
        )}
        <span>
          {chapters.length} {chapters.length === 1 ? "chapter" : "chapters"} · {total.toLocaleString()} words
        </span>
        <div className="numbering" role="group" aria-label="Number chapters from">
          <span>Number chapters from</span>
          {([0, 1] as const).map((start) => (
            <button key={start} aria-pressed={book.chapterStart === start} onClick={() => app.setChapterStart(start)}>
              {start}
            </button>
          ))}
        </div>
        <div className="export" role="group" aria-label="Export">
          <span>Export as</span>
          <button onClick={app.exportBook} title="Export the book as one Markdown file">Markdown</button>
          <button onClick={app.exportEpub} title="Export the book as an EPUB e-book">EPUB</button>
          <button onClick={app.exportDocx} title="Export the book as a Word document">Word</button>
        </div>
        <div className="actions">
          <button onClick={app.printBook} title="Print the book, or save it as a PDF">Print / PDF</button>
          <button onClick={app.backUpNow} title="Backups are kept in the book's backups folder">Back up</button>
        </div>
        {lastBackup && (
          <span className="backed-up" role="status">
            Backed up at {lastBackup.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
          </span>
        )}
      </footer>
    </aside>
  );
}
