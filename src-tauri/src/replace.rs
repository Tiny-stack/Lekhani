//! Find and replace across the book: plain text, never a pattern.

use serde::Serialize;

use crate::error::{Error, Result};
use crate::images;

pub const LONGEST: usize = 500;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub id: String,
    pub title: String,
    pub count: usize,
    /// Text around the first match, with it between U+0001 and U+0002.
    pub sample: String,
}

pub fn check(find: &str) -> Result<()> {
    if find.is_empty() {
        return Err(Error::Invalid("there is nothing to find".into()));
    }
    if find.chars().count() > LONGEST {
        return Err(Error::Invalid(format!("the text to find is longer than {LONGEST} characters")));
    }
    Ok(())
}

fn same(a: char, b: char, match_case: bool) -> bool {
    a == b || (!match_case && a.to_lowercase().eq(b.to_lowercase()))
}

/// Byte ranges of the matches, left to right and not overlapping.
/// Image links are left alone, so a replacement cannot break a picture.
pub fn find(text: &str, needle: &str, match_case: bool) -> Vec<(usize, usize)> {
    let needle: Vec<char> = needle.chars().collect();
    let pictures = images::ranges(text);
    let mut found = Vec::new();
    let mut at = 0;
    let mut chars = text.char_indices().peekable();
    while let Some((start, _)) = chars.peek().copied() {
        if start < at {
            chars.next();
            continue;
        }
        let mut end = start;
        let mut matched = 0;
        for (i, c) in text[start..].char_indices() {
            if matched == needle.len() || !same(c, needle[matched], match_case) {
                break;
            }
            matched += 1;
            end = start + i + c.len_utf8();
        }
        let in_picture = pictures.iter().any(|&(a, b)| start >= a && start < b);
        if matched == needle.len() && !in_picture {
            found.push((start, end));
            at = end;
        }
        chars.next();
    }
    found
}

pub fn replace(text: &str, needle: &str, with: &str, match_case: bool) -> (String, usize) {
    let matches = find(text, needle, match_case);
    let mut out = String::with_capacity(text.len());
    let mut from = 0;
    for &(a, b) in &matches {
        out.push_str(&text[from..a]);
        out.push_str(with);
        from = b;
    }
    out.push_str(&text[from..]);
    (out, matches.len())
}

/// About 40 characters either side of the first match, on one line.
pub fn sample(text: &str, (a, b): (usize, usize)) -> String {
    let back: String = text[..a].chars().rev().take(40).collect::<Vec<_>>().into_iter().rev().collect();
    let after: String = text[b..].chars().take(40).collect();
    let flat = |s: &str| s.replace(['\n', '\r', '\u{1}', '\u{2}'], " ");
    format!("{}\u{1}{}\u{2}{}", flat(&back), flat(&text[a..b]), flat(&after))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_plain_text_with_or_without_case() {
        assert_eq!(find("Ann met ann. (ANN)", "ann", false).len(), 3);
        assert_eq!(find("Ann met ann. (ANN)", "ann", true).len(), 1);
        assert_eq!(find("a.b axb", "a.b", true).len(), 1); // a dot is only a dot
        assert_eq!(find("aaaa", "aa", true), vec![(0, 2), (2, 4)]);
        assert_eq!(find("Éclair éclair", "éclair", false).len(), 2);
    }

    #[test]
    fn replaces_and_counts() {
        assert_eq!(replace("Ann and ann", "ann", "Anne", false), ("Anne and Anne".into(), 2));
        assert_eq!(replace("nothing", "x", "y", false), ("nothing".into(), 0));
        assert_eq!(replace("a b", "a", "", true).0, " b");
    }

    #[test]
    fn leaves_images_alone() {
        let text = "cat ![cat](images/cat.png) cat";
        let (out, n) = replace(text, "cat", "dog", true);
        assert_eq!(n, 2);
        assert_eq!(out, "dog ![cat](images/cat.png) dog");
    }

    #[test]
    fn a_sample_marks_the_match() {
        assert_eq!(sample("one two three", (4, 7)), "one \u{1}two\u{2} three");
    }
}
