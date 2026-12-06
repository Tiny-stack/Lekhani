//! Helping other programs work on a book: noticing their changes, and telling them the rules.

use super::*;

/// Both names are written, since agents look for one or the other.
const INSTRUCTION_FILES: [&str; 2] = ["AGENTS.md", "CLAUDE.md"];
const INSTRUCTIONS: &str = include_str!("agent_instructions.md");

impl Book {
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
                if !entry.file_type()?.is_file() || (folder.is_empty() && name != MANIFEST) {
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
