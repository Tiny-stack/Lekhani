//! Links from text to notes: `[[Ann]]`, or `[[Ann|the captain]]` to show other words.

const LONGEST: usize = 120;

#[derive(Debug, PartialEq)]
pub struct Link<'a> {
    pub start: usize,
    pub end: usize,
    /// The note's title.
    pub target: &'a str,
    /// The words shown, if different.
    pub label: Option<&'a str>,
}

/// Links on one line each, with no square brackets inside.
pub fn scan(text: &str) -> Vec<Link<'_>> {
    let mut found = Vec::new();
    let mut from = 0;
    while let Some(open) = text[from..].find("[[").map(|i| i + from) {
        let rest = &text[open + 2..];
        let line_end = rest.find('\n').unwrap_or(rest.len());
        match rest[..line_end].find("]]") {
            Some(close) if !rest[..close].contains(['[', ']']) && close <= LONGEST => {
                let inner = &rest[..close];
                let (target, label) = match inner.split_once('|') {
                    Some((t, l)) => (t.trim(), Some(l.trim()).filter(|l| !l.is_empty())),
                    None => (inner.trim(), None),
                };
                let end = open + 2 + close + 2;
                if !target.is_empty() {
                    found.push(Link { start: open, end, target, label });
                }
                from = end;
            }
            _ => from = open + 2,
        }
    }
    found
}

fn same(a: &str, b: &str) -> bool {
    a.chars().flat_map(char::to_lowercase).eq(b.chars().flat_map(char::to_lowercase))
}

pub fn mentions(text: &str, title: &str) -> bool {
    scan(text).iter().any(|l| same(l.target, title))
}

/// The text as a reader sees it: each link shows its words.
pub fn plain(text: &str) -> String {
    rebuild(text, |l| l.label.unwrap_or(l.target).to_string())
}

/// Points links to `old` at `new`, keeping their shown words. Returns the text and the count.
pub fn rename(text: &str, old: &str, new: &str) -> (String, usize) {
    let mut count = 0;
    let out = rebuild(text, |l| {
        if same(l.target, old) {
            count += 1;
            match l.label {
                Some(label) => format!("[[{new}|{label}]]"),
                None => format!("[[{new}]]"),
            }
        } else {
            text_of(l)
        }
    });
    (out, count)
}

fn text_of(l: &Link) -> String {
    match l.label {
        Some(label) => format!("[[{}|{label}]]", l.target),
        None => format!("[[{}]]", l.target),
    }
}

fn rebuild(text: &str, mut each: impl FnMut(&Link) -> String) -> String {
    let mut out = String::with_capacity(text.len());
    let mut from = 0;
    for link in scan(text) {
        out.push_str(&text[from..link.start]);
        out.push_str(&each(&link));
        from = link.end;
    }
    out.push_str(&text[from..]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_links_with_or_without_shown_words() {
        let found = scan("See [[Ann]] and [[Ann Lee | the captain]], not [[ ]] or [[a\nb]] or [[x [y]].");
        assert_eq!(found.len(), 2);
        assert_eq!((found[0].target, found[0].label), ("Ann", None));
        assert_eq!((found[1].target, found[1].label), ("Ann Lee", Some("the captain")));
    }

    #[test]
    fn shows_renames_and_mentions() {
        assert_eq!(plain("[[Ann]] met [[Bo|him]]."), "Ann met him.");
        assert!(mentions("a [[ann]] b", "Ann") && !mentions("a [[Anne]] b", "Ann"));
        assert_eq!(rename("[[ann]] [[Ann|she]] [[Bo]]", "Ann", "Anne"), ("[[Anne]] [[Anne|she]] [[Bo]]".to_string(), 2));
    }
}
