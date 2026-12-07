//! The story bible: characters, places and other notes the writer adds, and links to them.

use super::*;

const NOTE_TEMPLATES: [(&str, &str); 3] = [
    ("character", "## Appearance\n\n\n## Personality\n\n\n## Background\n\n\n## Relationships\n\n"),
    ("place", "## Description\n\n\n## History\n\n\n## Who is here\n\n"),
    ("note", ""),
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mention {
    pub id: String,
    pub title: String,
    pub number: u32,
}

fn clean_note_title(title: &str) -> Result<String> {
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.is_empty() || title.chars().count() > 100 {
        return Err(Error::Invalid("a note's title needs 1 to 100 characters".into()));
    }
    // A link is written between square brackets and may use a bar for other words.
    if title.contains(['[', ']', '|']) {
        return Err(Error::Invalid("a note's title cannot contain [ ] or |".into()));
    }
    Ok(title)
}

fn lower(text: &str) -> String {
    text.chars().flat_map(char::to_lowercase).collect()
}

impl Book {
    pub fn list_notes(&self) -> Result<Vec<NoteMeta>> {
        Ok(self.load()?.bible.into_iter().map(|n| NoteMeta { id: n.id, title: n.title, kind: n.kind }).collect())
    }

    fn check_free(m: &Manifest, title: &str, except: Option<&str>) -> Result<()> {
        let taken = NOTE_NAMES.iter().any(|(_, t)| lower(t) == lower(title))
            || m.bible.iter().any(|n| Some(n.id.as_str()) != except && lower(&n.title) == lower(title));
        if taken {
            return Err(Error::Invalid(format!("there is already a note called “{title}”")));
        }
        Ok(())
    }

    pub fn create_note(&self, kind: &str, title: &str) -> Result<String> {
        if !KINDS.contains(&kind) {
            return Err(Error::Invalid(format!("{kind} is not a kind of note")));
        }
        let title = clean_note_title(title)?;
        let mut m = self.load()?;
        Self::check_free(&m, &title, None)?;
        let id = Uuid::new_v4().simple().to_string();
        let template = NOTE_TEMPLATES.iter().find(|(k, _)| *k == kind).map_or("", |(_, t)| *t);
        let text = template;
        // File first, as for chapters.
        write_atomic(&inside(&self.root, NOTES, &format!("{id}.md"))?, text.as_bytes())?;
        m.bible.push(Note { id: id.clone(), title, kind: kind.to_string() });
        self.store(&m)?;
        Ok(id)
    }

    /// Renames a note. With `update_links`, links to it elsewhere follow the new name;
    /// each changed text is first kept in its history. Returns how many links changed.
    pub fn rename_note(&self, id: &str, title: &str, update_links: bool) -> Result<usize> {
        let title = clean_note_title(title)?;
        let m = self.load()?;
        Self::check_free(&m, &title, Some(id))?;
        let old = m.bible.iter().find(|n| n.id == id).ok_or_else(|| Error::NotFound(format!("no note with id {id}")))?.title.clone();
        let mut changed = 0;
        if update_links && lower(&old) != lower(&title) {
            let history = self.history()?;
            for (doc, _) in self.documents()? {
                let text = match self.current(&doc) {
                    Ok(text) => text,
                    Err(Error::NotFound(_)) => continue,
                    Err(e) => return Err(e),
                };
                let (new_text, count) = links::rename(&text, &old, &title);
                if count > 0 {
                    history.record(&doc, &text, Source::BeforeReplace, now())?;
                    write_atomic(&self.path_of(&doc)?, new_text.as_bytes())?;
                    changed += count;
                }
            }
        }
        self.update(|m| {
            m.bible.iter_mut().find(|n| n.id == id).ok_or_else(|| Error::NotFound(format!("no note with id {id}")))?.title = title;
            Ok(())
        })?;
        Ok(changed)
    }

    /// Removes a note from the book. Its file is kept in the trash folder.
    pub fn delete_note(&self, id: &str) -> Result<()> {
        self.forget_comments(id);
        let mut m = self.load()?;
        let at = m.bible.iter().position(|n| n.id == id).ok_or_else(|| Error::NotFound(format!("no note with id {id}")))?;
        m.bible.remove(at);
        self.store(&m)?;
        let from = inside(&self.root, NOTES, &format!("{id}.md"))?;
        if from.exists() {
            fs::rename(from, inside(&self.root, TRASH, &format!("note-{id}.md"))?)?;
        }
        Ok(())
    }

    /// The chapters that link to a note.
    pub fn mentions(&self, id: &str) -> Result<Vec<Mention>> {
        let m = self.load()?;
        let title = NOTE_NAMES
            .iter()
            .find(|(n, _)| *n == id)
            .map(|(_, t)| t.to_string())
            .or_else(|| m.bible.iter().find(|n| n.id == id).map(|n| n.title.clone()))
            .ok_or_else(|| Error::NotFound(format!("no note with id {id}")))?;
        let mut out = Vec::new();
        for (c, number) in m.chapters.iter().zip(m.settings.chapter_start..) {
            match self.current(&c.id) {
                Ok(text) if links::mentions(&text, &title) => out.push(Mention { id: c.id.clone(), title: c.title.clone(), number }),
                Ok(_) | Err(Error::NotFound(_)) => {}
                Err(e) => return Err(e),
            }
        }
        Ok(out)
    }
}
