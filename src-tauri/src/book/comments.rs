//! Comments on passages, for revising. They live in `comments.json` beside `book.json`, not in the
//! chapter text, so exports never contain them and a program that edits a chapter cannot break
//! them. Each remembers the words it was made on, and a little of the text around them, so the
//! page can find the passage again after the text has been edited.

use std::collections::HashMap;

use super::*;

pub(super) const FILE: &str = "comments.json";
const MAX_QUOTE: usize = 1000;
const MAX_CONTEXT: usize = 80;
const MAX_BODY: usize = 2000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    pub id: String,
    /// The chapter or note it is on.
    pub chapter: String,
    /// The words it was made on.
    pub quote: String,
    /// Text just before and after the quote when it was made, to tell apart repeated words.
    #[serde(default)]
    pub before: String,
    #[serde(default)]
    pub after: String,
    pub body: String,
    pub created: u64,
    #[serde(default)]
    pub resolved: bool,
}

#[derive(Default, Serialize, Deserialize)]
struct Stored {
    #[serde(default)]
    comments: Vec<Comment>,
}

/// The last `n` characters of `s` (or the first, when `end` is false).
fn edge(s: &str, n: usize, end: bool) -> String {
    let count = s.chars().count();
    if end {
        s.chars().skip(count.saturating_sub(n)).collect()
    } else {
        s.chars().take(n).collect()
    }
}

impl Book {
    fn read_comments(&self) -> Result<Stored> {
        match fs::read_to_string(inside(&self.root, "", FILE)?) {
            Ok(text) => serde_json::from_str(&text).map_err(|e| Error::InvalidBook(format!("{FILE} is damaged: {e}"))),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(Stored::default()),
            Err(e) => Err(e.into()),
        }
    }

    fn write_comments(&self, stored: &Stored) -> Result<()> {
        let path = inside(&self.root, "", FILE)?;
        if stored.comments.is_empty() {
            return match fs::remove_file(path) {
                Err(e) if e.kind() != ErrorKind::NotFound => Err(e.into()),
                _ => Ok(()),
            };
        }
        let text = serde_json::to_string_pretty(stored).map_err(|e| Error::Io(e.to_string()))?;
        write_atomic(&path, text.as_bytes())
    }

    /// The comments on one chapter or note, or on every one, oldest first.
    pub fn list_comments(&self, chapter: Option<&str>) -> Result<Vec<Comment>> {
        let mut all = self.read_comments()?.comments;
        if let Some(id) = chapter {
            all.retain(|c| c.chapter == id);
        }
        all.sort_by_key(|c| c.created);
        Ok(all)
    }

    /// How many unresolved comments each chapter has. A problem reading them shows as none.
    pub(super) fn open_comment_counts(&self) -> HashMap<String, usize> {
        let mut counts = HashMap::new();
        for c in self.read_comments().map(|s| s.comments).unwrap_or_default() {
            if !c.resolved {
                *counts.entry(c.chapter).or_default() += 1;
            }
        }
        counts
    }

    pub fn add_comment(&self, chapter: &str, quote: &str, before: &str, after: &str, body: &str) -> Result<Comment> {
        self.require(chapter)?;
        let (quote, body) = (quote.trim(), body.trim());
        if quote.is_empty() {
            return Err(Error::Invalid("select the words to comment on".into()));
        }
        if quote.chars().count() > MAX_QUOTE {
            return Err(Error::Invalid(format!("select at most {MAX_QUOTE} characters to comment on")));
        }
        if body.is_empty() {
            return Err(Error::Invalid("write the comment".into()));
        }
        if body.chars().count() > MAX_BODY {
            return Err(Error::Invalid(format!("a comment can be at most {MAX_BODY} characters")));
        }
        let mut stored = self.read_comments()?;
        let comment = Comment {
            id: Uuid::new_v4().simple().to_string(),
            chapter: chapter.to_string(),
            quote: quote.to_string(),
            before: edge(before, MAX_CONTEXT, true),
            after: edge(after, MAX_CONTEXT, false),
            body: body.to_string(),
            created: now(),
            resolved: false,
        };
        stored.comments.push(comment.clone());
        self.write_comments(&stored)?;
        Ok(comment)
    }

    fn change_comment(&self, id: &str, change: impl FnOnce(&mut Comment) -> Result<()>) -> Result<()> {
        let mut stored = self.read_comments()?;
        let comment = stored
            .comments
            .iter_mut()
            .find(|c| c.id == id)
            .ok_or_else(|| Error::NotFound(format!("there is no comment {id}")))?;
        change(comment)?;
        self.write_comments(&stored)
    }

    pub fn edit_comment(&self, id: &str, body: &str) -> Result<()> {
        let body = body.trim().to_string();
        if body.is_empty() || body.chars().count() > MAX_BODY {
            return Err(Error::Invalid(format!("a comment is 1 to {MAX_BODY} characters")));
        }
        self.change_comment(id, |c| {
            c.body = body;
            Ok(())
        })
    }

    pub fn resolve_comment(&self, id: &str, resolved: bool) -> Result<()> {
        self.change_comment(id, |c| {
            c.resolved = resolved;
            Ok(())
        })
    }

    pub fn delete_comment(&self, id: &str) -> Result<()> {
        let mut stored = self.read_comments()?;
        let before = stored.comments.len();
        stored.comments.retain(|c| c.id != id);
        if stored.comments.len() == before {
            return Err(Error::NotFound(format!("there is no comment {id}")));
        }
        self.write_comments(&stored)
    }

    /// Removes every comment on a chapter or note that is gone for good. A problem is not an error:
    /// the document is already gone.
    pub(super) fn forget_comments(&self, chapter: &str) {
        if let Ok(mut stored) = self.read_comments() {
            let before = stored.comments.len();
            stored.comments.retain(|c| c.chapter != chapter);
            if stored.comments.len() != before {
                let _ = self.write_comments(&stored);
            }
        }
    }

    /// After a chapter is split, comments whose words went into the new chapter go with them.
    pub(super) fn move_comments(&self, from: &str, to: &str, kept: &str, moved: &str) {
        if let Ok(mut stored) = self.read_comments() {
            let mut changed = false;
            for c in stored.comments.iter_mut().filter(|c| c.chapter == from) {
                if !kept.contains(&c.quote) && moved.contains(&c.quote) {
                    c.chapter = to.to_string();
                    changed = true;
                }
            }
            if changed {
                let _ = self.write_comments(&stored);
            }
        }
    }
}
