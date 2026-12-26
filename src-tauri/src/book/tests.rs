use super::*;
use tempfile::TempDir;

fn new_book() -> (TempDir, Book) {
    let dir = TempDir::new().unwrap();
    let book = Book::create(&dir.path().join("MyBook"), "My Book").unwrap();
    (dir, book)
}

fn titles(book: &Book) -> Vec<String> {
    book.list_chapters().unwrap().into_iter().map(|c| c.title).collect()
}

/// Appends chapters in order and returns their ids.
fn add(book: &Book, names: &[&str]) -> Vec<String> {
    let mut ids: Vec<String> = Vec::new();
    for name in names {
        let after = ids.last().map(String::as_str);
        ids.push(book.create_chapter(name, after).unwrap());
    }
    ids
}

#[test]
fn creates_and_reopens_a_book() {
    let (_dir, book) = new_book();
    book.rename("  Renamed  ").unwrap();
    let again = Book::open(&book.root).unwrap();
    assert_eq!(again.info().unwrap().title, "Renamed");
    for folder in FOLDERS {
        assert!(book.root.join(folder).is_dir());
    }
}

#[test]
fn will_not_create_over_existing_files() {
    let dir = TempDir::new().unwrap();
    fs::write(dir.path().join("keep.txt"), "mine").unwrap();
    assert!(matches!(Book::create(dir.path(), "x"), Err(Error::Invalid(_))));
    assert_eq!(fs::read_to_string(dir.path().join("keep.txt")).unwrap(), "mine");
}

#[test]
fn inserts_moves_and_renumbers() {
    let (_dir, book) = new_book();
    let ids = add(&book, &["A", "C"]);
    book.create_chapter("B", Some(&ids[0])).unwrap();
    book.create_chapter("Start", None).unwrap();
    assert_eq!(titles(&book), ["Start", "A", "B", "C"]);

    book.move_chapter(&ids[1], None).unwrap();
    assert_eq!(titles(&book), ["C", "Start", "A", "B"]);
    book.move_chapter(&ids[1], Some(&ids[0])).unwrap();
    assert_eq!(titles(&book), ["Start", "A", "C", "B"]);

    let numbers = |b: &Book| -> Vec<u32> {
        b.list_chapters().unwrap().iter().map(|c| c.number).collect()
    };
    assert_eq!(numbers(&book), [1, 2, 3, 4]);
    book.set_chapter_start(0).unwrap();
    assert_eq!(numbers(&book), [0, 1, 2, 3]);
    assert!(book.set_chapter_start(2).is_err());
}

#[test]
fn failed_move_changes_nothing() {
    let (_dir, book) = new_book();
    let ids = add(&book, &["A", "B"]);
    let unknown = "0".repeat(32);
    assert!(book.move_chapter(&ids[0], Some(&unknown)).is_err());
    assert!(book.move_chapter(&ids[0], Some(&ids[0])).is_err());
    assert_eq!(titles(&book), ["A", "B"]);
}

#[test]
fn saves_text_and_counts_words() {
    let (_dir, book) = new_book();
    let id = &add(&book, &["A"])[0];
    let first = book.read_chapter(id).unwrap();
    let text = "# Heading\n\nOne two — three. नमस्ते दुनिया";
    let rev = book.save_chapter(id, text, &first.revision).unwrap().revision;
    let read = book.read_chapter(id).unwrap();
    assert_eq!((read.text.as_str(), &read.revision), (text, &rev));
    assert_eq!(book.list_chapters().unwrap()[0].words, 6);
}

#[test]
fn does_not_overwrite_outside_edits() {
    let (_dir, book) = new_book();
    let id = &add(&book, &["A"])[0];
    let read = book.read_chapter(id).unwrap();
    let path = book.file(CHAPTERS, id).unwrap();
    fs::write(&path, "edited elsewhere").unwrap();
    let result = book.save_chapter(id, "mine", &read.revision);
    assert!(matches!(result, Err(Error::Conflict(_))));
    assert_eq!(fs::read_to_string(&path).unwrap(), "edited elsewhere");

    fs::remove_file(&path).unwrap();
    let result = book.save_chapter(id, "mine", &read.revision);
    assert!(matches!(result, Err(Error::Conflict(_))));
    assert!(book.list_chapters().unwrap()[0].missing);

    // The writer can still choose to write the file again.
    book.save_chapter(id, "mine", "").unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), "mine");
}

#[test]
fn trashes_restores_and_deletes() {
    let (_dir, book) = new_book();
    let ids = add(&book, &["A", "B"]);
    book.save_chapter(&ids[0], "kept", &revision("")).unwrap();

    book.trash_chapter(&ids[0]).unwrap();
    assert_eq!(titles(&book), ["B"]);
    assert_eq!(book.list_trash().unwrap()[0].title, "A");
    assert!(book.read_chapter(&ids[0]).is_err());

    book.restore_chapter(&ids[0]).unwrap();
    assert_eq!(titles(&book), ["B", "A"]);
    assert_eq!(book.read_chapter(&ids[0]).unwrap().text, "kept");

    // Only trashed chapters can be deleted for good.
    assert!(book.delete_chapter(&ids[0]).is_err());
    book.trash_chapter(&ids[0]).unwrap();
    book.delete_chapter(&ids[0]).unwrap();
    assert!(book.list_trash().unwrap().is_empty());
    assert!(!book.file(TRASH, &ids[0]).unwrap().exists());
}

#[test]
fn rejects_paths_as_ids() {
    let (_dir, book) = new_book();
    assert!(matches!(book.file(CHAPTERS, "../../etc/passwd"), Err(Error::UnsafePath(_))));

    let json = fs::read_to_string(book.root.join(MANIFEST)).unwrap();
    let bad = json.replace(
        "\"chapters\": []",
        "\"chapters\": [{\"id\": \"../x\", \"title\": \"x\"}]",
    );
    fs::write(book.root.join(MANIFEST), bad).unwrap();
    assert!(matches!(book.list_chapters(), Err(Error::UnsafePath(_))));
}

#[cfg(unix)]
#[test]
fn rejects_symlinks_leaving_the_book() {
    let (dir, book) = new_book();
    let id = &add(&book, &["A"])[0];
    let outside = dir.path().join("outside.md");
    fs::write(&outside, "secret").unwrap();
    let path = book.file(CHAPTERS, id).unwrap();
    fs::remove_file(&path).unwrap();
    std::os::unix::fs::symlink(&outside, &path).unwrap();
    assert!(matches!(book.read_chapter(id), Err(Error::UnsafePath(_))));
}

#[test]
fn leaves_a_damaged_manifest_alone() {
    let (_dir, book) = new_book();
    fs::write(book.root.join(MANIFEST), "{ broken").unwrap();
    assert!(matches!(Book::open(&book.root), Err(Error::InvalidBook(_))));
    assert!(book.rename("x").is_err());
    assert_eq!(fs::read_to_string(book.root.join(MANIFEST)).unwrap(), "{ broken");
}

fn write(book: &Book, id: &str, text: &str) {
    let revision = book.read_chapter(id).unwrap().revision;
    assert!(book.save_chapter(id, text, &revision).unwrap().warning.is_none());
}

#[test]
fn restores_a_version_without_losing_the_current_text() {
    let (_dir, book) = new_book();
    let id = &add(&book, &["A"])[0];
    write(&book, id, "first draft");
    write(&book, id, "second draft");
    book.save_version(id, false).unwrap();
    write(&book, id, "third draft");
    let versions = book.list_versions(id).unwrap();
    let oldest = versions.last().unwrap().id;
    assert_eq!(book.read_version(id, oldest).unwrap(), "first draft");

    book.restore_version(id, oldest).unwrap();
    assert_eq!(book.read_chapter(id).unwrap().text, "first draft");
    let newest = &book.list_versions(id).unwrap()[0];
    assert_eq!(newest.source, "beforeRestore");
    assert_eq!(book.read_version(id, newest.id).unwrap(), "third draft");
}

#[test]
fn broken_history_warns_but_saves_and_is_left_alone() {
    let (_dir, book) = new_book();
    let id = &add(&book, &["A"])[0];
    write(&book, id, "one");
    let db = book.root.join(APP).join("history.db");
    fs::write(&db, "this is not a database, just some text".repeat(20)).unwrap();
    let revision = book.read_chapter(id).unwrap().revision;
    let saved = book.save_chapter(id, "two", &revision).unwrap();
    assert!(saved.warning.is_some());
    assert_eq!(book.read_chapter(id).unwrap().text, "two");
    assert!(fs::read_to_string(db).unwrap().starts_with("this is not"));
}

#[test]
fn reads_and_saves_notes() {
    let (_dir, book) = new_book();
    assert_eq!(book.read_chapter("todo").unwrap().text, "");
    write(&book, "todo", "- fix the ending");
    assert_eq!(book.read_chapter("todo").unwrap().text, "- fix the ending");
    assert!(book.read_chapter("other").is_err());
}

#[test]
fn searches_chapters_and_notes() {
    let (_dir, book) = new_book();
    let ids = add(&book, &["Gravity", "Light"]);
    write(&book, &ids[0], "The apple fell. नमस्ते दुनिया");
    write(&book, &ids[1], "Photons travel; an Apple does not.");
    write(&book, "world", "apples grow here");
    let found = |q: &str| -> Vec<String> {
        book.search(q).unwrap().into_iter().map(|h| h.id).collect()
    };
    assert_eq!(found("appl"), [ids[0].clone(), ids[1].clone(), "world".into()]);
    assert_eq!(found("apple photons"), [ids[1].clone()]);
    assert_eq!(found("दुनिया"), [ids[0].clone()]);
    assert_eq!(found("gravity"), [ids[0].clone()]);
    assert!(found("\" ( -").is_empty());
    assert!(book.search("fell").unwrap()[0].snippet.contains("\u{1}fell\u{2}"));

    // Edits made elsewhere and trashed chapters are reflected.
    fs::write(book.file(CHAPTERS, &ids[0]).unwrap(), "pears only").unwrap();
    assert_eq!(found("pears"), [ids[0].clone()]);
    book.trash_chapter(&ids[0]).unwrap();
    assert!(found("pears").is_empty());

    // A damaged index is rebuilt.
    fs::write(book.root.join(APP).join("index.db"), "junk".repeat(500)).unwrap();
    assert_eq!(found("photons"), [ids[1].clone()]);
}

#[test]
fn permanent_delete_removes_history() {
    let (_dir, book) = new_book();
    let id = &add(&book, &["A"])[0];
    write(&book, id, "one");
    write(&book, id, "two");
    book.trash_chapter(id).unwrap();
    book.delete_chapter(id).unwrap();
    assert!(book.history().unwrap().list(id).unwrap().is_empty());
}

#[test]
fn exports_every_chapter_in_order() {
    let (dir, book) = new_book();
    let ids = add(&book, &["One", "Two"]);
    write(&book, &ids[0], "Hello.\n");
    write(&book, "world", "private note");
    book.set_chapter_start(0).unwrap();
    let out = dir.path().join("book.md");
    book.export_markdown(&out).unwrap();
    assert_eq!(
        fs::read_to_string(&out).unwrap(),
        "# My Book\n\n## Chapter 0: One\n\nHello.\n\n## Chapter 1: Two\n"
    );

    let inside_book = book.root.join("chapters").join("x.md");
    assert!(matches!(book.export_markdown(&inside_book), Err(Error::UnsafePath(_))));
    fs::remove_file(book.file(CHAPTERS, &ids[1]).unwrap()).unwrap();
    assert!(book.export_markdown(&out).is_err());
    assert!(fs::read_to_string(&out).unwrap().contains("Chapter 1: Two"));
}

/// Run with: cargo test --release large_book -- --ignored --nocapture
#[test]
#[ignore = "a measurement, not a check"]
fn large_book_timings() {
    let (dir, book) = new_book();
    let chapter = "The simulation ran forward through billions of years. ".repeat(625);
    let names: Vec<String> = (0..30).map(|i| format!("Chapter {i}")).collect();
    let ids = add(&book, &names.iter().map(String::as_str).collect::<Vec<_>>());
    for id in &ids {
        write(&book, id, &chapter);
    }
    let words: usize = book.list_chapters().unwrap().iter().map(|c| c.words).sum();
    println!("words: {words}");
    let time = |name: &str, action: &dyn Fn()| {
        let start = std::time::Instant::now();
        action();
        println!("{name}: {:?}", start.elapsed());
    };
    time("list chapters", &|| drop(book.list_chapters().unwrap()));
    time("save a chapter", &|| write(&book, &ids[0], &format!("{chapter} more")));
    time("first search", &|| drop(book.search("billions").unwrap()));
    time("next search", &|| drop(book.search("simulation").unwrap()));
    time("export", &|| {
        book.export_markdown(&dir.path().join("all.md")).unwrap();
    });
    time("backup", &|| drop(book.back_up().unwrap()));
}

#[test]
fn images_are_not_words_and_travel_with_an_export() {
    let dir = tempfile::TempDir::new().unwrap();
    let book = Book::create(&dir.path().join("book"), "Mine").unwrap();
    let source = dir.path().join("Sun.png");
    std::fs::write(&source, b"\x89PNG\r\n\x1a\nsun").unwrap();
    let name = book.add_image(&source).unwrap();
    let id = book.create_chapter("One", None).unwrap();
    let rev = book.read_chapter(&id).unwrap().revision;
    let text = format!("Two words\n\n![A star](images/{name} \"Figure 1\")\n\n![gone](images/no.png)");
    book.save_chapter(&id, &text, &rev).unwrap();
    assert_eq!(book.list_chapters().unwrap()[0].words, 2);

    let out = dir.path().join("out");
    std::fs::create_dir(&out).unwrap();
    assert_eq!(book.export_markdown(&out.join("a.md")).unwrap(), ["no.png"]);
    let copy = out.join("images").join(&name);
    assert_eq!(std::fs::read(&copy).unwrap(), book.image(&name).unwrap().0);
    // Exporting again is fine; someone else's file is never replaced.
    book.export_markdown(&out.join("a.md")).unwrap();
    std::fs::write(&copy, "other").unwrap();
    assert!(book.export_markdown(&out.join("b.md")).is_err());
    assert!(!out.join("b.md").exists());
}

#[test]
fn imports_files_as_chapters_or_nothing() {
    let (dir, book) = new_book();
    add(&book, &["Existing"]);
    let src = dir.path().join("src");
    fs::create_dir(&src).unwrap();
    fs::write(src.join("ch10.md"), "# Ten\n\nlast").unwrap();
    fs::write(src.join("ch2.md"), "# Two\n\nsecond one").unwrap();
    let files = [src.join("ch10.md"), src.join("ch2.md")];
    let ids = book.import_chapters(&files).unwrap();
    assert_eq!(titles(&book), ["Existing", "Two", "Ten"]);
    assert_eq!(book.read_chapter(&ids[0]).unwrap().text, "second one");

    fs::write(src.join("bad.md"), b"\xff").unwrap();
    let before = fs::read_dir(book.root.join(CHAPTERS)).unwrap().count();
    assert!(book.import_chapters(&[files[0].clone(), src.join("bad.md")]).is_err());
    assert_eq!(titles(&book).len(), 3);
    assert_eq!(fs::read_dir(book.root.join(CHAPTERS)).unwrap().count(), before);
}

#[test]
fn replaces_only_in_the_chosen_documents_and_keeps_the_old_text() {
    let (_dir, book) = new_book();
    let ids = add(&book, &["One", "Two"]);
    for id in &ids {
        let saved = book.read_chapter(id).unwrap();
        book.save_chapter(id, "Ann met ann. ![ann](images/ann.png)", &saved.revision).unwrap();
    }
    let found = book.find_all("ann", false).unwrap();
    assert_eq!(found.len(), 2);
    assert_eq!(found[0].count, 2);
    assert!(book.find_all("", false).is_err());

    let done = book.replace_all("ann", "Anne", false, &ids[..1]).unwrap();
    assert_eq!(done, 2);
    assert_eq!(book.read_chapter(&ids[0]).unwrap().text, "Anne met Anne. ![ann](images/ann.png)");
    assert_eq!(book.read_chapter(&ids[1]).unwrap().text, "Ann met ann. ![ann](images/ann.png)");
    assert_eq!(book.list_versions(&ids[0]).unwrap().len(), 1);
    assert!(book.replace_all("ann", "x", false, &["nope".to_string()]).is_err());
}

#[test]
fn keeps_status_and_synopsis_through_the_trash() {
    let (_dir, book) = new_book();
    let id = add(&book, &["One"]).remove(0);
    book.set_details(&id, "draft", "  Ann leaves.  ").unwrap();
    assert!(book.set_details(&id, "done", "").is_err());
    assert!(book.set_details(&id, "", &"x".repeat(2001)).is_err());
    let chapter = &book.list_chapters().unwrap()[0];
    assert_eq!((chapter.status.as_str(), chapter.synopsis.as_str()), ("draft", "Ann leaves."));
    book.trash_chapter(&id).unwrap();
    book.restore_chapter(&id).unwrap();
    let again = Book::open(&book.root).unwrap().list_chapters().unwrap();
    assert_eq!(again[0].status, "draft");
    assert_eq!(again[0].synopsis, "Ann leaves.");
}

#[test]
fn the_title_page_is_kept_and_exported() {
    let (dir, book) = new_book();
    add(&book, &["One"]);
    book.set_front(" A Tale ", "Ann\nLee", "For Bo.", "cover.png").unwrap();
    assert!(book.set_front("", "", &"x".repeat(5001), "").is_err());
    assert!(book.set_front("", "", "", "../x.png").is_err());
    let info = Book::open(&book.root).unwrap().info().unwrap();
    assert_eq!((info.subtitle.as_str(), info.author.as_str(), info.front.as_str()), ("A Tale", "Ann Lee", "For Bo."));
    assert_eq!(info.cover, "cover.png");
    let out = dir.path().join("out.md");
    book.export_markdown(&out).unwrap();
    let text = std::fs::read_to_string(out).unwrap();
    assert!(text.starts_with("# My Book\n\n*A Tale*\n\nby Ann Lee\n\nFor Bo.\n\n## Chapter 1"), "{text}");
}

#[test]
fn goals_are_kept_and_progress_is_counted() {
    let (_dir, book) = new_book();
    book.set_goals(500, 10_000, "2026-12-31").unwrap();
    assert!(book.set_goals(1, 1, "31/12/2026").is_err());
    let info = Book::open(&book.root).unwrap().info().unwrap();
    assert_eq!((info.daily_goal, info.target, info.deadline.as_str()), (500, 10_000, "2026-12-31"));
    assert_eq!(book.record_progress("2026-12-06", 1000).unwrap().today, 0);
    let s = book.record_progress("2026-12-06", 1600).unwrap();
    assert_eq!((s.today, s.streak, s.remaining), (600, 1, 8400));
    assert_eq!(s.per_day, Some(8400_usize.div_ceil(26)));
    assert!(book.record_progress("not a date", 1).is_err());
}

fn arrangement(book: &Book) -> Vec<String> {
    let parts = book.list_parts().unwrap();
    let mut out = Vec::new();
    let mut shown = String::from("-");
    for c in book.list_chapters().unwrap() {
        if c.part != shown && !c.part.is_empty() {
            out.push(format!("[{}]", parts.iter().find(|p| p.id == c.part).unwrap().title));
        }
        shown = c.part.clone();
        out.push(c.title);
    }
    out
}

#[test]
fn parts_group_chapters_and_chapters_move_between_them() {
    let (_dir, book) = new_book();
    let ids = add(&book, &["A", "B", "C", "D"]);
    let two = book.create_part("Two", Some(&ids[2])).unwrap(); // C and D
    let one = book.create_part("One", Some(&ids[0])).unwrap(); // A and B ... and the rest of its part
    assert_eq!(arrangement(&book), ["[One]", "A", "B", "[Two]", "C", "D"]);
    assert!(book.create_part("  ", None).is_err());

    // Moving after a part makes the chapter its first; after a chapter, it joins that chapter's part.
    book.move_chapter(&ids[0], Some(&two)).unwrap();
    assert_eq!(arrangement(&book), ["[One]", "B", "[Two]", "A", "C", "D"]);
    book.move_chapter(&ids[3], Some(&ids[1])).unwrap();
    assert_eq!(arrangement(&book), ["[One]", "B", "D", "[Two]", "A", "C"]);
    book.move_chapter(&ids[1], None).unwrap();
    assert_eq!(arrangement(&book), ["B", "[One]", "D", "[Two]", "A", "C"]);
    let new = book.create_chapter("E", Some(&one)).unwrap();
    assert_eq!(arrangement(&book), ["B", "[One]", "E", "D", "[Two]", "A", "C"]);
    let _ = new;

    // A part moves with its chapters; deleting one keeps the chapters.
    book.move_part(&two, -1).unwrap();
    assert_eq!(arrangement(&book), ["B", "[Two]", "A", "C", "[One]", "E", "D"]);
    book.rename_part(&one, "First").unwrap();
    book.delete_part(&two).unwrap();
    assert_eq!(arrangement(&book), ["B", "A", "C", "[First]", "E", "D"]);
    assert_eq!(Book::open(&book.root).unwrap().list_parts().unwrap().len(), 1);

    // New and restored chapters go to the end, in the last part.
    book.trash_chapter(&ids[0]).unwrap();
    book.restore_chapter(&ids[0]).unwrap();
    assert_eq!(arrangement(&book).last().unwrap(), "A");
    assert_eq!(book.list_chapters().unwrap().last().unwrap().part, one);
}

#[test]
fn a_chapter_splits_in_two_and_keeps_the_old_text() {
    let (_dir, book) = new_book();
    let id = add(&book, &["Long"]).remove(0);
    let saved = book.read_chapter(&id).unwrap();
    book.save_chapter(&id, "one\ntwo\n\n---\n\nthree\nfour\n", &saved.revision).unwrap();
    assert!(book.split_chapter(&id, 0, "x").is_err());
    assert!(book.split_chapter(&id, 99, "x").is_err());
    let new = book.split_chapter(&id, 5, "Second").unwrap();
    assert_eq!(book.read_chapter(&id).unwrap().text, "one\ntwo\n\n---\n");
    assert_eq!(book.read_chapter(&new).unwrap().text, "three\nfour\n");
    assert_eq!(titles(&book), ["Long", "Second"]);
    assert_eq!(book.list_versions(&id).unwrap().len(), 1);
}

#[test]
fn parts_head_the_markdown_export() {
    let (dir, book) = new_book();
    let ids = add(&book, &["A", "B"]);
    let out = dir.path().join("out.md");
    book.export_markdown(&out).unwrap();
    assert!(std::fs::read_to_string(&out).unwrap().contains("\n## Chapter 1: A\n"));
    book.create_part("The Fall", Some(&ids[1])).unwrap();
    book.export_markdown(&out).unwrap();
    let text = std::fs::read_to_string(&out).unwrap();
    assert!(text.contains("\n## Part I: The Fall\n\n### Chapter 2: B\n"), "{text}");
    assert!(text.contains("\n### Chapter 1: A\n"), "{text}");
}

#[test]
fn the_story_bible_holds_notes_and_links_follow_renames() {
    let (dir, book) = new_book();
    let ch = add(&book, &["One"]).remove(0);
    let ann = book.create_note("character", "Ann Lee").unwrap();
    let inn = book.create_note("place", "The Inn").unwrap();
    assert!(book.create_note("character", "ann lee").is_err());
    assert!(book.create_note("character", "World notes").is_err());
    assert!(book.create_note("character", "a|b").is_err());
    assert!(book.create_note("monster", "x").is_err());
    assert_eq!(book.list_notes().unwrap().len(), 2);
    assert!(book.read_chapter(&ann).unwrap().text.starts_with("## Appearance\n"));

    let saved = book.read_chapter(&ch).unwrap();
    book.save_chapter(&ch, "[[Ann Lee]] went to [[the inn|the Inn]]; [[ann lee|she]] sat. [[The Inn]].", &saved.revision).unwrap();
    let note = book.read_chapter(&inn).unwrap();
    book.save_chapter(&inn, "Where [[Ann Lee]] drinks.", &note.revision).unwrap();
    assert_eq!(book.mentions(&ann).unwrap().len(), 1);
    assert_eq!(book.mentions(&inn).unwrap()[0].title, "One");
    assert_eq!(book.find_all("ann", false).unwrap().len(), 2); // the chapter and the inn note

    assert_eq!(book.rename_note(&ann, "Anne Lee", true).unwrap(), 3);
    assert_eq!(book.read_chapter(&ch).unwrap().text, "[[Anne Lee]] went to [[the inn|the Inn]]; [[Anne Lee|she]] sat. [[The Inn]].");
    assert_eq!(book.read_chapter(&inn).unwrap().text, "Where [[Anne Lee]] drinks.");
    assert_eq!(book.list_versions(&ch).unwrap().len(), 1);

    // Links read as plain words in the Markdown export.
    let out = dir.path().join("out.md");
    book.export_markdown(&out).unwrap();
    assert!(std::fs::read_to_string(&out).unwrap().contains("Anne Lee went to the Inn; she sat. The Inn."));

    book.delete_note(&inn).unwrap();
    assert_eq!(book.list_notes().unwrap().len(), 1);
    assert!(book.read_chapter(&inn).is_err());
    assert!(dir.path().join("MyBook/trash").join(format!("note-{inn}.md")).exists());
    // The fixed notes still work.
    let timeline = book.read_chapter("timeline").unwrap();
    book.save_chapter("timeline", "1900: born", &timeline.revision).unwrap();
}

#[test]
fn the_fingerprint_changes_when_another_program_edits_a_file() {
    let (dir, book) = new_book();
    let id = add(&book, &["One"]).remove(0);
    let before = book.fingerprint().unwrap();
    assert_eq!(before, book.fingerprint().unwrap());
    let file = dir.path().join("MyBook/chapters").join(format!("{id}.md"));
    std::fs::write(&file, "changed outside").unwrap();
    let after = book.fingerprint().unwrap();
    assert_ne!(before, after);
    std::fs::write(dir.path().join("MyBook/book.json.bak"), "x").unwrap(); // other files are not watched
    std::fs::create_dir_all(dir.path().join("MyBook/backups")).unwrap();
    std::fs::write(dir.path().join("MyBook/backups/x.zip"), "x").unwrap();
    assert_eq!(after, book.fingerprint().unwrap());
    book.rename_chapter(&id, "Renamed").unwrap();
    assert_ne!(after, book.fingerprint().unwrap());

    book.keep_before_external(&id, "the old text").unwrap();
    assert_eq!(book.list_versions(&id).unwrap()[0].source, "beforeExternal");
}

#[test]
fn a_new_book_gets_agent_instructions_that_are_never_overwritten() {
    let (dir, book) = new_book();
    let root = dir.path().join("MyBook");
    let agents = std::fs::read_to_string(root.join("AGENTS.md")).unwrap();
    assert!(agents.contains("Working on \"My Book\"") && agents.contains("book.json"));
    assert_eq!(std::fs::read_to_string(root.join("CLAUDE.md")).unwrap(), agents);
    assert!(book.write_agent_instructions().unwrap().is_empty());
    std::fs::remove_file(root.join("AGENTS.md")).unwrap();
    std::fs::write(root.join("CLAUDE.md"), "my own rules").unwrap();
    assert_eq!(book.write_agent_instructions().unwrap(), ["AGENTS.md"]);
    assert_eq!(std::fs::read_to_string(root.join("CLAUDE.md")).unwrap(), "my own rules");
}

#[test]
fn comments_are_kept_beside_the_book_and_follow_their_chapter() {
    let (dir, book) = new_book();
    let ids = add(&book, &["One", "Two"]);
    let root = dir.path().join("MyBook");
    assert!(!root.join("comments.json").exists());
    let a = book.add_comment(&ids[0], "  the old man  ", "He saw ", " by the sea", "Too vague?").unwrap();
    book.add_comment(&ids[1], "second", "", "", "Check").unwrap();
    assert_eq!(a.quote, "the old man");
    assert!(root.join("comments.json").exists());
    assert_eq!(book.list_comments(Some(&ids[0])).unwrap().len(), 1);
    assert_eq!(book.list_comments(None).unwrap().len(), 2);
    let counts = |b: &Book| b.list_chapters().unwrap().into_iter().map(|c| c.comments).collect::<Vec<_>>();
    assert_eq!(counts(&book), [1, 1]);

    book.resolve_comment(&a.id, true).unwrap();
    assert_eq!(counts(&book), [0, 1]);
    book.edit_comment(&a.id, "  Clearer now  ").unwrap();
    assert_eq!(book.list_comments(Some(&ids[0])).unwrap()[0].body, "Clearer now");

    // Invalid comments and unknown ids are refused.
    assert!(book.add_comment(&ids[0], "  ", "", "", "x").is_err());
    assert!(book.add_comment(&ids[0], "q", "", "", "  ").is_err());
    assert!(book.add_comment(&ids[0], &"q".repeat(1001), "", "", "x").is_err());
    assert!(book.add_comment("ffffffffffffffffffffffffffffffff", "q", "", "", "x").is_err());
    assert!(book.delete_comment("nope").is_err());

    // A backup keeps them; a permanently deleted chapter takes its comments along.
    let zip = book.back_up().unwrap();
    assert!(std::fs::read(zip).unwrap().windows(13).any(|w| w == b"comments.json"));
    book.trash_chapter(&ids[1]).unwrap();
    assert_eq!(book.list_comments(None).unwrap().len(), 2); // still there to restore
    book.delete_chapter(&ids[1]).unwrap();
    assert_eq!(book.list_comments(None).unwrap().len(), 1);
    book.delete_comment(&a.id).unwrap();
    assert!(!root.join("comments.json").exists());
}

#[test]
fn a_split_moves_the_comments_on_the_text_that_moved() {
    let (_dir, book) = new_book();
    let id = add(&book, &["One"]).remove(0);
    let s = book.read_chapter(&id).unwrap();
    book.save_chapter(&id, "First part.\nSecond part.\nThird part.", &s.revision).unwrap();
    let up = book.add_comment(&id, "First part.", "", "", "keep").unwrap();
    let down = book.add_comment(&id, "Third part.", "", "", "moves").unwrap();
    let new = book.split_chapter(&id, 2, "Two").unwrap();
    assert_eq!(book.list_comments(Some(&id)).unwrap()[0].id, up.id);
    assert_eq!(book.list_comments(Some(&new)).unwrap()[0].id, down.id);
}

#[test]
fn unused_images_are_found_and_removed_after_a_backup() {
    let (dir, book) = new_book();
    let root = dir.path().join("MyBook");
    let png = |tail: &str| [b"\x89PNG\r\n\x1a\n".as_slice(), tail.as_bytes()].concat();
    let used = book.add_image_bytes(&png("used")).unwrap();
    let in_trash = book.add_image_bytes(&png("trashed")).unwrap();
    let in_note = book.add_image_bytes(&png("note")).unwrap();
    let in_front = book.add_image_bytes(&png("front")).unwrap();
    let cover = book.add_image_bytes(&png("cover")).unwrap();
    let orphan = book.add_image_bytes(&png("orphan")).unwrap();

    let ids = add(&book, &["One", "Two"]);
    let write = |id: &str, text: String| {
        let rev = book.read_chapter(id).unwrap().revision;
        book.save_chapter(id, &text, &rev).unwrap();
    };
    write(&ids[0], format!("![a](images/{used}#w=50&a=left \"Cap\")"));
    write(&ids[1], format!("![b](images/{in_trash})"));
    book.trash_chapter(&ids[1]).unwrap();
    write("world", format!("![n](images/{in_note})"));
    book.set_front("", "", &format!("![f](images/{in_front})"), &cover).unwrap();

    let unused = book.unused_images().unwrap();
    assert_eq!(unused.iter().map(|(n, _)| n.as_str()).collect::<Vec<_>>(), [orphan.as_str()]);
    assert_eq!(book.remove_unused_images().unwrap(), 1);
    assert!(!root.join("images").join(&orphan).exists());
    for kept in [&used, &in_trash, &in_note, &in_front, &cover] {
        assert!(root.join("images").join(kept).exists(), "{kept}");
    }
    // The backup holds a copy, so it can be got back.
    assert!(root.join("backups/images").join(&orphan).exists());
    assert_eq!(book.remove_unused_images().unwrap(), 0);
}

#[test]
fn figure_numbering_is_a_book_setting() {
    let (_dir, book) = new_book();
    assert!(!book.info().unwrap().number_figures);
    book.set_number_figures(true).unwrap();
    assert!(book.info().unwrap().number_figures);
    book.set_number_figures(false).unwrap();
    assert!(!std::fs::read_to_string(_dir.path().join("MyBook/book.json")).unwrap().contains("numberFigures"));
}

#[test]
fn curly_quotes_are_a_book_setting_that_is_off_by_default() {
    let (dir, book) = new_book();
    assert!(!book.info().unwrap().smart_punctuation);
    assert!(!std::fs::read_to_string(dir.path().join("MyBook/book.json")).unwrap().contains("smartPunctuation"));
    book.set_smart_punctuation(true).unwrap();
    assert!(book.info().unwrap().smart_punctuation);
    assert!(std::fs::read_to_string(dir.path().join("MyBook/book.json")).unwrap().contains("smartPunctuation"));
    book.set_smart_punctuation(false).unwrap();
    assert!(!book.info().unwrap().smart_punctuation);
}

/// Timing, not a check: `cargo test --lib --release saving_a_long_book -- --ignored --nocapture`.
#[test]
#[ignore]
fn saving_a_long_book_is_quick() {
    let (_dir, book) = new_book();
    let words: String = (0..3500).map(|i| format!("word{} ", i % 997)).collect();
    let mut last = String::new();
    for c in 0..18 {
        last = book.create_chapter(&format!("Chapter {c}"), None).unwrap();
        let rev = book.read_chapter(&last).unwrap().revision;
        book.save_chapter(&last, &words, &rev).unwrap();
    }
    let mut text = words.clone();
    let mut slowest = std::time::Duration::ZERO;
    let start = std::time::Instant::now();
    for i in 0..30 {
        let rev = book.read_chapter(&last).unwrap().revision;
        text.push_str(&format!("typed {i}. "));
        let t = std::time::Instant::now();
        book.save_chapter(&last, &text, &rev).unwrap();
        slowest = slowest.max(t.elapsed());
        // Saves a few seconds apart count as separate versions; shorter gaps do not.
    }
    println!("30 saves: {:?} in all, slowest {:?}", start.elapsed(), slowest);
}

/// Timing on a copy of a real book: `LEKHANI_BOOK=/copy cargo test --release --lib real_book -- --ignored --nocapture`.
#[test]
#[ignore]
fn real_book_timings() {
    let Some(path) = std::env::var_os("LEKHANI_BOOK") else { return };
    let book = Book::open(std::path::Path::new(&path)).unwrap();
    let time = |what: &str, f: &dyn Fn()| {
        let t = std::time::Instant::now();
        f();
        println!("{what}: {:?}", t.elapsed());
    };
    time("info", &|| drop(book.info().unwrap()));
    time("list_chapters", &|| drop(book.list_chapters().unwrap()));
    time("fingerprint", &|| drop(book.fingerprint().unwrap()));
    time("back_up", &|| drop(book.back_up().unwrap()));
    time("search", &|| drop(book.search("the").unwrap()));
    let id = book.list_chapters().unwrap().last().unwrap().id.clone();
    let mut text = book.read_chapter(&id).unwrap().text;
    for i in 0..5 {
        let rev = book.read_chapter(&id).unwrap().revision;
        text.push_str(&format!(" more {i}"));
        let t = std::time::Instant::now();
        book.save_chapter(&id, &text, &rev).unwrap();
        println!("save {i}: {:?}", t.elapsed());
    }
}

fn matter() -> Matter {
    Matter {
        copyright: "Copyright © 2026 Ann".into(),
        dedication: "For Bo.".into(),
        epigraph: "*To be.*\n\n— Someone".into(),
        note: "Why I wrote this.".into(),
        thanks: "Thank you, all.".into(),
        about: "Ann writes.".into(),
    }
}

#[test]
fn the_pages_around_the_story_are_kept_and_checked() {
    let (_dir, book) = new_book();
    assert_eq!(book.info().unwrap().matter, Matter::default());
    assert!(!std::fs::read_to_string(book.root.join("book.json")).unwrap().contains("matter"));
    book.set_matter(Matter { dedication: "  For Bo.\n\n".into(), ..Matter::default() }).unwrap();
    assert_eq!(Book::open(&book.root).unwrap().info().unwrap().matter.dedication, "For Bo.");
    assert!(book.set_matter(Matter { note: "x".repeat(20_001), ..Matter::default() }).is_err());
    assert_eq!(book.info().unwrap().matter.dedication, "For Bo.", "a refused change leaves the pages as they were");
    book.set_matter(Matter::default()).unwrap();
    assert!(!std::fs::read_to_string(book.root.join("book.json")).unwrap().contains("matter"));
}

#[test]
fn the_pages_are_in_the_order_of_a_printed_book() {
    let (opening, intro, closing) = matter().sections();
    let names = |list: &[epub::Section]| list.iter().map(|s| (s.kind, s.heading.clone())).collect::<Vec<_>>();
    assert_eq!(names(&opening), [("copyright", String::new()), ("dedication", String::new()), ("epigraph", String::new())]);
    assert_eq!(names(&intro), [("note", "Author’s Note".to_string())]);
    assert_eq!(names(&closing), [("thanks", "Acknowledgments".to_string()), ("about", "About the Author".to_string())]);
    let (a, b, c) = Matter { dedication: "  \n".into(), ..Matter::default() }.sections();
    assert!(a.is_empty() && b.is_empty() && c.is_empty(), "white space alone is no page");
}

#[test]
fn the_pages_are_exported_around_the_chapters() {
    let (dir, book) = new_book();
    add(&book, &["One"]);
    book.set_matter(matter()).unwrap();
    let out = dir.path().join("out.md");
    book.export_markdown(&out).unwrap();
    let text = std::fs::read_to_string(out).unwrap();
    let at = |needle: &str| text.find(needle).unwrap_or_else(|| panic!("{needle} is missing from {text}"));
    let order = ["Copyright © 2026 Ann", "For Bo.", "— Someone", "## Author’s Note", "## Chapter 1: One", "## Acknowledgments", "## About the Author"];
    assert!(order.windows(2).all(|w| at(w[0]) < at(w[1])), "{text}");

    let file = dir.path().join("out.epub");
    book.export_epub(&file).unwrap();
    let mut archive = zip::ZipArchive::new(std::fs::File::open(file).unwrap()).unwrap();
    let mut read = |name: &str| {
        let mut s = String::new();
        std::io::Read::read_to_string(&mut archive.by_name(name).unwrap(), &mut s).unwrap();
        s
    };
    let opf = read("OEBPS/content.opf");
    let spine = &opf[opf.find("<spine>").unwrap()..];
    let order = ["idref=\"title\"", "idref=\"m1\"", "idref=\"m2\"", "idref=\"m3\"", "idref=\"nav\"", "idref=\"m4\"", "idref=\"ch1\"", "idref=\"m5\"", "idref=\"m6\""];
    let pos = |needle: &str| spine.find(needle).unwrap_or_else(|| panic!("{needle} is missing from {spine}"));
    assert!(order.windows(2).all(|w| pos(w[0]) < pos(w[1])), "{spine}");
    assert!(read("OEBPS/m2.xhtml").contains("class=\"matter dedication\"") && read("OEBPS/m2.xhtml").contains("For Bo."));
    assert!(read("OEBPS/m4.xhtml").contains("<h1>Author’s Note</h1>"));
    let nav = read("OEBPS/nav.xhtml");
    let toc = |needle: &str| nav.find(needle).unwrap_or_else(|| panic!("{needle} is missing from {nav}"));
    assert!(toc("m4.xhtml") < toc("ch1.xhtml") && toc("ch1.xhtml") < toc("m5.xhtml") && toc("m5.xhtml") < toc("m6.xhtml"), "{nav}");
    assert!(!nav.contains("m1.xhtml") && !nav.contains("m2.xhtml"), "pages without a heading are not in the contents");

    let word = dir.path().join("out.docx");
    book.export_docx(&word).unwrap();
    let mut archive = zip::ZipArchive::new(std::fs::File::open(word).unwrap()).unwrap();
    let mut xml = String::new();
    std::io::Read::read_to_string(&mut archive.by_name("word/document.xml").unwrap(), &mut xml).unwrap();
    let order = ["Copyright © 2026 Ann", "For Bo.", "Contents", "Author’s Note", "Why I wrote this.", "Chapter 1: One", "Acknowledgments", "About the Author"];
    let at = |needle: &str| xml.rfind(needle).unwrap_or_else(|| panic!("{needle} is missing"));
    assert!(order.windows(2).all(|w| at(w[0]) < at(w[1])));
}

#[test]
fn a_picture_in_one_of_the_pages_is_in_use() {
    let (_dir, book) = new_book();
    let name = book.add_image_bytes(b"\x89PNG\r\n\x1a\nabout").unwrap();
    assert_eq!(book.unused_images().unwrap().len(), 1);
    book.set_matter(Matter { about: format!("![me](images/{name})"), ..Matter::default() }).unwrap();
    assert!(book.unused_images().unwrap().is_empty());
}
