//! A book as an EPUB 3 file, made here without any other program.

use std::collections::BTreeSet;
use std::io::{Cursor, Write};

use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use pulldown_cmark::{html, CowStr, Event, Options, Parser, Tag, TagEnd};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::error::{Error, Result};
use crate::images;

pub struct Chapter {
    pub heading: String,
    pub text: String,
    /// "Part II: Title" when this is the first chapter of a part.
    pub part: Option<String>,
    /// Set when figures are numbered: the chapter's number, for captions such as "Figure 2.1".
    pub figures: Option<u32>,
}

pub struct Meta {
    pub title: String,
    pub subtitle: String,
    pub author: String,
    /// Markdown for the page after the title page.
    pub front: String,
    /// A file name in the book's images.
    pub cover: String,
}

/// Builds a book file from its parts: the file's bytes and the images that were missing.
pub type Builder = fn(&Meta, &[Chapter], Load, &str) -> Result<(Vec<u8>, Vec<String>)>;

pub type Load<'a> = &'a dyn Fn(&str) -> Result<(Vec<u8>, &'static str)>;

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

fn href(name: &str) -> String {
    format!("images/{}", utf8_percent_encode(name, NON_ALPHANUMERIC))
}

/// A picture and its caption, in the way the writer placed it.
fn picture(dest: &str, title: &str, alt: &str, known: &BTreeSet<String>, label: Option<String>) -> String {
    let target = images::target(dest).filter(|t| known.contains(&t.name));
    let src = match &target {
        Some(t) => href(&t.name),
        None => dest.to_string(),
    };
    let img = format!("<img src=\"{}\" alt=\"{}\"/>", escape(&src), escape(alt));
    let caption = match (title.is_empty(), label) {
        (true, _) => String::new(),
        (false, label) => format!("<span class=\"caption\">{}{}</span>", label.map(|l| format!("{l}: ")).unwrap_or_default(), escape(title)),
    };
    let Some(t) = target.filter(|t| t.width.is_some() || t.align != images::Align::Center) else {
        return format!("{img}{caption}");
    };
    let side = match t.align {
        images::Align::Left => " left",
        images::Align::Right => " right",
        images::Align::Center => "",
    };
    let width = t.width.map(|w| format!(" style=\"width:{w}%\"")).unwrap_or_default();
    format!("<span class=\"pic{side}\"{width}>{img}{caption}</span>")
}

/// Markdown as XHTML. Raw HTML is shown as text, and only safe link targets are kept.
/// With `figures`, captions begin "Figure 2.1:", the number of the chapter and of the picture.
fn xhtml(markdown: &str, known: &BTreeSet<String>, figures: Option<u32>) -> String {
    let mut events: Vec<Event> = Vec::new();
    let mut image: Option<(String, String, String)> = None;
    let mut count = 0;
    for event in Parser::new_ext(markdown, Options::ENABLE_STRIKETHROUGH) {
        match event {
            Event::Start(Tag::Image { dest_url, title, .. }) => image = Some((dest_url.to_string(), title.to_string(), String::new())),
            Event::End(TagEnd::Image) => {
                if let Some((dest, title, alt)) = image.take() {
                    let label = figures.filter(|_| !title.is_empty()).map(|chapter| {
                        count += 1;
                        format!("Figure {chapter}.{count}")
                    });
                    events.push(Event::Html(CowStr::from(picture(&dest, &title, &alt, known, label))));
                }
            }
            Event::Text(t) | Event::Code(t) if image.is_some() => {
                if let Some((_, _, alt)) = image.as_mut() {
                    alt.push_str(&t);
                }
            }
            Event::SoftBreak | Event::HardBreak if image.is_some() => {}
            Event::Html(text) | Event::InlineHtml(text) => events.push(Event::Text(text)),
            Event::Start(Tag::Link { link_type, dest_url, title, id }) => {
                let safe = ["http://", "https://", "mailto:", "#"].iter().any(|p| dest_url.starts_with(p));
                let dest_url = if safe { dest_url } else { CowStr::from("#") };
                events.push(Event::Start(Tag::Link { link_type, dest_url, title, id }));
            }
            other => events.push(other),
        }
    }
    let mut out = String::new();
    html::push_html(&mut out, events.into_iter());
    out
}

fn page(title: &str, body: &str) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<!DOCTYPE html>\n\
<html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\" lang=\"en\" xml:lang=\"en\">\n\
<head><meta charset=\"utf-8\"/><title>{}</title><link rel=\"stylesheet\" type=\"text/css\" href=\"style.css\"/></head>\n\
<body>\n{body}</body>\n</html>\n",
        escape(title)
    )
}

const STYLE: &str = "body { line-height: 1.5; }\n\
h1 { text-align: center; margin: 2em 0 1.5em; }\n\
p { margin: 0 0 0.8em; text-align: justify; }\n\
hr { border: 0; border-top: 1px solid #999; width: 30%; margin: 1.8em auto; }\n\
img { max-width: 100%; }\n\
figure { margin: 1em 0; text-align: center; }\n\
.pic { display: block; margin: 1em auto; text-align: center; }\n\
.pic.left { margin-left: 0; text-align: left; }\n\
.pic.right { margin-right: 0; text-align: right; }\n\
.pic img { width: 100%; }\n\
.caption { display: block; font-size: 0.9em; font-style: italic; text-align: center; margin-top: 0.3em; }\n\
.title-page { text-align: center; margin-top: 30%; }\n\
.title-page h1 { margin: 0; }\n\
.subtitle { font-style: italic; font-size: 1.2em; }\n\
.author { margin-top: 3em; font-size: 1.1em; }\n\
.front { margin-top: 20%; text-align: center; font-style: italic; }\n\
.cover { text-align: center; margin: 0; }\n\
.part { margin-top: 35%; }\n";

fn identifier(meta: &Meta) -> String {
    // Stable for a book, so a reader treats a new export as the same book.
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in meta.title.bytes().chain([0]).chain(meta.author.bytes()) {
        hash = (hash ^ u64::from(byte)).wrapping_mul(0x100000001b3);
    }
    format!("urn:lekhani:{hash:016x}")
}

/// Builds the file. Returns it with the names of images that could not be found.
pub fn build(meta: &Meta, chapters: &[Chapter], load: Load, modified: &str) -> Result<(Vec<u8>, Vec<String>)> {
    if chapters.is_empty() {
        return Err(Error::Invalid("there are no chapters to export".into()));
    }
    // Images: the ones the text uses, and the cover.
    let mut wanted: BTreeSet<String> = chapters.iter().flat_map(|c| images::used_in(&c.text)).collect();
    if !meta.cover.is_empty() {
        wanted.insert(meta.cover.clone());
    }
    let (mut found, mut missing) = (Vec::new(), Vec::new());
    for name in wanted {
        match load(&name) {
            Ok((bytes, mime)) => found.push((name, bytes, mime)),
            Err(Error::Io(m)) => return Err(Error::Io(m)),
            Err(_) => missing.push(name),
        }
    }
    let known: BTreeSet<String> = found.iter().map(|(n, _, _)| n.clone()).collect();
    let has_cover = known.contains(&meta.cover);

    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let deflated = SimpleFileOptions::default();
    let mut add = |name: &str, bytes: &[u8], options: SimpleFileOptions| -> Result<()> {
        zip.start_file(name, options)?;
        zip.write_all(bytes)?;
        Ok(())
    };

    add("mimetype", b"application/epub+zip", stored)?;
    add(
        "META-INF/container.xml",
        b"<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<container version=\"1.0\" xmlns=\"urn:oasis:names:tc:opendocument:xmlns:container\"><rootfiles><rootfile full-path=\"OEBPS/content.opf\" media-type=\"application/oebps-package+xml\"/></rootfiles></container>\n",
        deflated,
    )?;
    add("OEBPS/style.css", STYLE.as_bytes(), deflated)?;

    let mut manifest = String::from(
        "<item id=\"nav\" href=\"nav.xhtml\" media-type=\"application/xhtml+xml\" properties=\"nav\"/>\n<item id=\"css\" href=\"style.css\" media-type=\"text/css\"/>\n",
    );
    let mut spine = String::new();

    if has_cover {
        let body = format!("<div class=\"cover\"><img src=\"{}\" alt=\"Cover\"/></div>\n", href(&meta.cover));
        add("OEBPS/cover.xhtml", page("Cover", &body).as_bytes(), deflated)?;
        manifest.push_str("<item id=\"cover\" href=\"cover.xhtml\" media-type=\"application/xhtml+xml\"/>\n");
        spine.push_str("<itemref idref=\"cover\" linear=\"yes\"/>\n");
    }

    let mut title_body = format!("<div class=\"title-page\"><h1>{}</h1>\n", escape(&meta.title));
    if !meta.subtitle.is_empty() {
        title_body.push_str(&format!("<p class=\"subtitle\">{}</p>\n", escape(&meta.subtitle)));
    }
    if !meta.author.is_empty() {
        title_body.push_str(&format!("<p class=\"author\">{}</p>\n", escape(&meta.author)));
    }
    title_body.push_str("</div>\n");
    if !meta.front.trim().is_empty() {
        title_body.push_str(&format!("<div class=\"front\">{}</div>\n", xhtml(&meta.front, &known, None)));
    }
    add("OEBPS/title.xhtml", page(&meta.title, &title_body).as_bytes(), deflated)?;
    manifest.push_str("<item id=\"title\" href=\"title.xhtml\" media-type=\"application/xhtml+xml\"/>\n");
    spine.push_str("<itemref idref=\"title\"/>\n");

    let mut toc = String::new();
    let mut open = false;
    for (i, chapter) in chapters.iter().enumerate() {
        if let Some(part) = &chapter.part {
            let file = format!("part{}.xhtml", i + 1);
            let body = format!("<div class=\"part\"><h1>{}</h1></div>\n", escape(part));
            add(&format!("OEBPS/{file}"), page(part, &body).as_bytes(), deflated)?;
            manifest.push_str(&format!("<item id=\"part{0}\" href=\"{file}\" media-type=\"application/xhtml+xml\"/>\n", i + 1));
            spine.push_str(&format!("<itemref idref=\"part{}\"/>\n", i + 1));
            if open {
                toc.push_str("</ol></li>\n");
            }
            toc.push_str(&format!("<li><a href=\"{file}\">{}</a>\n<ol>\n", escape(part)));
            open = true;
        }
        let file = format!("ch{}.xhtml", i + 1);
        let body = format!("<h1>{}</h1>\n{}", escape(&chapter.heading), xhtml(&chapter.text, &known, chapter.figures));
        add(&format!("OEBPS/{file}"), page(&chapter.heading, &body).as_bytes(), deflated)?;
        manifest.push_str(&format!("<item id=\"ch{0}\" href=\"{file}\" media-type=\"application/xhtml+xml\"/>\n", i + 1));
        spine.push_str(&format!("<itemref idref=\"ch{}\"/>\n", i + 1));
        toc.push_str(&format!("<li><a href=\"{file}\">{}</a></li>\n", escape(&chapter.heading)));
    }
    if open {
        toc.push_str("</ol></li>\n");
    }

    for (i, (name, bytes, mime)) in found.iter().enumerate() {
        add(&format!("OEBPS/images/{name}"), bytes, deflated)?;
        let properties = if has_cover && *name == meta.cover { " properties=\"cover-image\"" } else { "" };
        manifest.push_str(&format!("<item id=\"img{i}\" href=\"{}\" media-type=\"{mime}\"{properties}/>\n", href(name)));
    }

    let nav = format!(
        "<nav epub:type=\"toc\" id=\"toc\"><h1>Contents</h1>\n<ol>\n{toc}</ol></nav>\n"
    );
    add("OEBPS/nav.xhtml", page("Contents", &nav).as_bytes(), deflated)?;

    let creator = if meta.author.is_empty() { String::new() } else { format!("<dc:creator>{}</dc:creator>\n", escape(&meta.author)) };
    let opf = format!(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<package xmlns=\"http://www.idpf.org/2007/opf\" version=\"3.0\" unique-identifier=\"id\">\n\
<metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\">\n<dc:identifier id=\"id\">{}</dc:identifier>\n<dc:title>{}</dc:title>\n{creator}<dc:language>en</dc:language>\n<meta property=\"dcterms:modified\">{modified}</meta>\n</metadata>\n\
<manifest>\n{manifest}</manifest>\n<spine>\n{spine}</spine>\n</package>\n",
        escape(&identifier(meta)),
        escape(&meta.title)
    );
    add("OEBPS/content.opf", opf.as_bytes(), deflated)?;

    Ok((zip.finish()?.into_inner(), missing))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    fn meta() -> Meta {
        Meta { title: "A & B".into(), subtitle: "".into(), author: "Ann".into(), front: "For <Bo>.".into(), cover: "cover.png".into() }
    }

    fn read(zip: &[u8], name: &str) -> String {
        let mut archive = zip::ZipArchive::new(Cursor::new(zip)).unwrap();
        let mut text = String::new();
        archive.by_name(name).unwrap().read_to_string(&mut text).unwrap();
        text
    }

    #[test]
    fn places_and_numbers_pictures() {
        let known: BTreeSet<String> = ["a.png".to_string()].into_iter().collect();
        let html = xhtml("![x](images/a.png#w=50&a=right \"One\") ![y](images/a.png \"Two\") ![z](images/a.png) ![w](images/gone.png#w=50)", &known, Some(2));
        assert!(html.contains("<span class=\"pic right\" style=\"width:50%\"><img src=\"images/a%2Epng\" alt=\"x\"/><span class=\"caption\">Figure 2.1: One</span></span>"), "{html}");
        assert!(html.contains("<span class=\"caption\">Figure 2.2: Two</span>"), "{html}");
        assert!(html.contains("<img src=\"images/a%2Epng\" alt=\"z\"/>") && html.contains("images/gone.png#w=50"), "{html}");
        let plain = xhtml("![x](images/a.png \"One\")", &known, None);
        assert!(plain.contains(">One</span>") && !plain.contains("Figure"), "{plain}");
    }

    #[test]
    fn makes_a_valid_looking_package() {
        let chapters = [Chapter { heading: "Chapter 1: One".into(), part: Some("Part I: Start".into()), text: "Hello *you*.\n\n---\n\n<b>raw</b> [x](javascript:alert(1)) ![pic](images/a.png) ![no](images/gone.png)".into(), figures: None }];
        let load = |name: &str| match name {
            "a.png" | "cover.png" => Ok((vec![1, 2, 3], "image/png")),
            _ => Err(Error::NotFound(name.into())),
        };
        let (zip, missing) = build(&meta(), &chapters, &load, "2026-12-06T00:00:00Z").unwrap();
        assert_eq!(missing, vec!["gone.png".to_string()]);
        let mut archive = zip::ZipArchive::new(Cursor::new(&zip)).unwrap();
        assert_eq!(archive.name_for_index(0).unwrap().unwrap(), "mimetype");
        assert_eq!(read(&zip, "mimetype"), "application/epub+zip");
        let chapter = read(&zip, "OEBPS/ch1.xhtml");
        assert!(chapter.contains("<h1>Chapter 1: One</h1>") && chapter.contains("<em>you</em>"));
        assert!(chapter.contains("<hr />") && chapter.contains("&lt;b&gt;raw&lt;/b&gt;"), "{chapter}");
        assert!(!chapter.contains("javascript:") && chapter.contains("href=\"#\""));
        assert!(chapter.contains("src=\"images/a%2Epng\""), "{chapter}");
        assert!(read(&zip, "OEBPS/title.xhtml").contains("A &amp; B") && read(&zip, "OEBPS/title.xhtml").contains("For &lt;Bo&gt;."));
        let opf = read(&zip, "OEBPS/content.opf");
        assert!(opf.contains("properties=\"cover-image\"") && opf.contains("<dc:creator>Ann</dc:creator>") && opf.contains("2026-12-06T00:00:00Z"));
        assert!(read(&zip, "OEBPS/nav.xhtml").contains("ch1.xhtml") && read(&zip, "OEBPS/nav.xhtml").contains("Part I: Start"));
        assert!(read(&zip, "OEBPS/part1.xhtml").contains("Part I: Start"));
        assert_eq!(archive.by_name("OEBPS/images/a.png").unwrap().size(), 3);
    }

    #[test]
    fn refuses_a_book_without_chapters() {
        let load = |_: &str| Err(Error::NotFound(String::new()));
        assert!(build(&meta(), &[], &load, "x").is_err());
    }
}
