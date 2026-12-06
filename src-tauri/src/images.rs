//! Pictures kept in the book's `images` folder, and finding them in Markdown.

use std::fs;
use std::io::{ErrorKind, Write};
use std::path::Path;

use percent_encoding::percent_decode_str;
use tempfile::NamedTempFile;

use crate::error::{Error, Result};
use crate::files::inside;

pub const FOLDER: &str = "images";
const MAX_BYTES: u64 = 20 * 1024 * 1024;

/// (extension, MIME type), judged by the contents rather than the file name.
/// SVG is left out because it can carry scripts.
fn kind(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some(("png", "image/png"))
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some(("jpg", "image/jpeg"))
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some(("gif", "image/gif"))
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some(("webp", "image/webp"))
    } else {
        None
    }
}

/// Reads a file the writer chose, refusing anything that cannot go in a book.
pub fn check(source: &Path) -> Result<(Vec<u8>, &'static str)> {
    let meta = fs::metadata(source)?;
    if !meta.is_file() {
        return Err(Error::Invalid("choose an image file".into()));
    }
    if meta.len() > MAX_BYTES {
        return Err(Error::Invalid("images can be at most 20 MB".into()));
    }
    let bytes = fs::read(source)?;
    let (extension, _) = kind(&bytes)
        .ok_or_else(|| Error::Invalid("only PNG, JPEG, WebP and GIF images can be added".into()))?;
    Ok((bytes, extension))
}

/// A file name that is safe on every system and needs no escaping in Markdown.
fn slug(source: &Path) -> String {
    let stem = source.file_stem().unwrap_or_default().to_string_lossy();
    let mut out = String::new();
    for c in stem.to_lowercase().chars() {
        if c.is_alphanumeric() {
            out.push(c);
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
        if out.len() >= 60 {
            break;
        }
    }
    let out = out.trim_end_matches('-');
    // Windows reserves these names whatever the extension.
    let reserved = matches!(out, "con" | "prn" | "aux" | "nul")
        || ((out.starts_with("com") || out.starts_with("lpt"))
            && out.len() == 4
            && out.ends_with(|c: char| c.is_ascii_digit()));
    match out {
        "" => "image".into(),
        _ if reserved => format!("image-{out}"),
        _ => out.into(),
    }
}

/// Copies `source` into the book and returns its name there. An identical copy
/// that is already in the book is reused; nothing is ever overwritten.
pub fn add(root: &Path, source: &Path) -> Result<String> {
    let (bytes, extension) = check(source)?;
    let stem = slug(source);
    let folder = inside(root, FOLDER, "")?;
    fs::create_dir_all(&folder)?;
    let mut tmp = NamedTempFile::new_in(&folder)?;
    tmp.write_all(&bytes)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tmp.as_file()
            .set_permissions(fs::Permissions::from_mode(0o644))?;
    }
    tmp.as_file().sync_all()?;
    for n in 1.. {
        let name = match n {
            1 => format!("{stem}.{extension}"),
            _ => format!("{stem}-{n}.{extension}"),
        };
        let path = inside(root, FOLDER, &name)?;
        match tmp.persist_noclobber(&path) {
            Ok(_) => return Ok(name),
            Err(e) if e.error.kind() == ErrorKind::AlreadyExists => {
                if fs::read(&path)? == bytes {
                    return Ok(name);
                }
                tmp = e.file;
            }
            Err(e) => return Err(e.error.into()),
        }
    }
    unreachable!("some number is free")
}

/// A single file name: nothing that could point outside the images folder.
pub fn is_name(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && !name.contains(['/', '\\', ':', '\0'])
}

/// An image in the book, with its MIME type.
pub fn load(root: &Path, name: &str) -> Result<(Vec<u8>, &'static str)> {
    if !is_name(name) {
        return Err(Error::UnsafePath(format!("invalid image name: {name:?}")));
    }
    let path = inside(root, FOLDER, name)?;
    let bytes = fs::read(path).map_err(|e| match e.kind() {
        ErrorKind::NotFound => Error::NotFound(format!("the image {name} is missing")),
        _ => e.into(),
    })?;
    let (_, mime) = kind(&bytes).ok_or_else(|| Error::Invalid(format!("{name} is not an image")))?;
    Ok((bytes, mime))
}

/// End of the quoted text that opens at `at`, if it closes on the same line.
fn closing_quote(b: &[u8], mut at: usize) -> Option<usize> {
    loop {
        at += 1;
        match *b.get(at)? {
            b'\\' => at += 1,
            b'"' => return Some(at),
            b'\n' => return None,
            _ => {}
        }
    }
}

/// Parses `![alt](destination "title")` at `start`: (end, destination).
fn image_at(text: &str, start: usize) -> Option<(usize, &str)> {
    let b = text.as_bytes();
    let mut at = start + 2;
    loop {
        match *b.get(at)? {
            b'\\' => at += 2,
            b']' => break,
            b'\n' => return None,
            _ => at += 1,
        }
    }
    if b.get(at + 1) != Some(&b'(') {
        return None;
    }
    let open = at + 2;
    let (mut at, mut nested) = (open, false);
    loop {
        match *b.get(at)? {
            b'\\' => at += 1,
            b'"' => at = closing_quote(b, at)?,
            b'(' if !nested => nested = true,
            b'(' | b'\n' => return None,
            b')' if nested => nested = false,
            b')' => break,
            _ => {}
        }
        at += 1;
    }
    let inner = text.get(open..at)?.trim_start();
    let destination = match inner.strip_prefix('<') {
        Some(rest) => rest.split('>').next(),
        None => inner.split_whitespace().next(),
    };
    Some((at + 1, destination.unwrap_or("")))
}

/// Every Markdown image in `text`: (start, end, destination).
fn spans(text: &str) -> Vec<(usize, usize, &str)> {
    let mut found = Vec::new();
    let mut from = 0;
    while let Some(offset) = text[from..].find("![") {
        let start = from + offset;
        match image_at(text, start) {
            Some((end, destination)) => {
                found.push((start, end, destination));
                from = end;
            }
            None => from = start + 2,
        }
    }
    found
}

/// Byte ranges of the image links in `text`.
pub fn ranges(text: &str) -> Vec<(usize, usize)> {
    spans(text).into_iter().map(|(a, b, _)| (a, b)).collect()
}

/// `text` with its images blanked out, so they are not counted as words.
pub fn without_images(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut from = 0;
    for (start, end, _) in spans(text) {
        out.push_str(&text[from..start]);
        out.push(' ');
        from = end;
    }
    out.push_str(&text[from..]);
    out
}

/// Names of the book's images that `text` shows, each once.
pub fn used_in(text: &str) -> Vec<String> {
    let mut names: Vec<String> = spans(text)
        .into_iter()
        .filter_map(|(_, _, destination)| {
            let decoded = percent_decode_str(destination).decode_utf8().ok()?;
            let name = decoded.strip_prefix("images/")?;
            is_name(name).then(|| name.to_string())
        })
        .collect();
    names.sort();
    names.dedup();
    names
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nfirst";

    #[test]
    fn copies_under_a_safe_name_without_overwriting() {
        let dir = TempDir::new().unwrap();
        let source = dir.path().join("My Photo (1).JPG");
        // The extension follows the contents, not the name.
        fs::write(&source, PNG).unwrap();
        let root = dir.path().join("book");
        fs::create_dir(&root).unwrap();
        assert_eq!(add(&root, &source).unwrap(), "my-photo-1.png");
        assert_eq!(add(&root, &source).unwrap(), "my-photo-1.png");
        fs::write(&source, b"\x89PNG\r\n\x1a\nsecond").unwrap();
        assert_eq!(add(&root, &source).unwrap(), "my-photo-1-2.png");
        assert_eq!(load(&root, "my-photo-1.png").unwrap().0, PNG);
        assert_eq!(fs::read_dir(root.join(FOLDER)).unwrap().count(), 2);
        assert_eq!(slug(Path::new("CON.png")), "image-con");
        assert_eq!(slug(Path::new("___.png")), "image");
    }

    #[test]
    fn refuses_other_files_and_paths() {
        let dir = TempDir::new().unwrap();
        let svg = dir.path().join("a.png");
        fs::write(&svg, "<svg/>").unwrap();
        assert!(matches!(add(dir.path(), &svg), Err(Error::Invalid(_))));
        fs::write(dir.path().join("secret.png"), PNG).unwrap();
        fs::create_dir(dir.path().join(FOLDER)).unwrap();
        for name in ["../secret.png", "..", "", "a/b.png", "c:\\x.png"] {
            assert!(matches!(load(dir.path(), name), Err(Error::UnsafePath(_))));
        }
    }

    #[test]
    fn finds_images_in_markdown() {
        let text = "One ![a \\] b](images/x.png \"Fig (1): \\\"hi\\\"\") two\n\
                    ![](<images/my pic.png>) ![w](images/my%20pic.png) ![r](https://e.com/a_(1).png)\n\
                    ![broken](images/y.png\nthree ![also](images/x.png)";
        assert_eq!(used_in(text), ["my pic.png", "x.png"]);
        assert_eq!(
            without_images("a ![d e](images/x.png \"f g\") b"),
            "a   b"
        );
        assert_eq!(without_images("![é](é) ü !["), "  ü !["); 
    }
}
