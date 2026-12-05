//! Full-text search in `.app/index.db`. The index is only a copy of the files and
//! is brought up to date before each search.

use std::collections::HashMap;
use std::fs;
use std::path::Path;

use rusqlite::{params, Connection, ErrorCode};
use serde::Serialize;

use crate::error::Result;
use crate::files::revision;

pub struct Document {
    pub id: String,
    pub title: String,
    pub text: String,
}

#[derive(Debug, Serialize)]
pub struct SearchHit {
    pub id: String,
    pub title: String,
    /// Surrounding text, with matches between U+0001 and U+0002.
    pub snippet: String,
}

/// Results come in the order of `documents`.
pub fn search(path: &Path, documents: &[Document], query: &str) -> Result<Vec<SearchHit>> {
    // Quoting each word keeps punctuation from being read as query syntax.
    let terms: Vec<String> = query
        .split_whitespace()
        .filter(|w| w.chars().any(char::is_alphanumeric))
        .map(|w| format!("\"{}\"*", w.replace('"', "\"\"")))
        .collect();
    if terms.is_empty() {
        return Ok(Vec::new());
    }
    let expression = terms.join(" ");
    match run(path, documents, &expression) {
        Err(e) if damaged(&e) => {
            fs::remove_file(path)?;
            Ok(run(path, documents, &expression)?)
        }
        result => Ok(result?),
    }
}

fn damaged(e: &rusqlite::Error) -> bool {
    matches!(
        e.sqlite_error_code(),
        Some(ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt)
    )
}

fn run(path: &Path, documents: &[Document], expression: &str) -> rusqlite::Result<Vec<SearchHit>> {
    let mut db = Connection::open(path)?;
    // Marks count as parts of words, so scripts such as Devanagari stay whole.
    db.execute_batch(
        "CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5 (
             id UNINDEXED, hash UNINDEXED, title, body,
             tokenize = \"unicode61 remove_diacritics 2 categories 'L* M* N* Co'\"
         );",
    )?;
    let tx = db.transaction()?;
    let mut indexed: HashMap<String, String> = tx
        .prepare("SELECT id, hash FROM docs")?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    for d in documents {
        let hash = revision(&format!("{}\0{}", d.title, d.text));
        if indexed.remove(&d.id).as_ref() != Some(&hash) {
            tx.execute("DELETE FROM docs WHERE id = ?1", [&d.id])?;
            tx.execute(
                "INSERT INTO docs (id, hash, title, body) VALUES (?1, ?2, ?3, ?4)",
                params![d.id, hash, d.title, d.text],
            )?;
        }
    }
    for gone in indexed.keys() {
        tx.execute("DELETE FROM docs WHERE id = ?1", [gone])?;
    }
    tx.commit()?;

    let mut found: HashMap<String, String> = db
        .prepare(
            "SELECT id, snippet(docs, -1, char(1), char(2), '…', 14) FROM docs WHERE docs MATCH ?1",
        )?
        .query_map([expression], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(documents
        .iter()
        .filter_map(|d| {
            found.remove(&d.id).map(|snippet| SearchHit {
                id: d.id.clone(),
                title: d.title.clone(),
                snippet,
            })
        })
        .collect())
}
