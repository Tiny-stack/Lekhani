//! Reading Markdown files from outside the book so they can become chapters.

use std::cmp::Ordering;
use std::fs;
use std::path::Path;

use crate::error::{Error, Result};

const MAX_BYTES: u64 = 5 * 1024 * 1024;

/// A file read for import: the chapter title and the text that follows it.
pub struct Imported {
    pub title: String,
    pub text: String,
}

/// Reads a UTF-8 text file. A first line like `# Title` becomes the chapter's
/// title and is not repeated in the text; otherwise the file's name is the title.
pub fn read(path: &Path) -> Result<Imported> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let problem = |what: &str| Error::Invalid(format!("{name}: {what}"));
    let meta = fs::metadata(path)?;
    if !meta.is_file() {
        return Err(problem("not a file"));
    }
    if meta.len() > MAX_BYTES {
        return Err(problem("larger than 5 MB"));
    }
    let bytes = fs::read(path)?;
    let text = String::from_utf8(bytes).map_err(|_| problem("not UTF-8 text"))?;
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text);

    let first = text.split_inclusive('\n').find(|l| !l.trim().is_empty());
    let heading = first
        .and_then(|l| l.trim().strip_prefix("# "))
        .map(|t| t.trim_end_matches('#').trim())
        .filter(|t| !t.is_empty());
    if let (Some(title), Some(first)) = (heading, first) {
        let at = first.as_ptr() as usize - text.as_ptr() as usize + first.len();
        let rest = text[at..].trim_start_matches(['\r', '\n']);
        return Ok(Imported {
            title: title.to_string(),
            text: rest.to_string(),
        });
    }
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    let title = stem.replace(['_', '-'], " ");
    let title = title.trim();
    Ok(Imported {
        title: if title.is_empty() { "Untitled".into() } else { title.into() },
        text: text.to_string(),
    })
}

/// Orders names so that "chapter2" comes before "chapter10".
pub fn natural(a: &str, b: &str) -> Ordering {
    let (mut a, mut b) = (a.chars().peekable(), b.chars().peekable());
    loop {
        match (a.peek().copied(), b.peek().copied()) {
            (None, None) => return Ordering::Equal,
            (None, _) => return Ordering::Less,
            (_, None) => return Ordering::Greater,
            (Some(x), Some(y)) if x.is_ascii_digit() && y.is_ascii_digit() => {
                let number = |it: &mut std::iter::Peekable<std::str::Chars>| {
                    let mut digits = String::new();
                    while let Some(d) = it.next_if(char::is_ascii_digit) {
                        digits.push(d);
                    }
                    digits.trim_start_matches('0').to_string()
                };
                let (x, y) = (number(&mut a), number(&mut b));
                let order = x.len().cmp(&y.len()).then_with(|| x.cmp(&y));
                if order != Ordering::Equal {
                    return order;
                }
            }
            (Some(x), Some(y)) => {
                let order = x.to_lowercase().cmp(y.to_lowercase());
                if order != Ordering::Equal {
                    return order;
                }
                a.next();
                b.next();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn takes_the_title_from_a_first_heading_or_the_file_name() {
        let dir = TempDir::new().unwrap();
        let write = |name: &str, text: &[u8]| {
            let path = dir.path().join(name);
            fs::write(&path, text).unwrap();
            read(&path)
        };
        let a = write("a.md", b"\xef\xbb\xbf\n# The Start #\r\n\r\nOnce.\r\n").unwrap();
        assert_eq!((a.title.as_str(), a.text.as_str()), ("The Start", "Once.\r\n"));
        let b = write("the_long-road.md", b"## Not a title\n\nText").unwrap();
        assert_eq!((b.title.as_str(), b.text.as_str()), ("the long road", "## Not a title\n\nText"));
        assert!(write("c.md", b"\xff\xfe").is_err());
        assert_eq!(write("d.md", b"# Only a title").unwrap().text, "");
    }

    #[test]
    fn orders_numbers_by_value() {
        let mut names = ["ch10.md", "Ch2.md", "ch1.md", "ch02b.md", "ch2a.md"];
        names.sort_by(|a, b| natural(a, b));
        assert_eq!(names, ["ch1.md", "Ch2.md", "ch2a.md", "ch02b.md", "ch10.md"]);
    }
}
