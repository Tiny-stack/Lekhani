//! Parts: headings that group consecutive chapters, and splitting a chapter in two.

use super::*;

const LONGEST_PART: usize = 200;

impl Book {
    pub fn list_parts(&self) -> Result<Vec<PartMeta>> {
        Ok(self.load()?.parts.into_iter().map(|p| PartMeta { id: p.id, title: p.title }).collect())
    }

    /// Adds a part. With a chapter in `before`, that chapter and those after it in its
    /// part move into the new part; with `None` the part is added empty, at the end.
    pub fn create_part(&self, title: &str, before: Option<&str>) -> Result<String> {
        let title = clean_part(title)?;
        let id = Uuid::new_v4().simple().to_string();
        self.update(|m| {
            match before {
                None => m.parts.push(Part { id: id.clone(), title }),
                Some(chapter) => {
                    let at = position(&m.chapters, chapter)?;
                    let old = m.chapters[at].part.clone();
                    let slot = if old.is_empty() { 0 } else { rank(&m.parts, &old) };
                    for c in m.chapters[at..].iter_mut().take_while(|c| c.part == old) {
                        c.part = id.clone();
                    }
                    m.parts.insert(slot, Part { id: id.clone(), title });
                }
            }
            Ok(())
        })?;
        Ok(id)
    }

    pub fn rename_part(&self, id: &str, title: &str) -> Result<()> {
        let title = clean_part(title)?;
        self.update(|m| {
            m.parts.iter_mut().find(|p| p.id == id).ok_or_else(|| not_a_part(id))?.title = title;
            Ok(())
        })
    }

    /// Removes the heading. Its chapters stay, and join the part before it.
    pub fn delete_part(&self, id: &str) -> Result<()> {
        self.update(|m| {
            let at = m.parts.iter().position(|p| p.id == id).ok_or_else(|| not_a_part(id))?;
            let before = if at == 0 { String::new() } else { m.parts[at - 1].id.clone() };
            m.chapters.iter_mut().filter(|c| c.part == id).for_each(|c| c.part = before.clone());
            m.parts.remove(at);
            Ok(())
        })
    }

    /// Moves a part, with its chapters, one place up (`-1`) or down (`1`).
    pub fn move_part(&self, id: &str, delta: i32) -> Result<()> {
        self.update(|m| {
            let at = m.parts.iter().position(|p| p.id == id).ok_or_else(|| not_a_part(id))?;
            let to = at as i64 + i64::from(delta.signum());
            if to >= 0 && (to as usize) < m.parts.len() {
                m.parts.swap(at, to as usize);
            }
            Ok(()) // `load` puts the chapters in the new order
        })
    }

    /// Moves the lines from `at_line` (counted from 0) on into a new chapter after this one.
    /// The whole text stays in the chapter's history. Returns the new chapter's id.
    pub fn split_chapter(&self, id: &str, at_line: usize, title: &str) -> Result<String> {
        let title = clean_title(title)?;
        let text = self.current(id)?;
        let offset = text
            .split_inclusive('\n')
            .take(at_line)
            .map(str::len)
            .sum::<usize>();
        let (head, tail) = (text[..offset].trim_end(), text[offset..].trim_start_matches(['\n', '\r']));
        if at_line == 0 || head.is_empty() || tail.trim().is_empty() {
            return Err(Error::Invalid("put the cursor on a line with text above and below it".into()));
        }
        let mut m = self.load()?;
        let new_id = Uuid::new_v4().simple().to_string();
        // Order: the old text is kept, the new file exists, then the book lists it, then the old chapter is cut.
        self.history()?.record(id, &text, Source::BeforeSplit, now())?;
        write_atomic(&self.file(CHAPTERS, &new_id)?, tail.as_bytes())?;
        place(&mut m, Entry { id: new_id.clone(), title, ..Entry::default() }, Some(id))?;
        self.store(&m)?;
        write_atomic(&self.path_of(id)?, format!("{head}\n").as_bytes())?;
        self.move_comments(id, &new_id, head, tail);
        Ok(new_id)
    }
}

/// "Part II: Title", when `chapter` is the first of its part.
pub(super) fn part_heading(m: &Manifest, chapter: &Entry, previous: Option<&Entry>) -> Option<String> {
    if chapter.part.is_empty() || previous.is_some_and(|p| p.part == chapter.part) {
        return None;
    }
    let number = rank(&m.parts, &chapter.part);
    let part = m.parts.iter().find(|p| p.id == chapter.part)?;
    Some(format!("Part {}: {}", roman(number), part.title))
}

fn roman(mut n: usize) -> String {
    let mut out = String::new();
    for (value, letters) in [(1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"), (90, "XC"), (50, "L"), (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")] {
        while n >= value {
            out.push_str(letters);
            n -= value;
        }
    }
    out
}

fn clean_part(title: &str) -> Result<String> {
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.is_empty() {
        return Err(Error::Invalid("a part needs a title".into()));
    }
    if title.chars().count() > LONGEST_PART {
        return Err(Error::Invalid(format!("a part title can have at most {LONGEST_PART} characters")));
    }
    Ok(title)
}

fn not_a_part(id: &str) -> Error {
    Error::NotFound(format!("no part with id {id}"))
}
