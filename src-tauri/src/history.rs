//! Compressed snapshots in `.app/history.db`. Unlike the search index this cannot
//! be rebuilt, so a damaged database is reported and never deleted.

use std::collections::HashSet;
use std::io::{Read, Write};
use std::path::Path;

use flate2::{read::DeflateDecoder, write::DeflateEncoder, Compression};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::{Error, Result};

const AUTO_INTERVAL: u64 = 5 * 60;
/// A save that removes at least this many characters, and a fifth of the text,
/// keeps the earlier version however recent the last snapshot is.
const BIG_CUT: usize = 500;
const DAY: u64 = 24 * 60 * 60;

/// Why a version was kept. Only automatic ones are ever thinned out.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Source {
    Auto,
    Manual,
    BeforeRestore,
    BeforeOverwrite,
    BeforeReplace,
    BeforeSplit,
    BeforeExternal,
    BeforeAgent,
}

impl Source {
    fn name(self) -> &'static str {
        match self {
            Source::Auto => "auto",
            Source::Manual => "manual",
            Source::BeforeRestore => "beforeRestore",
            Source::BeforeOverwrite => "beforeOverwrite",
            Source::BeforeReplace => "beforeReplace",
            Source::BeforeSplit => "beforeSplit",
            Source::BeforeExternal => "beforeExternal",
            Source::BeforeAgent => "beforeAgent",
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    pub id: i64,
    /// Seconds since 1970.
    pub created_at: u64,
    pub source: String,
    pub words: usize,
}

pub struct History(Connection);

impl History {
    pub fn open(path: &Path) -> Result<History> {
        let db = Connection::open(path)?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS versions (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 doc TEXT NOT NULL,
                 created INTEGER NOT NULL,
                 source TEXT NOT NULL,
                 words INTEGER NOT NULL,
                 body BLOB NOT NULL
             );
             CREATE INDEX IF NOT EXISTS versions_doc ON versions (doc, id);",
        )?;
        Ok(History(db))
    }

    fn latest(&self, doc: &str) -> Result<Option<(i64, u64, String)>> {
        let row = self
            .0
            .query_row(
                "SELECT id, created, body FROM versions WHERE doc = ?1 ORDER BY id DESC LIMIT 1",
                [doc],
                |r| Ok((r.get(0)?, r.get::<_, i64>(1)? as u64, r.get::<_, Vec<u8>>(2)?)),
            )
            .optional()?;
        row.map(|(id, created, body)| Ok((id, created, unpack(&body)?)))
            .transpose()
    }

    /// Called with the text a save is about to replace.
    pub fn before_save(&self, doc: &str, old: &str, new: &str, now: u64) -> Result<()> {
        let removed = old.len().saturating_sub(new.len());
        let big_cut = removed >= BIG_CUT && removed * 5 >= old.len();
        let due = match self.latest(doc)? {
            Some((_, created, _)) => now.saturating_sub(created) >= AUTO_INTERVAL,
            None => true,
        };
        if due || big_cut {
            self.record(doc, old, Source::Auto, now)?;
        }
        Ok(())
    }

    /// Keeps `text` as a version, unless it is empty or already the newest one.
    pub fn record(&self, doc: &str, text: &str, source: Source, now: u64) -> Result<()> {
        if text.is_empty() {
            return Ok(());
        }
        match self.latest(doc)? {
            Some((id, _, newest)) if newest == text => {
                // Asking for a version of an automatic one makes it permanent.
                if source != Source::Auto {
                    self.0.execute(
                        "UPDATE versions SET source = ?1 WHERE id = ?2 AND source = 'auto'",
                        params![source.name(), id],
                    )?;
                }
            }
            _ => {
                self.0.execute(
                    "INSERT INTO versions (doc, created, source, words, body)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![
                        doc,
                        now as i64,
                        source.name(),
                        crate::book::count_words(text) as i64,
                        pack(text)?
                    ],
                )?;
                self.thin(doc, now)?;
            }
        }
        Ok(())
    }

    /// Automatic versions: all from the last day, then one a day for a month,
    /// then one a week.
    fn thin(&self, doc: &str, now: u64) -> Result<()> {
        let mut query = self.0.prepare(
            "SELECT id, created FROM versions WHERE doc = ?1 AND source = 'auto' ORDER BY id DESC",
        )?;
        let rows: Vec<(i64, u64)> = query
            .query_map([doc], |r| Ok((r.get(0)?, r.get::<_, i64>(1)? as u64)))?
            .collect::<rusqlite::Result<_>>()?;
        let mut kept = HashSet::new();
        for (id, created) in rows {
            let age = now.saturating_sub(created);
            if age < DAY {
                continue;
            }
            let span = if age < 30 * DAY { DAY } else { 7 * DAY };
            if !kept.insert((span, created / span)) {
                self.0.execute("DELETE FROM versions WHERE id = ?1", [id])?;
            }
        }
        Ok(())
    }

    /// Newest first.
    pub fn list(&self, doc: &str) -> Result<Vec<Version>> {
        let mut query = self.0.prepare(
            "SELECT id, created, source, words FROM versions WHERE doc = ?1 ORDER BY id DESC",
        )?;
        let rows = query.query_map([doc], |r| {
            Ok(Version {
                id: r.get(0)?,
                created_at: r.get::<_, i64>(1)? as u64,
                source: r.get(2)?,
                words: r.get::<_, i64>(3)? as usize,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn text(&self, doc: &str, version: i64) -> Result<String> {
        let body: Option<Vec<u8>> = self
            .0
            .query_row(
                "SELECT body FROM versions WHERE doc = ?1 AND id = ?2",
                params![doc, version],
                |r| r.get(0),
            )
            .optional()?;
        unpack(&body.ok_or_else(|| Error::NotFound("that version no longer exists".into()))?)
    }

    pub fn forget(&self, doc: &str) -> Result<()> {
        // Overwrite the removed text rather than leaving it in the file.
        self.0.execute_batch("PRAGMA secure_delete = ON;")?;
        self.0.execute("DELETE FROM versions WHERE doc = ?1", [doc])?;
        Ok(())
    }
}

fn pack(text: &str) -> Result<Vec<u8>> {
    let mut out = DeflateEncoder::new(Vec::new(), Compression::default());
    out.write_all(text.as_bytes())?;
    Ok(out.finish()?)
}

fn unpack(body: &[u8]) -> Result<String> {
    let mut text = String::new();
    DeflateDecoder::new(body).read_to_string(&mut text)?;
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn history() -> History {
        History::open(Path::new(":memory:")).unwrap()
    }

    #[test]
    fn spaces_out_automatic_versions_but_keeps_big_cuts() {
        let h = history();
        h.before_save("a", "one", "one two", 1000).unwrap();
        h.before_save("a", "one two", "one two three", 1010).unwrap();
        assert_eq!(h.list("a").unwrap().len(), 1);
        h.before_save("a", "one two three", "x", 1000 + AUTO_INTERVAL).unwrap();
        assert_eq!(h.list("a").unwrap().len(), 2);
        let long = "word ".repeat(300);
        h.before_save("a", &long, "", 1001 + AUTO_INTERVAL).unwrap();
        let newest = h.list("a").unwrap().remove(0);
        assert_eq!(newest.words, 300);
        assert_eq!(h.text("a", newest.id).unwrap(), long);
        assert!(h.text("b", newest.id).is_err());
    }

    #[test]
    fn thins_old_automatic_versions_only() {
        let h = history();
        let start = 100 * 7 * DAY;
        h.record("a", "kept by hand", Source::Manual, start).unwrap();
        for hour in 0..48 {
            let text = format!("draft {hour}");
            h.record("a", &text, Source::Auto, start + hour * 3600).unwrap();
        }
        h.record("a", "much later", Source::Auto, start + 10 * DAY).unwrap();
        let left = h.list("a").unwrap();
        // two days of drafts become one each, plus the new one and the manual one
        assert_eq!(left.len(), 4);
        assert_eq!(left.last().unwrap().source, "manual");
    }

    #[test]
    fn asking_to_keep_the_newest_version_protects_it() {
        let h = history();
        h.record("a", "same", Source::Auto, 1).unwrap();
        h.record("a", "same", Source::Manual, 2).unwrap();
        let versions = h.list("a").unwrap();
        assert_eq!((versions.len(), versions[0].source.as_str()), (1, "manual"));
    }
}
