//! A book on disk. `book.json` and the Markdown files are the source of truth;
//! the manifest is re-read for every operation so outside edits are not undone.

use std::collections::{BTreeSet, HashSet};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{Error, Result};
use crate::files::{inside, revision, write_atomic};
use crate::history::{History, Source, Version};
use crate::images;
use crate::epub;
use self::parts::part_heading;
use crate::import;
use crate::links;
use crate::progress::{self, Progress, Summary};
use crate::replace::{self, Found};
use crate::search::{self, Document, SearchHit};

const MANIFEST: &str = "book.json";
const PROGRESS: &str = "progress.json";
const FORMAT: u32 = 1;
const CHAPTERS: &str = "chapters";
const TRASH: &str = "trash";
const NOTES: &str = "notes";
const APP: &str = ".app";
const FOLDERS: [&str; 6] = [CHAPTERS, NOTES, TRASH, images::FOLDER, APP, "backups"];
/// The book's notes. They are read and saved like chapters, under these ids.
const NOTE_NAMES: [(&str, &str); 3] = [("world", "World notes"), ("timeline", "Timeline"), ("todo", "To do")];
/// The kinds of note a writer can add: they head the story bible.
const KINDS: [&str; 3] = ["character", "place", "note"];

/// Optional pages around the story. Each is Markdown, and empty means the book has none.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Matter {
    #[serde(default)]
    pub copyright: String,
    #[serde(default)]
    pub dedication: String,
    #[serde(default)]
    pub epigraph: String,
    /// The author's note, before the first chapter.
    #[serde(default)]
    pub note: String,
    /// Acknowledgments, after the last chapter.
    #[serde(default)]
    pub thanks: String,
    /// About the author, after the last chapter.
    #[serde(default)]
    pub about: String,
}

impl Matter {
    fn is_empty(&self) -> bool {
        *self == Matter::default()
    }

    /// The pages, in the order of a printed book: those after the title page, those after the
    /// contents, and those at the end. Pages left empty are left out.
    pub fn sections(&self) -> (Vec<epub::Section>, Vec<epub::Section>, Vec<epub::Section>) {
        let make = |kind: &'static str, heading: &str, text: &str| {
            (!text.trim().is_empty()).then(|| epub::Section { kind, heading: heading.to_string(), text: text.to_string() })
        };
        (
            [make("copyright", "", &self.copyright), make("dedication", "", &self.dedication), make("epigraph", "", &self.epigraph)].into_iter().flatten().collect(),
            [make("note", "Author’s Note", &self.note)].into_iter().flatten().collect(),
            [make("thanks", "Acknowledgments", &self.thanks), make("about", "About the Author", &self.about)].into_iter().flatten().collect(),
        )
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    #[serde(default, skip_serializing_if = "Matter::is_empty")]
    matter: Matter,
    chapter_start: u32,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    subtitle: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    author: String,
    /// Markdown for the page after the title page: a dedication, a copyright line.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    front: String,
    /// A file in `images` that is printed as the first page.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    cover: String,
    /// Words to write each day; 0 for no goal.
    #[serde(default)]
    daily_goal: u32,
    /// Words the finished book should have; 0 for no target.
    #[serde(default)]
    target: u32,
    /// The day the book should be finished, as 2026-12-31; empty for none.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    deadline: String,
    /// Captions of images begin "Figure 2.1:", numbered within each chapter.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    number_figures: bool,
    /// Curly quotes, dashes and ellipses in the exports, the preview and print; the Markdown is kept as typed.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    smart_punctuation: bool,
}

const LONGEST_NAME: usize = 200;
const LONGEST_FRONT: usize = 5000;
/// The most characters in one of the pages around the story.
const LONGEST_MATTER: usize = 20_000;

/// What a chapter's status may be; empty means none.
const STATUSES: [&str; 4] = ["idea", "draft", "revising", "final"];
const LONGEST_SYNOPSIS: usize = 2000;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Entry {
    id: String,
    title: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    status: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    synopsis: String,
    /// The id of the part this chapter is in; empty before the first part.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    part: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Trashed {
    id: String,
    title: String,
    trashed_at: u64,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    status: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    synopsis: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct Manifest {
    format: u32,
    title: String,
    settings: Settings,
    chapters: Vec<Entry>,
    trash: Vec<Trashed>,
    /// In book order. Chapters are kept in the order of their parts.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    parts: Vec<Part>,
    /// Characters, places and other notes the writer has added.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    bible: Vec<Note>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Note {
    id: String,
    title: String,
    kind: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteMeta {
    pub id: String,
    pub title: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Part {
    id: String,
    title: String,
}

#[derive(Debug, Serialize)]
pub struct PartMeta {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookInfo {
    pub path: String,
    pub title: String,
    pub chapter_start: u32,
    pub subtitle: String,
    pub author: String,
    pub front: String,
    pub matter: Matter,
    pub cover: String,
    pub number_figures: bool,
    pub smart_punctuation: bool,
    pub daily_goal: u32,
    pub target: u32,
    pub deadline: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterMeta {
    pub id: String,
    pub title: String,
    /// Calculated from position; never stored.
    pub number: u32,
    pub words: usize,
    /// True when the chapter's file cannot be found.
    pub missing: bool,
    /// The id of this chapter's part; empty before the first part.
    pub part: String,
    /// "idea", "draft", "revising", "final", or empty.
    pub status: String,
    pub synopsis: String,
    /// Comments not yet resolved.
    pub comments: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashedMeta {
    pub id: String,
    pub title: String,
    pub trashed_at: u64,
}

#[derive(Debug, Serialize)]
pub struct Saved {
    pub revision: String,
    /// Set when the text was saved but no history could be kept.
    pub warning: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ChapterText {
    pub text: String,
    pub revision: String,
}

/// Image descriptions and captions are not counted.
pub fn count_words(text: &str) -> usize {
    images::without_images(text)
        .split_whitespace()
        .filter(|w| w.chars().any(char::is_alphanumeric))
        .count()
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn is_fixed_note(id: &str) -> bool {
    NOTE_NAMES.iter().any(|(note, _)| *note == id)
}

/// Where a document's file lives.
#[derive(Clone, Copy, PartialEq)]
enum Home {
    Chapters,
    Notes,
}

fn clean_title(title: &str) -> Result<String> {
    let title = title.trim();
    if title.is_empty() {
        return Err(Error::Invalid("the title cannot be empty".into()));
    }
    Ok(title.to_string())
}

/// IDs become file names, so only the form we generate is accepted.
fn check_id_or_fixed(id: &str) -> Result<()> {
    if is_fixed_note(id) {
        Ok(())
    } else {
        check_id(id)
    }
}

fn check_id(id: &str) -> Result<()> {
    if id.len() == 32 && id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        Ok(())
    } else {
        Err(Error::UnsafePath(format!("invalid chapter id: {id:?}")))
    }
}

/// Chapters sort by this: those before the first part, then each part in turn.
fn rank(parts: &[Part], part: &str) -> usize {
    if part.is_empty() {
        0
    } else {
        1 + parts.iter().position(|p| p.id == part).unwrap_or(0)
    }
}

/// Puts `entry` after `after`: a chapter, a part (so it becomes that part's first
/// chapter), or `None` for the very start. It joins the part it lands in.
fn place(m: &mut Manifest, mut entry: Entry, after: Option<&str>) -> Result<()> {
    let at = match after {
        None => {
            entry.part = String::new();
            0
        }
        Some(id) if m.parts.iter().any(|p| p.id == id) => {
            entry.part = id.to_string();
            let first = rank(&m.parts, id);
            m.chapters.iter().filter(|c| rank(&m.parts, &c.part) < first).count()
        }
        Some(id) => {
            let at = position(&m.chapters, id)?;
            entry.part = m.chapters[at].part.clone();
            at + 1
        }
    };
    m.chapters.insert(at, entry);
    Ok(())
}

fn position(chapters: &[Entry], id: &str) -> Result<usize> {
    chapters
        .iter()
        .position(|c| c.id == id)
        .ok_or_else(|| Error::NotFound(format!("no chapter with id {id}")))
}

fn trash_position(trash: &[Trashed], id: &str) -> Result<usize> {
    trash
        .iter()
        .position(|c| c.id == id)
        .ok_or_else(|| Error::NotFound(format!("no trashed chapter with id {id}")))
}

#[derive(Debug)]
pub struct Book {
    root: PathBuf,
}

impl Book {
    /// Creates a book in `root`, which must be empty or not exist yet.
    pub fn create(root: &Path, title: &str) -> Result<Book> {
        let title = clean_title(title)?;
        fs::create_dir_all(root)?;
        if fs::read_dir(root)?.next().is_some() {
            return Err(Error::Invalid(format!(
                "{} is not empty",
                root.display()
            )));
        }
        let book = Book {
            root: root.canonicalize()?,
        };
        for folder in FOLDERS {
            fs::create_dir(book.root.join(folder))?;
        }
        book.store(&Manifest {
            format: FORMAT,
            title,
            settings: Settings { chapter_start: 1, ..Settings::default() },
            chapters: Vec::new(),
            trash: Vec::new(),
            parts: Vec::new(),
            bible: Vec::new(),
        })?;
        // A convenience for agents: a failure here must not stop the book from being created.
        let _ = book.write_agent_instructions();
        Ok(book)
    }

    pub fn open(root: &Path) -> Result<Book> {
        let book = Book {
            root: root.canonicalize()?,
        };
        book.load()?;
        // Empty folders are often lost when a book is copied or put in git.
        for folder in FOLDERS {
            fs::create_dir_all(inside(&book.root, folder, "")?)?;
        }
        Ok(book)
    }

    pub fn info(&self) -> Result<BookInfo> {
        let m = self.load()?;
        Ok(BookInfo {
            path: self.root.display().to_string(),
            title: m.title,
            chapter_start: m.settings.chapter_start,
            subtitle: m.settings.subtitle,
            author: m.settings.author,
            front: m.settings.front,
            matter: m.settings.matter,
            cover: m.settings.cover,
            number_figures: m.settings.number_figures,
            smart_punctuation: m.settings.smart_punctuation,
            daily_goal: m.settings.daily_goal,
            target: m.settings.target,
            deadline: m.settings.deadline,
        })
    }

    pub fn rename(&self, title: &str) -> Result<()> {
        let title = clean_title(title)?;
        self.update(|m| {
            m.title = title;
            Ok(())
        })
    }

    /// The title page and front matter used by print and export.
    pub fn set_front(&self, subtitle: &str, author: &str, front: &str, cover: &str) -> Result<()> {
        if !cover.is_empty() && !images::is_name(cover) {
            return Err(Error::Invalid("that is not an image name".into()));
        }
        let (subtitle, author, front) = (subtitle.trim(), author.trim(), front.trim());
        if subtitle.chars().count() > LONGEST_NAME || author.chars().count() > LONGEST_NAME {
            return Err(Error::Invalid(format!("the subtitle and author can have at most {LONGEST_NAME} characters")));
        }
        if front.chars().count() > LONGEST_FRONT {
            return Err(Error::Invalid(format!("the front matter can have at most {LONGEST_FRONT} characters")));
        }
        self.update(|m| {
            m.settings.subtitle = subtitle.replace(['\n', '\r'], " ");
            m.settings.author = author.replace(['\n', '\r'], " ");
            m.settings.front = front.to_string();
            m.settings.cover = cover.to_string();
            Ok(())
        })
    }

    /// The optional pages around the story: copyright, dedication, epigraph, author's note,
    /// acknowledgments and about the author.
    pub fn set_matter(&self, matter: Matter) -> Result<()> {
        let trim = |text: String| text.trim().to_string();
        let matter = Matter {
            copyright: trim(matter.copyright),
            dedication: trim(matter.dedication),
            epigraph: trim(matter.epigraph),
            note: trim(matter.note),
            thanks: trim(matter.thanks),
            about: trim(matter.about),
        };
        let pages = [&matter.copyright, &matter.dedication, &matter.epigraph, &matter.note, &matter.thanks, &matter.about];
        if pages.iter().any(|text| text.chars().count() > LONGEST_MATTER) {
            return Err(Error::Invalid(format!("a page can have at most {LONGEST_MATTER} characters")));
        }
        self.update(|m| {
            m.settings.matter = matter;
            Ok(())
        })
    }

    /// Writing goals: words a day, words in the finished book, and a deadline.
    pub fn set_goals(&self, daily: u32, target: u32, deadline: &str) -> Result<()> {
        let deadline = deadline.trim();
        if !deadline.is_empty() {
            progress::date(deadline)?;
        }
        if daily > 1_000_000 || target > 100_000_000 {
            return Err(Error::Invalid("that goal is too large".into()));
        }
        self.update(|m| {
            m.settings.daily_goal = daily;
            m.settings.target = target;
            m.settings.deadline = deadline.to_string();
            Ok(())
        })
    }

    pub fn set_smart_punctuation(&self, on: bool) -> Result<()> {
        self.update(|m| {
            m.settings.smart_punctuation = on;
            Ok(())
        })
    }

    pub fn set_number_figures(&self, on: bool) -> Result<()> {
        self.update(|m| {
            m.settings.number_figures = on;
            Ok(())
        })
    }

    /// Notes the book's word count for `today` (written 2026-12-31 on the writer's clock)
    /// and says how the goals stand.
    pub fn record_progress(&self, today: &str, total: usize) -> Result<Summary> {
        let today = progress::date(today)?;
        let path = inside(&self.root, "", PROGRESS)?;
        // Counts are only statistics: a missing or damaged file starts again.
        let mut log: Progress = fs::read_to_string(&path)
            .ok()
            .and_then(|json| serde_json::from_str(&json).ok())
            .unwrap_or_default();
        log.record(today, total)?;
        let json = serde_json::to_vec(&log).map_err(|e| Error::Invalid(e.to_string()))?;
        write_atomic(&path, &json)?;
        let s = self.load()?.settings;
        let deadline = (!s.deadline.is_empty()).then(|| progress::date(&s.deadline)).transpose()?;
        Ok(log.summary(today, s.daily_goal as usize, total, s.target as usize, deadline))
    }

    pub fn set_chapter_start(&self, start: u32) -> Result<()> {
        if start > 1 {
            return Err(Error::Invalid("numbering starts at 0 or 1".into()));
        }
        self.update(|m| {
            m.settings.chapter_start = start;
            Ok(())
        })
    }

    pub fn list_chapters(&self) -> Result<Vec<ChapterMeta>> {
        let m = self.load()?;
        let start = m.settings.chapter_start;
        let open = self.open_comment_counts();
        m.chapters
            .into_iter()
            .zip(start..)
            .map(|(c, number)| {
                let text = match fs::read_to_string(self.file(CHAPTERS, &c.id)?) {
                    Ok(text) => Some(text),
                    Err(e) if e.kind() == ErrorKind::NotFound => None,
                    Err(e) => return Err(e.into()),
                };
                Ok(ChapterMeta {
                    comments: open.get(&c.id).copied().unwrap_or(0),
                    id: c.id,
                    title: c.title,
                    number,
                    words: text.as_deref().map_or(0, count_words),
                    missing: text.is_none(),
                    part: c.part,
                    status: c.status,
                    synopsis: c.synopsis,
                })
            })
            .collect()
    }

    /// Adds an empty chapter after `after`, or first when `after` is `None`.
    pub fn create_chapter(&self, title: &str, after: Option<&str>) -> Result<String> {
        let title = clean_title(title)?;
        let mut m = self.load()?;
        let id = Uuid::new_v4().simple().to_string();
        // File first: an unlisted file is harmless, a listed but absent one is not.
        write_atomic(&self.file(CHAPTERS, &id)?, b"")?;
        place(&mut m, Entry { id: id.clone(), title, ..Entry::default() }, after)?;
        self.store(&m)?;
        Ok(id)
    }

    /// Adds a chapter for each file at the end of the book, in natural file-name
    /// order. Every file is read first, so a bad one adds nothing.
    pub fn import_chapters(&self, files: &[PathBuf]) -> Result<Vec<String>> {
        let mut files = files.to_vec();
        files.sort_by(|a, b| import::natural(&a.to_string_lossy(), &b.to_string_lossy()));
        let read = files
            .iter()
            .map(|f| import::read(f))
            .collect::<Result<Vec<_>>>()?;
        let mut m = self.load()?;
        let mut written: Vec<PathBuf> = Vec::new();
        let done = (|| {
            for chapter in read {
                let id = Uuid::new_v4().simple().to_string();
                let path = self.file(CHAPTERS, &id)?;
                write_atomic(&path, chapter.text.as_bytes())?;
                written.push(path);
                let part = m.chapters.last().map(|c| c.part.clone()).unwrap_or_default();
                m.chapters.push(Entry { id, title: clean_title(&chapter.title)?, part, ..Entry::default() });
            }
            self.store(&m)
        })();
        if let Err(e) = done {
            // Unlisted files are harmless, but there is no reason to keep them.
            written.iter().for_each(|p| drop(fs::remove_file(p)));
            return Err(e);
        }
        Ok(m.chapters[m.chapters.len() - written.len()..]
            .iter()
            .map(|c| c.id.clone())
            .collect())
    }

    /// Reads a chapter or a note.
    pub fn read_chapter(&self, id: &str) -> Result<ChapterText> {
        let text = self.current(id)?;
        Ok(ChapterText {
            revision: revision(&text),
            text,
        })
    }

    /// Saves only if the file still matches `expected`; returns the new revision.
    /// An empty `expected` allows a file that has disappeared to be written again.
    pub fn save_chapter(&self, id: &str, text: &str, expected: &str) -> Result<Saved> {
        let changed = || Error::Conflict("the file was changed by another program".into());
        let current = match self.current(id) {
            Ok(current) => Some(current),
            // The chapter is listed, so only its file has gone.
            Err(Error::NotFound(_)) if self.require(id).is_ok() => None,
            Err(e) => return Err(e),
        };
        let mut warning = None;
        match &current {
            Some(current) if current == text => {}
            Some(current) => {
                if revision(current) != expected {
                    return Err(changed());
                }
                // A history problem must not stop the writer's text being saved.
                warning = self
                    .history()
                    .and_then(|h| h.before_save(id, current, text, now()))
                    .err()
                    .map(|e| format!("Saved, but version history is not working: {e}"));
                write_atomic(&self.path_of(id)?, text.as_bytes())?;
            }
            None if expected.is_empty() => write_atomic(&self.path_of(id)?, text.as_bytes())?,
            None => return Err(changed()),
        }
        Ok(Saved {
            revision: revision(text),
            warning,
        })
    }

    pub fn list_versions(&self, id: &str) -> Result<Vec<Version>> {
        self.require(id)?;
        self.history()?.list(id)
    }

    pub fn read_version(&self, id: &str, version: i64) -> Result<String> {
        self.require(id)?;
        self.history()?.text(id, version)
    }

    /// Keeps the file as it is now. `outside` marks text about to be overwritten
    /// after another program changed it.
    pub fn save_version(&self, id: &str, outside: bool) -> Result<()> {
        let source = if outside { Source::BeforeOverwrite } else { Source::Manual };
        let text = self.current(id)?;
        self.history()?.record(id, &text, source, now())
    }

    /// Replaces the text with an earlier version, keeping the current one first.
    pub fn restore_version(&self, id: &str, version: i64) -> Result<()> {
        let current = self.current(id)?;
        let history = self.history()?;
        let text = history.text(id, version)?;
        history.record(id, &current, Source::BeforeRestore, now())?;
        write_atomic(&self.path_of(id)?, text.as_bytes())
    }

    /// Every chapter and note that contains `find`, with how many times.
    pub fn find_all(&self, find: &str, match_case: bool) -> Result<Vec<Found>> {
        replace::check(find)?;
        let mut out = Vec::new();
        for (id, title) in self.documents()? {
            let text = match self.current(&id) {
                Ok(text) => text,
                Err(Error::NotFound(_)) => continue,
                Err(e) => return Err(e),
            };
            let matches = replace::find(&text, find, match_case);
            if let Some(&first) = matches.first() {
                out.push(Found { id, title, count: matches.len(), sample: replace::sample(&text, first) });
            }
        }
        Ok(out)
    }

    /// Replaces in the listed documents only. Each is kept in its history first,
    /// so the change can be undone there. Returns how many replacements were made.
    pub fn replace_all(&self, find: &str, with: &str, match_case: bool, ids: &[String]) -> Result<usize> {
        replace::check(find)?;
        let known: HashSet<String> = self.documents()?.into_iter().map(|(id, _)| id).collect();
        if let Some(bad) = ids.iter().find(|id| !known.contains(*id)) {
            return Err(Error::NotFound(format!("there is no chapter {bad}")));
        }
        let history = self.history()?;
        let mut total = 0;
        for id in ids {
            let current = self.current(id)?;
            let (text, count) = replace::replace(&current, find, with, match_case);
            if count == 0 {
                continue;
            }
            history.record(id, &current, Source::BeforeReplace, now())?;
            write_atomic(&self.path_of(id)?, text.as_bytes())?;
            total += count;
        }
        Ok(total)
    }

    /// Chapters (not the trash) and notes, as (id, title).
    fn documents(&self) -> Result<Vec<(String, String)>> {
        let m = self.load()?;
        let listed = m.chapters.into_iter().map(|c| (c.id, c.title));
        let fixed = NOTE_NAMES.map(|(id, title)| (id.to_string(), title.to_string()));
        Ok(listed.chain(fixed).chain(m.bible.into_iter().map(|n| (n.id, n.title))).collect())
    }

    /// Searches chapters (not the trash) and notes.
    pub fn search(&self, query: &str) -> Result<Vec<SearchHit>> {
        let mut documents = Vec::new();
        for (id, title) in self.documents()? {
            let text = match self.current(&id) {
                Ok(text) => text,
                Err(Error::NotFound(_)) => continue,
                Err(e) => return Err(e),
            };
            documents.push(Document { id, title, text });
        }
        search::search(&inside(&self.root, APP, "index.db")?, &documents, query)
    }

    /// The whole book as one Markdown document. Fails rather than leave a chapter out.
    pub fn to_markdown(&self) -> Result<String> {
        let m = self.load()?;
        let mut out = format!("# {}\n", m.title);
        let s = &m.settings;
        if !s.subtitle.is_empty() {
            out.push_str(&format!("\n*{}*\n", s.subtitle));
        }
        if !s.author.is_empty() {
            out.push_str(&format!("\nby {}\n", s.author));
        }
        if !s.front.is_empty() {
            out.push_str(&format!("\n{}\n", s.front));
        }
        let (opening, intro, closing) = s.matter.sections();
        let page = |out: &mut String, section: &epub::Section| {
            if !section.heading.is_empty() {
                out.push_str(&format!("\n## {}\n", section.heading));
            }
            out.push_str(&format!("\n{}\n", section.text.trim()));
        };
        for section in opening.iter().chain(&intro) {
            page(&mut out, section);
        }
        let mut previous: Option<&Entry> = None;
        for (c, number) in m.chapters.iter().zip(m.settings.chapter_start..) {
            let text = self.current(&c.id).map_err(|e| match e {
                Error::NotFound(_) => {
                    Error::NotFound(format!("the file for chapter “{}” is missing", c.title))
                }
                e => e,
            })?;
            let level = if m.parts.is_empty() { "##" } else { "###" };
            if let Some(heading) = part_heading(&m, c, previous) {
                out.push_str(&format!("\n## {heading}\n"));
            }
            previous = Some(c);
            out.push_str(&format!("\n{level} Chapter {number}: {}\n", c.title));
            let text = links::plain(text.trim_matches(['\n', '\r']));
            if !text.is_empty() {
                out.push_str(&format!("\n{text}\n"));
            }
        }
        for section in &closing {
            page(&mut out, section);
        }
        Ok(out)
    }

    /// Writes the export to `destination`, which must be outside the book so it
    /// cannot replace the book's own files. The images it shows are copied into an
    /// `images` folder beside it; returns the names of any that could not be.
    pub fn export_markdown(&self, destination: &Path) -> Result<Vec<String>> {
        let parent = destination
            .parent()
            .ok_or_else(|| Error::UnsafePath("choose a file name".into()))?
            .canonicalize()?;
        if parent.starts_with(&self.root) {
            return Err(Error::UnsafePath(
                "save the export outside the book's folder".into(),
            ));
        }
        let text = self.to_markdown()?;
        let folder = parent.join(images::FOLDER);
        let (mut copies, mut missing) = (Vec::new(), Vec::new());
        // Every image is checked before anything is written.
        for name in images::used_in(&text) {
            let bytes = match images::load(&self.root, &name) {
                Ok((bytes, _)) => bytes,
                Err(Error::Io(m)) => return Err(Error::Io(m)),
                Err(_) => {
                    missing.push(name);
                    continue;
                }
            };
            let target = folder.join(&name);
            match fs::read(&target) {
                Ok(there) if there == bytes => {}
                Ok(_) => {
                    return Err(Error::Conflict(format!(
                        "{} is a different file; export to another folder",
                        target.display()
                    )))
                }
                Err(e) if e.kind() == ErrorKind::NotFound => copies.push((target, bytes)),
                Err(e) => return Err(e.into()),
            }
        }
        if !copies.is_empty() {
            fs::create_dir_all(&folder)?;
        }
        for (target, bytes) in copies {
            write_atomic(&target, &bytes)?;
        }
        write_atomic(destination, text.as_bytes())?;
        Ok(missing)
    }

    /// Copies an image into the book and returns its name there.
    /// The book as an EPUB file at `destination`. Returns the names of images that were missing.
    pub fn export_epub(&self, destination: &Path) -> Result<Vec<String>> {
        self.export_with(destination, epub::build)
    }

    /// The book as a Word file at `destination`. Returns the names of images that could not be included.
    pub fn export_docx(&self, destination: &Path) -> Result<Vec<String>> {
        self.export_with(destination, crate::docx::build)
    }

    fn export_with(
        &self,
        destination: &Path,
        build: epub::Builder,
    ) -> Result<Vec<String>> {
        let parent = destination
            .parent()
            .ok_or_else(|| Error::UnsafePath("choose a file name".into()))?
            .canonicalize()?;
        if parent.starts_with(&self.root) {
            return Err(Error::UnsafePath("save the export outside the book's folder".into()));
        }
        let m = self.load()?;
        let mut chapters = Vec::new();
        let mut previous: Option<&Entry> = None;
        for (c, number) in m.chapters.iter().zip(m.settings.chapter_start..) {
            let text = self.current(&c.id).map_err(|e| match e {
                Error::NotFound(_) => Error::NotFound(format!("the file for chapter “{}” is missing", c.title)),
                e => e,
            })?;
            let part = part_heading(&m, c, previous);
            previous = Some(c);
            let text = links::plain(&text);
            chapters.push(epub::Chapter { heading: format!("Chapter {number}: {}", c.title), text, part, figures: m.settings.number_figures.then_some(number) });
        }
        let s = &m.settings;
        let (opening, intro, closing) = s.matter.sections();
        let meta = epub::Meta {
            title: m.title.clone(),
            subtitle: s.subtitle.clone(),
            author: s.author.clone(),
            front: s.front.clone(),
            cover: s.cover.clone(),
            opening,
            intro,
            closing,
            smart: s.smart_punctuation,
        };
        let modified = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
        let (bytes, missing) = build(&meta, &chapters, &|name| images::load(&self.root, name), &modified)?;
        write_atomic(&parent.join(destination.file_name().ok_or_else(|| Error::UnsafePath("choose a file name".into()))?), &bytes)?;
        Ok(missing)
    }

    /// Adds a pasted picture and returns its name in the book.
    pub fn add_image_bytes(&self, bytes: &[u8]) -> Result<String> {
        images::add_bytes(&self.root, bytes)
    }

    /// The names of every image the book uses: in chapters, notes, the trash, the front matter and the cover.
    fn images_in_use(&self) -> Result<BTreeSet<String>> {
        let mut used = BTreeSet::new();
        for folder in [CHAPTERS, NOTES, TRASH] {
            let entries = match fs::read_dir(inside(&self.root, folder, "")?) {
                Ok(entries) => entries,
                Err(e) if e.kind() == ErrorKind::NotFound => continue,
                Err(e) => return Err(e.into()),
            };
            for entry in entries {
                let entry = entry?;
                if entry.file_type()?.is_file() && entry.file_name().to_string_lossy().ends_with(".md") {
                    used.extend(images::used_in(&fs::read_to_string(entry.path())?));
                }
            }
        }
        let s = self.load()?.settings;
        used.extend(images::used_in(&s.front));
        let (opening, intro, closing) = s.matter.sections();
        for section in opening.iter().chain(&intro).chain(&closing) {
            used.extend(images::used_in(&section.text));
        }
        if !s.cover.is_empty() {
            used.insert(s.cover);
        }
        Ok(used)
    }

    /// Images in the `images` folder that nothing in the book uses, with their sizes.
    pub fn unused_images(&self) -> Result<Vec<(String, u64)>> {
        images::unused(&self.root, &self.images_in_use()?)
    }

    /// Deletes the images nothing uses. A backup is made first, and it keeps a copy of each.
    pub fn remove_unused_images(&self) -> Result<usize> {
        let unused = self.unused_images()?;
        if unused.is_empty() {
            return Ok(0);
        }
        self.back_up()?;
        for (name, _) in &unused {
            match fs::remove_file(inside(&self.root, images::FOLDER, name)?) {
                Err(e) if e.kind() != ErrorKind::NotFound => return Err(e.into()),
                _ => {}
            }
        }
        Ok(unused.len())
    }

    pub fn add_image(&self, source: &Path) -> Result<String> {
        images::add(&self.root, source)
    }

    pub fn image(&self, name: &str) -> Result<(Vec<u8>, &'static str)> {
        images::load(&self.root, name)
    }

    pub fn back_up(&self) -> Result<PathBuf> {
        crate::backup::back_up(&self.root)
    }

    fn home(&self, id: &str) -> Result<Home> {
        if is_fixed_note(id) {
            return Ok(Home::Notes);
        }
        let m = self.load()?;
        if m.chapters.iter().any(|c| c.id == id) {
            Ok(Home::Chapters)
        } else if m.bible.iter().any(|n| n.id == id) {
            Ok(Home::Notes)
        } else {
            Err(Error::NotFound(format!("no chapter or note with id {id}")))
        }
    }

    /// Checks that `id` is a note or a listed chapter.
    fn require(&self, id: &str) -> Result<()> {
        self.home(id).map(|_| ())
    }

    fn path_of(&self, id: &str) -> Result<PathBuf> {
        match self.home(id)? {
            Home::Notes => {
                check_id_or_fixed(id)?;
                inside(&self.root, NOTES, &format!("{id}.md"))
            }
            Home::Chapters => self.file(CHAPTERS, id),
        }
    }

    /// The text on disk. A note that has never been written is empty.
    fn current(&self, id: &str) -> Result<String> {
        let home = self.home(id)?;
        match fs::read_to_string(self.path_of(id)?) {
            Ok(text) => Ok(text),
            Err(e) if e.kind() == ErrorKind::NotFound && home == Home::Notes => Ok(String::new()),
            Err(e) if e.kind() == ErrorKind::NotFound => {
                Err(Error::NotFound(format!("the file for {id} is missing")))
            }
            Err(e) => Err(e.into()),
        }
    }

    fn history(&self) -> Result<History> {
        History::open(&inside(&self.root, APP, "history.db")?)
    }

    /// Sets a chapter's status (one of `STATUSES`, or empty) and its synopsis.
    pub fn set_details(&self, id: &str, status: &str, synopsis: &str) -> Result<()> {
        if !status.is_empty() && !STATUSES.contains(&status) {
            return Err(Error::Invalid(format!("{status} is not a status")));
        }
        let synopsis = synopsis.trim();
        if synopsis.chars().count() > LONGEST_SYNOPSIS {
            return Err(Error::Invalid(format!("a synopsis can have at most {LONGEST_SYNOPSIS} characters")));
        }
        self.update(|m| {
            let at = position(&m.chapters, id)?;
            m.chapters[at].status = status.to_string();
            m.chapters[at].synopsis = synopsis.to_string();
            Ok(())
        })
    }

    pub fn rename_chapter(&self, id: &str, title: &str) -> Result<()> {
        let title = clean_title(title)?;
        self.update(|m| {
            let at = position(&m.chapters, id)?;
            m.chapters[at].title = title;
            Ok(())
        })
    }

    /// Moves a chapter to follow `after`, or to the front when `after` is `None`.
    pub fn move_chapter(&self, id: &str, after: Option<&str>) -> Result<()> {
        if after == Some(id) {
            return Err(Error::Invalid("a chapter cannot follow itself".into()));
        }
        self.update(|m| {
            let entry = m.chapters.remove(position(&m.chapters, id)?);
            place(m, entry, after)
        })
    }

    pub fn trash_chapter(&self, id: &str) -> Result<()> {
        let mut m = self.load()?;
        let entry = m.chapters.remove(position(&m.chapters, id)?);
        m.trash.push(Trashed {
            id: entry.id,
            title: entry.title,
            trashed_at: now(),
            status: entry.status,
            synopsis: entry.synopsis,
        });
        self.relocate(id, CHAPTERS, TRASH, &m)
    }

    pub fn list_trash(&self) -> Result<Vec<TrashedMeta>> {
        Ok(self
            .load()?
            .trash
            .into_iter()
            .map(|t| TrashedMeta {
                id: t.id,
                title: t.title,
                trashed_at: t.trashed_at,
            })
            .collect())
    }

    /// Restores a trashed chapter to the end of the book.
    pub fn restore_chapter(&self, id: &str) -> Result<()> {
        let mut m = self.load()?;
        let t = m.trash.remove(trash_position(&m.trash, id)?);
        let part = m.chapters.last().map(|c| c.part.clone()).unwrap_or_default();
        m.chapters.push(Entry {
            id: t.id,
            title: t.title,
            status: t.status,
            synopsis: t.synopsis,
            part,
        });
        self.relocate(id, TRASH, CHAPTERS, &m)
    }

    /// Permanently deletes a chapter that is already in the trash.
    pub fn delete_chapter(&self, id: &str) -> Result<()> {
        let mut m = self.load()?;
        m.trash.remove(trash_position(&m.trash, id)?);
        let path = self.file(TRASH, id)?;
        // Its history, comments and search entry go too: permanent means permanent.
        self.history()?.forget(id)?;
        self.forget_comments(id);
        self.store(&m)?;
        match fs::remove_file(path) {
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(e.into()),
            _ => {}
        }
        match fs::remove_file(inside(&self.root, APP, "index.db")?) {
            Err(e) if e.kind() != ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        }
    }

    /// Copy, record, then remove, so an interruption never loses the text.
    fn relocate(&self, id: &str, from: &str, to: &str, m: &Manifest) -> Result<()> {
        let source = self.file(from, id)?;
        let text = self.read(from, id)?;
        write_atomic(&self.file(to, id)?, text.as_bytes())?;
        self.store(m)?;
        fs::remove_file(source)?;
        Ok(())
    }

    fn file(&self, folder: &str, id: &str) -> Result<PathBuf> {
        check_id(id)?;
        inside(&self.root, folder, &format!("{id}.md"))
    }

    fn read(&self, folder: &str, id: &str) -> Result<String> {
        fs::read_to_string(self.file(folder, id)?).map_err(|e| match e.kind() {
            ErrorKind::NotFound => Error::NotFound(format!("the file for {id} is missing")),
            _ => e.into(),
        })
    }

    fn load(&self) -> Result<Manifest> {
        let path = inside(&self.root, "", MANIFEST)?;
        let json = fs::read_to_string(path).map_err(|e| match e.kind() {
            ErrorKind::NotFound => {
                Error::InvalidBook(format!("{} has no {MANIFEST}", self.root.display()))
            }
            _ => e.into(),
        })?;
        let m: Manifest = serde_json::from_str(&json)
            .map_err(|e| Error::InvalidBook(format!("{MANIFEST} is damaged: {e}")))?;
        if m.format != FORMAT {
            return Err(Error::InvalidBook(format!(
                "unsupported book format {}",
                m.format
            )));
        }
        let mut m = m;
        let mut seen = HashSet::new();
        let ids = m.chapters.iter().map(|c| &c.id);
        for id in ids.chain(m.trash.iter().map(|t| &t.id)).chain(m.parts.iter().map(|p| &p.id)).chain(m.bible.iter().map(|n| &n.id)) {
            check_id(id)?;
            if !seen.insert(id) {
                return Err(Error::InvalidBook(format!("{MANIFEST} lists {id} twice")));
            }
        }
        if let Some(c) = m.chapters.iter().find(|c| !c.part.is_empty() && !m.parts.iter().any(|p| p.id == c.part)) {
            return Err(Error::InvalidBook(format!("{MANIFEST} puts chapter {} in a part that does not exist", c.id)));
        }
        let parts = m.parts.clone();
        m.chapters.sort_by_key(|c| rank(&parts, &c.part)); // stable: keeps the order within a part
        Ok(m)
    }

    fn store(&self, m: &Manifest) -> Result<()> {
        let json = serde_json::to_string_pretty(m)
            .map_err(|e| Error::InvalidBook(e.to_string()))?;
        write_atomic(&inside(&self.root, "", MANIFEST)?, json.as_bytes())
    }

    fn update(&self, change: impl FnOnce(&mut Manifest) -> Result<()>) -> Result<()> {
        let mut m = self.load()?;
        change(&mut m)?;
        self.store(&m)
    }
}

mod agents;
mod comments;
pub use comments::Comment;
mod notes;
pub use notes::Mention;
mod parts;
#[cfg(test)]
mod tests;
