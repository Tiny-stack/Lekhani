//! The user guide: a real book, carried inside the program and made on first request.

use std::fs;
use std::path::Path;

use crate::book::Book;
use crate::error::{Error, Result};

pub const TITLE: &str = "Lekhani User Guide";
const SUBTITLE: &str = "A quiet place to write your book";
const AUTHOR: &str = "The Lekhani project";
const FRONT: &str = "*Everything in this book can be tried on its own pages. To start your own, choose* **⋯ → New book…**.";

/// A part heading to put before a chapter, the chapter's title and its text.
type Entry = (Option<&'static str>, &'static str, &'static str);

const CHAPTERS: [Entry; 12] = [
    (Some("Getting started"), "Welcome", include_str!("../guide/chapters/01-welcome.md")),
    (None, "Your first book", include_str!("../guide/chapters/02-your-first-book.md")),
    (Some("Writing"), "Writing and the look of the page", include_str!("../guide/chapters/03-writing.md")),
    (Some("Organising"), "Chapters, parts and scenes", include_str!("../guide/chapters/04-chapters-and-parts.md")),
    (None, "Notes and links", include_str!("../guide/chapters/05-notes-and-links.md")),
    (None, "Pictures", include_str!("../guide/chapters/06-pictures.md")),
    (Some("Taking it further"), "Finding things and going back", include_str!("../guide/chapters/07-finding-and-going-back.md")),
    (None, "Comments and goals", include_str!("../guide/chapters/08-comments-and-goals.md")),
    (None, "Listening to your book", include_str!("../guide/chapters/09-listening.md")),
    (None, "Printing and exporting", include_str!("../guide/chapters/10-publishing.md")),
    (None, "Working with AI tools", include_str!("../guide/chapters/11-working-with-ai.md")),
    (None, "The small print", include_str!("../guide/chapters/12-small-print.md")),
];

const IMAGES: [(&str, &[u8]); 3] = [
    ("cover.png", include_bytes!("../guide/images/cover.png")),
    ("modes.png", include_bytes!("../guide/images/modes.png")),
    ("layout.png", include_bytes!("../guide/images/layout.png")),
];

const ANN_LEE: &str = "# Ann Lee\n\nThis is a note, one of the **Characters** in this guide's story bible. A note is a page like a chapter, with its own history, but it is not part of the book.\n\nWrite `[[Ann Lee]]` anywhere and it links here. Choose **Linked from** in the menu above this text to see where the guide does that.\n\n- **Role:** an example, so there is something to link to.\n";

/// The file in a guide's `.app` folder that says which version of the program made it.
const MARK: &str = "guide-version";

/// Opens the guide kept in `folder`, making it first if it is missing or was made by another version.
/// A folder that is not a guide made here is never touched.
pub fn open(folder: &Path, version: &str) -> Result<Book> {
    let mark = folder.join(".app").join(MARK);
    if folder.exists() {
        if fs::read_to_string(&mark).is_ok_and(|v| v.trim() == version) {
            return Book::open(folder);
        }
        if !mark.exists() {
            return Err(Error::Invalid(format!("{} exists and is not the user guide", folder.display())));
        }
        fs::remove_dir_all(folder)?;
    }
    let book = build(folder)?;
    fs::write(mark, version)?;
    Ok(book)
}

fn build(folder: &Path) -> Result<Book> {
    let book = Book::create(folder, TITLE)?;
    for (name, bytes) in IMAGES {
        fs::write(folder.join("images").join(name), bytes)?;
    }
    book.set_front(SUBTITLE, AUTHOR, FRONT, "cover.png")?;
    book.set_matter(crate::book::Matter {
        copyright: "Copyright © The Lekhani project. Released under the MIT License.".into(),
        dedication: "For everyone with a book still to write.".into(),
        ..Default::default()
    })?;
    let mut last: Option<String> = None;
    for (part, title, text) in CHAPTERS {
        let id = book.create_chapter(title, last.as_deref())?;
        fs::write(folder.join("chapters").join(format!("{id}.md")), text)?;
        if let Some(part) = part {
            book.create_part(part, Some(&id))?;
        }
        last = Some(id);
    }
    let note = book.create_note("character", "Ann Lee")?;
    fs::write(folder.join("notes").join(format!("{note}.md")), ANN_LEE)?;
    Ok(book)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_a_whole_book_once_per_version() {
        let dir = tempfile::TempDir::new().unwrap();
        let folder = dir.path().join("guide");
        let book = open(&folder, "1.0").unwrap();
        assert_eq!(book.info().unwrap().title, TITLE);
        let chapters = book.list_chapters().unwrap();
        assert_eq!(chapters.len(), CHAPTERS.len());
        assert_eq!(chapters.iter().filter(|c| !c.part.is_empty()).count(), CHAPTERS.len());
        assert_eq!(book.list_parts().unwrap().len(), 4);
        // Each chapter is under the part that was put before it or an earlier one.
        let parts = book.list_parts().unwrap();
        assert_eq!(chapters[0].part, parts[0].id);
        assert_eq!(chapters[2].part, parts[1].id);
        assert_eq!(chapters[3].part, parts[2].id);
        assert_eq!(chapters[6].part, parts[3].id);
        assert!(chapters.iter().all(|c| !c.missing));
        assert!(book.read_chapter(&chapters[0].id).unwrap().text.contains("Welcome to **Lekhani**"));
        assert_eq!(book.list_notes().unwrap().len(), 1);
        // Every picture the guide shows is in the book, and none is left over.
        assert!(book.unused_images().unwrap().is_empty());
        // The same version is reused as it is (an edit survives), a new one starts afresh.
        let id = &chapters[0].id;
        book.save_chapter(id, "Changed", &book.read_chapter(id).unwrap().revision).unwrap();
        drop(book);
        let again = open(&folder, "1.0").unwrap();
        assert_eq!(again.read_chapter(id).unwrap().text, "Changed");
        drop(again);
        let fresh = open(&folder, "1.1").unwrap();
        let first = &fresh.list_chapters().unwrap()[0];
        assert!(fresh.read_chapter(&first.id).unwrap().text.starts_with("Welcome"));
    }

    #[test]
    fn leaves_other_folders_alone() {
        let dir = tempfile::TempDir::new().unwrap();
        fs::write(dir.path().join("mine.txt"), "keep").unwrap();
        assert!(open(dir.path(), "1.0").is_err());
        assert!(dir.path().join("mine.txt").exists());
    }
}
