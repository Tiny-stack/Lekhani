//! Helping other programs work on a book: noticing their changes, and telling them the rules.

use std::fs::File;

use super::*;

/// Both names are written, since agents look for one or the other.
const INSTRUCTION_FILES: [&str; 2] = ["AGENTS.md", "CLAUDE.md"];
const INSTRUCTIONS: &str = include_str!("agent_instructions.md");

/// Held while one program reads and changes the book's files, so the app and an agent's server
/// never rewrite `book.json` at once. The system releases it when this is dropped, or when the
/// program that held it dies.
pub struct BookLock {
    _file: File,
}

const ACCESS_FILE: &str = "agents.json";

impl Book {
    /// Waits until no other program is working in this book, then keeps others out.
    pub fn lock(&self) -> Result<BookLock> {
        fs::create_dir_all(self.root.join(APP))?;
        let file = fs::OpenOptions::new().create(true).truncate(false).write(true).open(inside(&self.root, APP, "lock")?)?;
        file.lock()?;
        Ok(BookLock { _file: file })
    }

    /// Whether the writer has allowed agents to work on this book. Off unless turned on.
    pub fn agent_access(&self) -> bool {
        inside(&self.root, APP, ACCESS_FILE)
            .ok()
            .and_then(|p| fs::read_to_string(p).ok())
            .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
            .is_some_and(|v| v["enabled"] == true)
    }

    pub fn set_agent_access(&self, on: bool) -> Result<()> {
        fs::create_dir_all(self.root.join(APP))?;
        write_atomic(&inside(&self.root, APP, ACCESS_FILE)?, serde_json::json!({ "enabled": on }).to_string().as_bytes())
    }

    /// Keeps the text as it is now, before an agent changes it.
    pub fn keep_before_agent(&self, id: &str) -> Result<()> {
        let text = self.current(id)?;
        self.history()?.record(id, &text, Source::BeforeAgent, now())
    }

    /// Whether `id` names a note (fixed or in the story bible) rather than a chapter.
    pub fn is_note(&self, id: &str) -> Result<bool> {
        Ok(matches!(self.home(id)?, Home::Notes))
    }

    /// The fixed notes and the story bible, as (id, title, kind).
    pub fn all_notes(&self) -> Result<Vec<(String, String, String)>> {
        let fixed = NOTE_NAMES.iter().map(|(id, title)| (id.to_string(), title.to_string(), "note".to_string()));
        Ok(fixed.chain(self.list_notes()?.into_iter().map(|n| (n.id, n.title, n.kind))).collect())
    }
    /// A short code that changes whenever the manifest, a chapter or a note changes on disk,
    /// whoever changed it. The app compares it now and then to know when to look again.
    pub fn fingerprint(&self) -> Result<String> {
        let mut hash: u64 = 0xcbf29ce484222325;
        let mut feed = |bytes: &[u8]| {
            for byte in bytes {
                hash = (hash ^ u64::from(*byte)).wrapping_mul(0x100000001b3);
            }
        };
        for folder in ["", CHAPTERS, NOTES] {
            let mut files = Vec::new();
            for entry in fs::read_dir(inside(&self.root, folder, "")?)? {
                let entry = entry?;
                let name = entry.file_name().to_string_lossy().into_owned();
                // Only the manifest in the book's own folder; every file in the others.
                if !entry.file_type()?.is_file() || (folder.is_empty() && name != MANIFEST && name != comments::FILE) {
                    continue;
                }
                let meta = entry.metadata()?;
                let changed = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
                files.push((name, changed, meta.len()));
            }
            files.sort();
            for (name, changed, len) in files {
                feed(folder.as_bytes());
                feed(name.as_bytes());
                feed(&changed.to_le_bytes());
                feed(&len.to_le_bytes());
            }
        }
        Ok(format!("{hash:016x}"))
    }

    /// Keeps `text` in a chapter's history as it was before another program changed the file.
    pub fn keep_before_external(&self, id: &str, text: &str) -> Result<()> {
        self.require(id)?;
        self.history()?.record(id, text, Source::BeforeExternal, now())
    }

    /// Writes AGENTS.md and CLAUDE.md in the book's folder, leaving any that exist alone.
    /// Returns the names of the files written.
    pub fn write_agent_instructions(&self) -> Result<Vec<String>> {
        let title = self.load()?.title;
        let text = INSTRUCTIONS.replace("{title}", &title);
        let mut written = Vec::new();
        for name in INSTRUCTION_FILES {
            let path = inside(&self.root, "", name)?;
            if path.exists() {
                continue;
            }
            write_atomic(&path, text.as_bytes())?;
            written.push(name.to_string());
        }
        Ok(written)
    }
}
