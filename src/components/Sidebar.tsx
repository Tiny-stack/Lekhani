import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import * as app from "../app";
import { NOTES, type ChapterMeta } from "../store/BookStore";
import { Search } from "./Search";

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
      <button className="chapter" aria-current={current} onClick={() => app.selectChapter(chapter.id)}>
        <span className="number">{chapter.number}</span>
        <span className="title">{chapter.title}</span>
        <span className="count">{chapter.missing ? "missing" : words.toLocaleString()}</span>
      </button>
    </li>
  );
}

export function Sidebar({ currentId, liveWords }: { currentId: string | null; liveWords: number }) {
  const { book, chapters, trash, search, lastBackup } = app.useApp();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  if (!book) return null;
  const words = (c: ChapterMeta) => (c.id === currentId ? liveWords : c.words);
  const total = chapters.reduce((sum, c) => sum + words(c), 0);

  return (
    <aside className="sidebar">
      <button className="book-title" onClick={app.renameBook} title="Rename book">
        {book.title}
      </button>
      <div className="buttons">
        <button className="primary" onClick={() => app.addChapter()}>+ New chapter</button>
        <button aria-pressed={!!search} onClick={() => app.toggleSearch()} title="Search the book (Ctrl+Shift+F)">Search</button>
        <button onClick={app.openBook}>Open…</button>
        <button onClick={app.newBook}>New book…</button>
      </div>

      {search && <Search />}
      <div className="scroll" hidden={!!search}>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (over) void app.moveChapter(String(active.id), chapters.findIndex((c) => c.id === over.id));
          }}
        >
          <SortableContext items={chapters.map((c) => c.id)} strategy={verticalListSortingStrategy}>
            <ol className="chapters">
              {chapters.map((c) => (
                <Row key={c.id} chapter={c} words={words(c)} current={c.id === currentId} />
              ))}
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
        <span>
          {chapters.length} {chapters.length === 1 ? "chapter" : "chapters"} · {total.toLocaleString()} words
        </span>
        <label>
          Number from{" "}
          <select value={book.chapterStart} onChange={(e) => app.setChapterStart(Number(e.target.value) as 0 | 1)}>
            <option value={0}>0</option>
            <option value={1}>1</option>
          </select>
        </label>
        <div className="buttons">
          <button onClick={app.exportBook}>Export .md</button>
          <button onClick={app.printBook}>Print / PDF</button>
          <button onClick={app.backUpNow} title="Backups are kept in the book's backups folder">Back up now</button>
        </div>
        {lastBackup && <span role="status">Backed up {lastBackup.toLocaleTimeString()}</span>}
      </footer>
    </aside>
  );
}
