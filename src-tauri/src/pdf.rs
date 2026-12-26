//! Changes to a PDF that was already written: pages for a book that is bound have a wide
//! margin on the inside of every page, which is the left of a right-hand page and the right of
//! a left-hand one. The printer gives every page the same margins, so the left-hand pages
//! (the even ones, as page 1 is on the right) are moved over afterwards.

use std::path::Path;

use lopdf::{Dictionary, Document, Object, ObjectId};

use crate::error::{Error, Result};

fn fail(e: impl std::fmt::Display) -> Error {
    Error::Io(format!("could not adjust the margins of the PDF: {e}"))
}

/// The page's own box of that name, or the one it inherits from the pages above it.
fn inherited(doc: &Document, mut id: ObjectId, key: &[u8]) -> Option<[f32; 4]> {
    for _ in 0..16 {
        let page: &Dictionary = doc.get_dictionary(id).ok()?;
        if let Ok(array) = page.get(key).and_then(|o| doc.dereference(o).map(|(_, o)| o)).and_then(Object::as_array) {
            let numbers: Vec<f32> = array.iter().filter_map(|o| o.as_float().ok()).collect();
            return <[f32; 4]>::try_from(numbers).ok();
        }
        id = page.get(b"Parent").and_then(Object::as_reference).ok()?;
    }
    None
}

/// Shows the even pages of the PDF moved `shift_mm` to the right (to the left if negative),
/// by moving the part of each page that is shown, not the page's contents.
pub fn shift_even_pages(path: &Path, shift_mm: f64) -> Result<()> {
    if shift_mm.abs() < 0.05 {
        return Ok(());
    }
    let points = (shift_mm * 72.0 / 25.4) as f32;
    let mut doc = Document::load(path).map_err(fail)?;
    for (number, id) in doc.get_pages() {
        if number % 2 == 1 {
            continue;
        }
        for key in [&b"MediaBox"[..], &b"CropBox"[..]] {
            let Some([x0, y0, x1, y1]) = inherited(&doc, id, key) else { continue };
            let moved = [x0 - points, y0, x1 - points, y1].iter().map(|n| Object::Real(*n)).collect();
            doc.get_dictionary_mut(id).map_err(fail)?.set(key.to_vec(), Object::Array(moved));
        }
    }
    let temporary = path.with_extension("pdf.part");
    doc.save(&temporary).map_err(fail)?;
    std::fs::rename(&temporary, path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::dictionary;

    /// Three pages sharing one box, which the pages above them give.
    fn three_pages(own_box: bool) -> Document {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let mut kids = Vec::new();
        for _ in 0..3 {
            let mut page = dictionary! { "Type" => "Page", "Parent" => pages_id };
            if own_box {
                page.set("MediaBox", vec![0.into(), 0.into(), 595.into(), 842.into()]);
            }
            kids.push(Object::Reference(doc.add_object(page)));
        }
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => kids, "Count" => 3, "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()] }),
        );
        let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
        doc.trailer.set("Root", catalog);
        doc
    }

    #[test]
    fn moves_the_even_pages_only() {
        for own_box in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("book.pdf");
            three_pages(own_box).save(&path).unwrap();
            shift_even_pages(&path, 25.4).unwrap(); // an inch is 72 points
            let doc = Document::load(&path).unwrap();
            let pages = doc.get_pages();
            let first = inherited(&doc, pages[&1], b"MediaBox").unwrap();
            let second = inherited(&doc, pages[&2], b"MediaBox").unwrap();
            let third = inherited(&doc, pages[&3], b"MediaBox").unwrap();
            assert_eq!(first, [0.0, 0.0, 595.0, 842.0]);
            assert_eq!(third, first);
            assert_eq!(second, [-72.0, 0.0, 523.0, 842.0], "own box: {own_box}");
        }
    }

    #[test]
    fn leaves_the_file_alone_when_there_is_nothing_to_move() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("book.pdf");
        three_pages(true).save(&path).unwrap();
        let before = std::fs::read(&path).unwrap();
        shift_even_pages(&path, 0.0).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), before);
        assert!(shift_even_pages(&dir.path().join("none.pdf"), 5.0).is_err());
    }
}
