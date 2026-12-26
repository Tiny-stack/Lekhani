//! A book as a Word (.docx) file, made here without any other program.

use std::collections::BTreeSet;
use std::io::{Cursor, Write};

use pulldown_cmark::{Alignment, Event, HeadingLevel, Options, Parser, Tag, TagEnd};

/// What the writers of a book may type: struck-through words and tables; with `smart`, curly quotes and real dashes.
fn markdown(smart: bool) -> Options {
    let plain = Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TABLES;
    if smart { plain | Options::ENABLE_SMART_PUNCTUATION } else { plain }
}
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

use crate::epub::{Chapter, Load, Meta, Section};
use crate::error::{Error, Result};
use crate::images;

const EMU_PER_PIXEL: u64 = 9525;
/// The text area of an A4 page with 2.5 cm margins is about 16 cm by 24.7 cm.
const MAX_WIDTH: u64 = 5_760_000;
const MAX_HEIGHT: u64 = 8_200_000;

fn escape(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control() || matches!(c, '\t' | '\n' | '\r'))
        .map(|c| match c {
            '&' => "&amp;".to_string(),
            '<' => "&lt;".to_string(),
            '>' => "&gt;".to_string(),
            '"' => "&quot;".to_string(),
            c => c.to_string(),
        })
        .collect()
}

/// Width and height in pixels of a PNG, GIF or JPEG; None if it cannot be read.
fn image_size(bytes: &[u8], mime: &str) -> Option<(u32, u32)> {
    let be16 = |at: usize| bytes.get(at..at + 2).map(|b| u32::from(u16::from_be_bytes([b[0], b[1]])));
    match mime {
        "image/png" => {
            let w = bytes.get(16..20)?;
            let h = bytes.get(20..24)?;
            Some((u32::from_be_bytes(w.try_into().ok()?), u32::from_be_bytes(h.try_into().ok()?)))
        }
        "image/gif" => {
            let w = bytes.get(6..8)?;
            let h = bytes.get(8..10)?;
            Some((u32::from(u16::from_le_bytes(w.try_into().ok()?)), u32::from(u16::from_le_bytes(h.try_into().ok()?))))
        }
        "image/jpeg" => {
            let mut at = 2;
            while at + 9 < bytes.len() {
                if bytes[at] != 0xFF {
                    at += 1;
                    continue;
                }
                let marker = bytes[at + 1];
                if (0xC0..=0xCF).contains(&marker) && !matches!(marker, 0xC4 | 0xC8 | 0xCC) {
                    return Some((be16(at + 7)?, be16(at + 5)?));
                }
                if marker == 0xFF || (0xD0..=0xD9).contains(&marker) {
                    at += if marker == 0xFF { 1 } else { 2 };
                    continue;
                }
                at += 2 + be16(at + 2)? as usize;
            }
            None
        }
        _ => None,
    }
}

fn extension(mime: &str) -> Option<&'static str> {
    match mime {
        "image/png" => Some("png"),
        "image/jpeg" => Some("jpeg"),
        "image/gif" => Some("gif"),
        _ => None, // older versions of Word cannot show WebP
    }
}

struct Picture {
    name: String,
    bytes: Vec<u8>,
    mime: &'static str,
}

struct Para {
    style: String,
    num: Option<(u32, usize)>,
    indent: u32,
    centre: bool,
    break_before: bool,
    runs: String,
}

struct ListState {
    num_id: u32,
}

struct ImageState {
    dest: String,
    title: String,
    alt: String,
}

/// Everything a document's parts need from each other.
struct Doc<'a> {
    body: String,
    pictures: Vec<Picture>,
    /// (relationship id, target) of web links.
    links: Vec<(String, String)>,
    /// Starting numbers of the ordered lists; list `n` has `numId` n + 2.
    ordered: Vec<u64>,
    next_drawing: u32,
    break_next: bool,
    known: &'a BTreeSet<String>,
    found: &'a [(String, Vec<u8>, &'static str)],
}

struct Writer<'d, 'a> {
    doc: &'d mut Doc<'a>,
    para: Option<Para>,
    bold: u32,
    italic: u32,
    strike: u32,
    code: bool,
    lists: Vec<ListState>,
    item_first: bool,
    quote: u32,
    heading: Option<usize>,
    in_code_block: bool,
    image: Option<ImageState>,
    caption: Option<String>,
    drawn: bool,
    /// Where the picture in the paragraph sits.
    side: images::Align,
    /// The chapter's number, when figures are numbered, and how many captions there have been.
    figures: Option<u32>,
    figure_count: u32,
    link_open: bool,
    /// Centres every paragraph, for a dedication or an epigraph.
    centre: bool,
    /// Space above the next paragraph, in twentieths of a point.
    space: u32,
    /// The columns of the table being written, and how far along its row it is.
    columns: Vec<Alignment>,
    column: usize,
    /// Where the body was when the cell began, to tell if it got a paragraph.
    cell_start: usize,
}

impl<'d, 'a> Writer<'d, 'a> {
    fn new(doc: &'d mut Doc<'a>) -> Self {
        Writer { doc, para: None, bold: 0, italic: 0, strike: 0, code: false, lists: Vec::new(), item_first: false, quote: 0, heading: None, in_code_block: false, image: None, caption: None, drawn: false, side: images::Align::Center, figures: None, figure_count: 0, link_open: false, centre: false, space: 0, columns: Vec::new(), column: 0, cell_start: 0 }
    }

    fn open(&mut self) {
        if self.para.is_some() {
            return;
        }
        let depth = self.lists.len();
        let mut para = Para { style: "Normal".into(), num: None, indent: 0, centre: self.centre, break_before: std::mem::take(&mut self.doc.break_next), runs: String::new() };
        if let Some(level) = self.heading {
            para.style = format!("Heading{}", (level + 2).min(6));
        } else if self.in_code_block {
            para.style = "Code".into();
        } else if depth > 0 {
            para.style = "ListParagraph".into();
            if self.item_first {
                para.num = Some((self.lists[depth - 1].num_id, depth - 1));
                self.item_first = false;
            } else {
                para.indent = 720 * depth as u32;
            }
        } else if self.quote > 0 {
            para.style = "Quote".into();
        }
        self.drawn = false;
        self.para = Some(para);
    }

    fn close(&mut self) {
        let Some(para) = self.para.take() else { return };
        let mut props = format!("<w:pStyle w:val=\"{}\"/>", para.style);
        if para.break_before {
            props.push_str("<w:pageBreakBefore/>");
        }
        if let Some((id, level)) = para.num {
            props.push_str(&format!("<w:numPr><w:ilvl w:val=\"{level}\"/><w:numId w:val=\"{id}\"/></w:numPr>"));
        }
        let space = std::mem::take(&mut self.space);
        if space > 0 {
            props.push_str(&format!("<w:spacing w:before=\"{space}\"/>"));
        }
        if para.indent > 0 {
            props.push_str(&format!("<w:ind w:left=\"{}\"/>", para.indent));
        }
        if self.drawn {
            props.push_str(&format!("<w:jc w:val=\"{}\"/>", jc(self.side)));
        } else if para.centre {
            props.push_str("<w:jc w:val=\"center\"/>");
        } else if let Some(side) = self.columns.get(self.column.saturating_sub(1)).and_then(|a| match a {
            Alignment::Center => Some("center"),
            Alignment::Right => Some("right"),
            _ => None,
        }) {
            props.push_str(&format!("<w:jc w:val=\"{side}\"/>"));
        }
        self.doc.body.push_str(&format!("<w:p><w:pPr>{props}</w:pPr>{}</w:p>", para.runs));
        if let Some(caption) = self.caption.take() {
            self.doc.body.push_str(&format!("<w:p><w:pPr><w:pStyle w:val=\"Caption\"/><w:jc w:val=\"{}\"/></w:pPr>{}</w:p>", jc(self.side), run(&caption, "")));
        }
    }

    fn props(&self) -> String {
        let mut p = String::new();
        if self.bold > 0 {
            p.push_str("<w:b/>");
        }
        if self.italic > 0 {
            p.push_str("<w:i/>");
        }
        if self.strike > 0 {
            p.push_str("<w:strike/>");
        }
        if self.code {
            p.push_str("<w:rFonts w:ascii=\"Courier New\" w:hAnsi=\"Courier New\"/>");
        }
        if self.link_open {
            p.push_str("<w:rStyle w:val=\"Hyperlink\"/>");
        }
        p
    }

    fn text(&mut self, text: &str) {
        if let Some(image) = &mut self.image {
            image.alt.push_str(text);
            return;
        }
        self.open();
        let props = self.props();
        let para = self.para.as_mut().unwrap();
        if self.in_code_block {
            let mut lines = text.split('\n').peekable();
            while let Some(line) = lines.next() {
                para.runs.push_str(&run(line, &props));
                if lines.peek().is_some_and(|rest| !rest.is_empty()) {
                    para.runs.push_str("<w:r><w:br/></w:r>");
                }
            }
        } else {
            para.runs.push_str(&run(text, &props));
        }
    }

    fn picture(&mut self, image: ImageState) {
        let target = images::target(&image.dest);
        let name = target.as_ref().map(|t| t.name.clone());
        let known = name.as_ref().and_then(|n| self.doc.found.iter().find(|(f, _, _)| f == n).filter(|_| self.doc.known.contains(n)));
        let Some((file, bytes, mime)) = known else {
            // Not in the book: show what was meant.
            self.text_plain(&image.alt);
            return;
        };
        if extension(mime).is_none() {
            self.text_plain(&image.alt);
            return;
        }
        let (w, h) = image_size(bytes, mime).unwrap_or((640, 480));
        let id = match self.doc.pictures.iter().position(|p| &p.name == file) {
            Some(i) => i,
            None => {
                self.doc.pictures.push(Picture { name: file.clone(), bytes: bytes.clone(), mime });
                self.doc.pictures.len() - 1
            }
        };
        self.open();
        let percent = target.as_ref().and_then(|t| t.width);
        let xml = drawing(&mut self.doc.next_drawing, id, w, h, &image.alt, MAX_WIDTH, MAX_HEIGHT, percent);
        self.para.as_mut().unwrap().runs.push_str(&xml);
        self.drawn = true;
        self.side = target.map_or(images::Align::Center, |t| t.align);
        if !image.title.is_empty() {
            self.caption = Some(match self.figures {
                Some(chapter) => {
                    self.figure_count += 1;
                    format!("Figure {chapter}.{}: {}", self.figure_count, image.title)
                }
                None => image.title,
            });
        }
    }

    fn text_plain(&mut self, text: &str) {
        self.open();
        let props = self.props();
        self.para.as_mut().unwrap().runs.push_str(&run(text, &props));
    }

    fn event(&mut self, event: Event) {
        match event {
            Event::Start(tag) => match tag {
                Tag::Paragraph => self.open(),
                Tag::Heading { level, .. } => {
                    self.close();
                    self.heading = Some(match level {
                        HeadingLevel::H1 => 1,
                        HeadingLevel::H2 => 2,
                        HeadingLevel::H3 => 3,
                        HeadingLevel::H4 => 4,
                        _ => 5,
                    });
                    self.open();
                }
                Tag::BlockQuote(_) => {
                    self.close();
                    self.quote += 1;
                }
                Tag::Table(columns) => {
                    self.close();
                    let grid: String = columns.iter().map(|_| "<w:gridCol w:w=\"2000\"/>").collect();
                    let line = |side: &str| format!("<w:{side} w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"999999\"/>");
                    let borders: String = ["top", "left", "bottom", "right", "insideH", "insideV"].iter().map(|s| line(s)).collect();
                    self.doc.body.push_str(&format!(
                        "<w:tbl><w:tblPr><w:tblW w:w=\"5000\" w:type=\"pct\"/><w:tblBorders>{borders}</w:tblBorders><w:tblCellMar><w:left w:w=\"100\" w:type=\"dxa\"/><w:right w:w=\"100\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr><w:tblGrid>{grid}</w:tblGrid>"
                    ));
                    self.columns = columns;
                }
                Tag::TableHead => {
                    self.column = 0;
                    self.bold += 1;
                    self.doc.body.push_str("<w:tr><w:trPr><w:tblHeader/></w:trPr>");
                }
                Tag::TableRow => {
                    self.column = 0;
                    self.doc.body.push_str("<w:tr>");
                }
                Tag::TableCell => {
                    self.column += 1;
                    self.doc.body.push_str("<w:tc><w:tcPr><w:tcW w:w=\"0\" w:type=\"auto\"/></w:tcPr>");
                    self.cell_start = self.doc.body.len();
                }
                Tag::CodeBlock(_) => {
                    self.close();
                    self.in_code_block = true;
                    self.open();
                }
                Tag::List(start) => {
                    self.close();
                    let num_id = match start {
                        None => 1,
                        Some(n) => {
                            self.doc.ordered.push(n);
                            self.doc.ordered.len() as u32 + 1
                        }
                    };
                    self.lists.push(ListState { num_id });
                }
                Tag::Item => {
                    self.close();
                    self.item_first = true;
                }
                Tag::Emphasis => self.italic += 1,
                Tag::Strong => self.bold += 1,
                Tag::Strikethrough => self.strike += 1,
                Tag::Link { dest_url, .. } => {
                    let safe = ["http://", "https://", "mailto:"].iter().any(|p| dest_url.starts_with(p));
                    if safe {
                        self.open();
                        let id = format!("rIdL{}", self.doc.links.len() + 1);
                        self.doc.links.push((id.clone(), dest_url.to_string()));
                        self.para.as_mut().unwrap().runs.push_str(&format!("<w:hyperlink r:id=\"{id}\">"));
                        self.link_open = true;
                    }
                }
                Tag::Image { dest_url, title, .. } => {
                    self.open();
                    self.image = Some(ImageState { dest: dest_url.to_string(), title: title.to_string(), alt: String::new() });
                }
                _ => {}
            },
            Event::End(tag) => match tag {
                TagEnd::Paragraph | TagEnd::Item => self.close(),
                TagEnd::Heading(_) => {
                    self.close();
                    self.heading = None;
                }
                TagEnd::BlockQuote(_) => {
                    self.close();
                    self.quote = self.quote.saturating_sub(1);
                }
                TagEnd::TableCell => {
                    self.close();
                    // A cell must hold a paragraph, even an empty one.
                    if self.doc.body.len() == self.cell_start {
                        self.doc.body.push_str("<w:p/>");
                    }
                    self.doc.body.push_str("</w:tc>");
                }
                TagEnd::TableHead => {
                    self.bold = self.bold.saturating_sub(1);
                    self.doc.body.push_str("</w:tr>");
                }
                TagEnd::TableRow => self.doc.body.push_str("</w:tr>"),
                TagEnd::Table => {
                    // A paragraph after, which Word wants and which spaces the table from what follows.
                    self.doc.body.push_str("</w:tbl><w:p/>");
                    self.columns.clear();
                    self.column = 0;
                }
                TagEnd::CodeBlock => {
                    self.close();
                    self.in_code_block = false;
                }
                TagEnd::List(_) => {
                    self.close();
                    self.lists.pop();
                }
                TagEnd::Emphasis => self.italic = self.italic.saturating_sub(1),
                TagEnd::Strong => self.bold = self.bold.saturating_sub(1),
                TagEnd::Strikethrough => self.strike = self.strike.saturating_sub(1),
                TagEnd::Link => {
                    if self.link_open {
                        self.para.as_mut().unwrap().runs.push_str("</w:hyperlink>");
                        self.link_open = false;
                    }
                }
                TagEnd::Image => {
                    if let Some(image) = self.image.take() {
                        self.picture(image);
                    }
                }
                _ => {}
            },
            Event::Text(t) | Event::Html(t) | Event::InlineHtml(t) => self.text(&t),
            Event::Code(t) => {
                self.code = true;
                self.text(&t);
                self.code = false;
            }
            Event::SoftBreak => self.text(" "),
            Event::HardBreak => {
                if self.image.is_none() {
                    self.open();
                    self.para.as_mut().unwrap().runs.push_str("<w:r><w:br/></w:r>");
                }
            }
            Event::Rule => {
                self.close();
                self.open();
                self.para.as_mut().unwrap().centre = true;
                self.text("*   *   *");
                self.close();
            }
            _ => {}
        }
    }
}

fn run(text: &str, props: &str) -> String {
    let props = if props.is_empty() { String::new() } else { format!("<w:rPr>{props}</w:rPr>") };
    format!("<w:r>{props}<w:t xml:space=\"preserve\">{}</w:t></w:r>", escape(text))
}

/// The `jc` value for where a picture sits.
fn jc(side: images::Align) -> &'static str {
    match side {
        images::Align::Left => "left",
        images::Align::Center => "center",
        images::Align::Right => "right",
    }
}

#[allow(clippy::too_many_arguments)]
fn drawing(counter: &mut u32, picture: usize, w: u32, h: u32, alt: &str, max_w: u64, max_h: u64, percent: Option<u8>) -> String {
    let (mut cx, mut cy) = (u64::from(w.max(1)) * EMU_PER_PIXEL, u64::from(h.max(1)) * EMU_PER_PIXEL);
    // A width the writer chose is a share of the text width, larger or smaller than the picture.
    if let Some(p) = percent {
        let wanted = max_w * u64::from(p) / 100;
        cy = cy * wanted / cx;
        cx = wanted;
    }
    if cx > max_w {
        cy = cy * max_w / cx;
        cx = max_w;
    }
    if cy > max_h {
        cx = cx * max_h / cy;
        cy = max_h;
    }
    *counter += 1;
    let id = *counter;
    format!(
        "<w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:docPr id=\"{id}\" name=\"Picture {id}\" descr=\"{}\"/>\
<a:graphic xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\">\
<pic:pic xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:nvPicPr><pic:cNvPr id=\"{id}\" name=\"image{picture}\"/><pic:cNvPicPr/></pic:nvPicPr>\
<pic:blipFill><a:blip r:embed=\"rIdImg{picture}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>\
<pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>\
</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>",
        escape(alt)
    )
}

fn paragraph(style: &str, text: &str, break_before: bool, extra: &str) -> String {
    let before = if break_before { "<w:pageBreakBefore/>" } else { "" };
    format!("<w:p><w:pPr><w:pStyle w:val=\"{style}\"/>{before}{extra}</w:pPr>{}</w:p>", run(text, ""))
}

const STYLES: &str = include_str!("docx_styles.xml");

/// A page of front or back matter: on a new page, under its heading if it has one.
fn write_section(doc: &mut Doc, section: &Section, smart: bool) {
    if section.heading.is_empty() {
        doc.break_next = true;
    } else {
        doc.body.push_str(&paragraph("Heading1", &section.heading, false, ""));
    }
    let mut w = Writer::new(doc);
    // The same places on the page as the printed book: the copyright low, the others a third down.
    w.space = match section.kind {
        "copyright" => 6200,
        "dedication" => 3400,
        "epigraph" => 2800,
        _ => 0,
    };
    if matches!(section.kind, "dedication" | "epigraph") {
        w.centre = true;
        w.italic = 1;
    }
    for event in Parser::new_ext(&section.text, markdown(smart)) {
        match event {
            Event::SoftBreak if section.keeps_lines() => w.event(Event::HardBreak),
            event => w.event(event),
        }
    }
    w.close();
}

/// Builds the file. Returns it with the names of images that could not be included.
pub fn build(meta: &Meta, chapters: &[Chapter], load: Load, modified: &str) -> Result<(Vec<u8>, Vec<String>)> {
    if chapters.is_empty() {
        return Err(Error::Invalid("there are no chapters to export".into()));
    }
    let mut wanted: BTreeSet<String> = chapters.iter().flat_map(|c| images::used_in(&c.text)).collect();
    wanted.extend(images::used_in(&meta.front));
    for section in meta.opening.iter().chain(&meta.intro).chain(&meta.closing) {
        wanted.extend(images::used_in(&section.text));
    }
    if !meta.cover.is_empty() {
        wanted.insert(meta.cover.clone());
    }
    let (mut found, mut missing) = (Vec::new(), Vec::new());
    for name in wanted {
        match load(&name) {
            Ok((bytes, mime)) if extension(mime).is_some() => found.push((name, bytes, mime)),
            Ok(_) => missing.push(name),
            Err(Error::Io(m)) => return Err(Error::Io(m)),
            Err(_) => missing.push(name),
        }
    }
    let known: BTreeSet<String> = found.iter().map(|(n, _, _)| n.clone()).collect();
    let has_parts = chapters.iter().any(|c| c.part.is_some());
    let mut doc = Doc { body: String::new(), pictures: Vec::new(), links: Vec::new(), ordered: Vec::new(), next_drawing: 0, break_next: false, known: &known, found: &found };

    // The cover.
    if known.contains(&meta.cover) {
        let mut w = Writer::new(&mut doc);
        w.image = None;
        w.picture(ImageState { dest: format!("images/{}", utf8(&meta.cover)), title: String::new(), alt: "Cover".into() });
        w.close();
        doc.break_next = true;
    }
    // The title page and front matter.
    let page_break = std::mem::take(&mut doc.break_next);
    doc.body.push_str(&paragraph("Title", &meta.title, page_break, ""));
    if !meta.subtitle.is_empty() {
        doc.body.push_str(&paragraph("Subtitle", &meta.subtitle, false, ""));
    }
    if !meta.author.is_empty() {
        doc.body.push_str(&paragraph("Author", &meta.author, false, ""));
    }
    if !meta.front.trim().is_empty() {
        doc.break_next = true;
        let mut w = Writer::new(&mut doc);
        for event in Parser::new_ext(&meta.front, markdown(meta.smart)) {
            w.event(event);
        }
        w.close();
    }
    for section in &meta.opening {
        write_section(&mut doc, section, meta.smart);
    }
    // The contents: a field Word fills with page numbers when the file is opened.
    let mut entries: Vec<(String, u8)> = Vec::new();
    entries.extend(meta.intro.iter().filter(|s| !s.heading.is_empty()).map(|s| (s.heading.clone(), 1)));
    for c in chapters {
        if let Some(part) = &c.part {
            entries.push((part.clone(), 1));
        }
        entries.push((c.heading.clone(), if has_parts { 2 } else { 1 }));
    }
    entries.extend(meta.closing.iter().filter(|s| !s.heading.is_empty()).map(|s| (s.heading.clone(), 1)));
    let last = entries.len() - 1;
    doc.body.push_str(&paragraph("TOCHeading", "Contents", true, ""));
    for (i, (text, level)) in entries.iter().enumerate() {
        let begin = if i == 0 {
            "<w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText xml:space=\"preserve\"> TOC \\o \"1-2\" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r>"
        } else {
            ""
        };
        let end = if i == last { "<w:r><w:fldChar w:fldCharType=\"end\"/></w:r>" } else { "" };
        doc.body.push_str(&format!("<w:p><w:pPr><w:pStyle w:val=\"TOC{level}\"/></w:pPr>{begin}{}{end}</w:p>", run(text, "")));
    }
    for section in &meta.intro {
        write_section(&mut doc, section, meta.smart);
    }
    // The chapters. Headings start new pages through their style.
    for c in chapters {
        if let Some(part) = &c.part {
            doc.body.push_str(&paragraph("Heading1", part, false, ""));
        }
        doc.body.push_str(&paragraph(if has_parts { "Heading2" } else { "Heading1" }, &c.heading, false, ""));
        let mut w = Writer::new(&mut doc);
        w.figures = c.figures;
        for event in Parser::new_ext(&c.text, markdown(meta.smart)) {
            w.event(event);
        }
        w.close();
    }

    for section in &meta.closing {
        write_section(&mut doc, section, meta.smart);
    }

    // Packaging.
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default();
    let mut add = |name: &str, bytes: &[u8]| -> Result<()> {
        zip.start_file(name, options)?;
        zip.write_all(bytes)?;
        Ok(())
    };
    let mut types = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/>");
    for ext in doc.pictures.iter().filter_map(|p| extension(p.mime)).collect::<BTreeSet<_>>() {
        types.push_str(&format!("<Default Extension=\"{ext}\" ContentType=\"image/{ext}\"/>"));
    }
    types.push_str("<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/><Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/><Override PartName=\"/word/numbering.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml\"/><Override PartName=\"/word/settings.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml\"/><Override PartName=\"/word/footer1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/></Types>");
    add("[Content_Types].xml", types.as_bytes())?;
    add("_rels/.rels", b"<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/></Relationships>")?;
    let core = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:dcterms=\"http://purl.org/dc/terms/\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\"><dc:title>{}</dc:title><dc:creator>{}</dc:creator><dcterms:created xsi:type=\"dcterms:W3CDTF\">{modified}</dcterms:created><dcterms:modified xsi:type=\"dcterms:W3CDTF\">{modified}</dcterms:modified></cp:coreProperties>",
        escape(&meta.title),
        escape(&meta.author)
    );
    add("docProps/core.xml", core.as_bytes())?;
    add("word/styles.xml", STYLES.as_bytes())?;
    add("word/settings.xml", b"<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:settings xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:updateFields w:val=\"true\"/></w:settings>")?;
    add("word/footer1.xml", b"<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:ftr xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:p><w:pPr><w:jc w:val=\"center\"/></w:pPr><w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText xml:space=\"preserve\"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType=\"end\"/></w:r></w:p></w:ftr>")?;
    add("word/numbering.xml", numbering(&doc.ordered).as_bytes())?;

    let mut rels = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rIdStyles\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/><Relationship Id=\"rIdNum\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering\" Target=\"numbering.xml\"/><Relationship Id=\"rIdSettings\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings\" Target=\"settings.xml\"/><Relationship Id=\"rIdFooter\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer\" Target=\"footer1.xml\"/>");
    for (i, p) in doc.pictures.iter().enumerate() {
        let ext = extension(p.mime).unwrap_or("png");
        rels.push_str(&format!("<Relationship Id=\"rIdImg{i}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/image{i}.{ext}\"/>"));
        add(&format!("word/media/image{i}.{ext}"), &p.bytes)?;
    }
    for (id, target) in &doc.links {
        rels.push_str(&format!("<Relationship Id=\"{id}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink\" Target=\"{}\" TargetMode=\"External\"/>", escape(target)));
    }
    rels.push_str("</Relationships>");
    add("word/_rels/document.xml.rels", rels.as_bytes())?;

    let document = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\"><w:body>{}<w:sectPr><w:footerReference w:type=\"default\" r:id=\"rIdFooter\"/><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1418\" w:right=\"1418\" w:bottom=\"1418\" w:left=\"1418\" w:header=\"709\" w:footer=\"709\" w:gutter=\"0\"/><w:titlePg/></w:sectPr></w:body></w:document>",
        doc.body
    );
    add("word/document.xml", document.as_bytes())?;
    Ok((zip.finish()?.into_inner(), missing))
}

fn utf8(name: &str) -> String {
    percent_encoding::utf8_percent_encode(name, percent_encoding::NON_ALPHANUMERIC).to_string()
}

/// Bullets, and a numbered list for each ordered list, starting where Markdown says.
fn numbering(ordered: &[u64]) -> String {
    let level = |i: usize, bullet: bool| {
        let (format, text) = if bullet { ("bullet", "•".to_string()) } else { ("decimal", format!("%{}.", i + 1)) };
        format!(
            "<w:lvl w:ilvl=\"{i}\"><w:start w:val=\"1\"/><w:numFmt w:val=\"{format}\"/><w:lvlText w:val=\"{text}\"/><w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"{}\" w:hanging=\"360\"/></w:pPr></w:lvl>",
            720 * (i + 1)
        )
    };
    let mut out = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:numbering xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">");
    for (id, bullet) in [(0, true), (1, false)] {
        out.push_str(&format!("<w:abstractNum w:abstractNumId=\"{id}\">"));
        (0..9).for_each(|i| out.push_str(&level(i, bullet)));
        out.push_str("</w:abstractNum>");
    }
    out.push_str("<w:num w:numId=\"1\"><w:abstractNumId w:val=\"0\"/></w:num>");
    for (i, start) in ordered.iter().enumerate() {
        out.push_str(&format!("<w:num w:numId=\"{}\"><w:abstractNumId w:val=\"1\"/><w:lvlOverride w:ilvl=\"0\"><w:startOverride w:val=\"{start}\"/></w:lvlOverride></w:num>", i + 2));
    }
    out.push_str("</w:numbering>");
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    fn meta() -> Meta {
        Meta { title: "A & B".into(), subtitle: "Sub".into(), author: "Ann".into(), front: "For <Bo>.".into(), cover: "cover.png".into(), opening: vec![], intro: vec![], closing: vec![], smart: false }
    }

    fn png(w: u32, h: u32) -> Vec<u8> {
        let mut b = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, b'I', b'H', b'D', b'R'];
        b.extend(w.to_be_bytes());
        b.extend(h.to_be_bytes());
        b
    }

    fn read(zip: &[u8], name: &str) -> String {
        let mut archive = zip::ZipArchive::new(Cursor::new(zip)).unwrap();
        let mut text = String::new();
        archive.by_name(name).unwrap().read_to_string(&mut text).unwrap();
        text
    }

    #[test]
    fn makes_a_document_with_headings_text_lists_and_images() {
        let text = "Hello **bold** *it* ~~gone~~ `code` [site](https://x.org) [bad](javascript:x).\n\n---\n\n> quoted\n\n- one\n- two\n\n3. three\n4. four\n\n![pic](images/a.png \"A caption\") ![no](images/gone.png)\n\n## Inner";
        let chapters = [Chapter { heading: "Chapter 1: One".into(), part: Some("Part I: Start".into()), text: text.into(), figures: None }];
        let load = |name: &str| match name {
            "a.png" => Ok((png(2000, 1000), "image/png")),
            "cover.png" => Ok((png(600, 900), "image/png")),
            _ => Err(Error::NotFound(name.into())),
        };
        let (zip, missing) = build(&meta(), &chapters, &load, "2026-12-06T00:00:00Z").unwrap();
        assert_eq!(missing, vec!["gone.png".to_string()]);
        let doc = read(&zip, "word/document.xml");
        assert!(doc.contains("<w:b/>") && doc.contains("<w:i/>") && doc.contains("<w:strike/>"), "{doc}");
        assert!(doc.contains("Courier New") && doc.contains("w:hyperlink") && !doc.contains("javascript"));
        assert!(doc.contains("A &amp; B") && doc.contains("&lt;Bo&gt;"));
        assert!(doc.contains("w:val=\"Heading1\"") && doc.contains("w:val=\"Heading2\"") && doc.contains("w:val=\"Heading4\""));
        assert!(doc.contains("TOC \\o \"1-2\"") && doc.contains("Quote") && doc.contains("w:numId w:val=\"1\"") && doc.contains("w:numId w:val=\"2\""));
        assert!(doc.contains("A caption") && doc.contains("*   *   *"));
        // A wide picture is scaled to fit the page width.
        assert!(doc.contains("cx=\"5760000\" cy=\"2880000\""), "{doc}");
        assert!(read(&zip, "word/numbering.xml").contains("startOverride w:val=\"3\""));
        assert!(read(&zip, "word/_rels/document.xml.rels").contains("https://x.org"));
        assert!(read(&zip, "[Content_Types].xml").contains("Extension=\"png\""));
        let mut archive = zip::ZipArchive::new(Cursor::new(&zip)).unwrap();
        assert!(archive.by_name("word/media/image0.png").is_ok());
        if let Ok(path) = std::env::var("DOCX_OUT") {
            std::fs::write(path, &zip).unwrap();
        }
    }

    #[test]
    fn sizes_aligns_and_numbers_pictures() {
        let text = "![a](images/a.png#w=50&a=right \"First\")\n\n![b](images/a.png \"Second\")\n\n![c](images/a.png#a=left)";
        let chapters = [Chapter { heading: "Chapter 3: Three".into(), part: None, text: text.into(), figures: Some(3) }];
        let load = |name: &str| match name {
            "a.png" => Ok((png(2000, 1000), "image/png")),
            "cover.png" => Ok((png(600, 900), "image/png")),
            _ => Err(Error::NotFound(name.into())),
        };
        let (zip, _) = build(&meta(), &chapters, &load, "2026-12-06T00:00:00Z").unwrap();
        let doc = read(&zip, "word/document.xml");
        // Half the text width (5,760,000 EMU) keeps the 2:1 shape, and the picture sits on the right.
        assert!(doc.contains("cx=\"2880000\" cy=\"1440000\""), "{doc}");
        assert!(doc.contains("<w:jc w:val=\"right\"/>") && doc.contains("<w:jc w:val=\"left\"/>"));
        // Captions are numbered within the chapter; an image without a caption takes no number.
        assert!(doc.contains("Figure 3.1: First") && doc.contains("Figure 3.2: Second"), "{doc}");
        let (zip, _) = build(&meta(), &[Chapter { figures: None, ..Chapter { heading: "C".into(), part: None, text: text.into(), figures: None } }], &load, "x").unwrap();
        assert!(read(&zip, "word/document.xml").contains(">First<"));
    }

    #[test]
    fn reads_the_size_of_a_jpeg_and_refuses_empty_books() {
        let jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x04, 0x00, 0x00, 0xFF, 0xC0, 0x00, 0x0B, 0x08, 0x01, 0x2C, 0x00, 0xC8, 0x03];
        assert_eq!(image_size(&jpeg, "image/jpeg"), Some((200, 300)));
        let load = |_: &str| Err(Error::NotFound(String::new()));
        assert!(build(&meta(), &[], &load, "x").is_err());
    }

    #[test]
    fn writes_tables_with_a_bold_header_and_aligned_columns() {
        let chapters = [Chapter { heading: "One".into(), part: None, text: "Before.\n\n| Name | Age |\n|:--|--:|\n| Ann | 30 |\n|  | **7** |\n\nAfter.".into(), figures: None }];
        let load = |name: &str| Err(Error::NotFound(name.into()));
        let (zip, _) = build(&meta(), &chapters, &load, "2026-12-06T00:00:00Z").unwrap();
        let body = read(&zip, "word/document.xml");
        assert_eq!(body.matches("<w:tbl>").count(), 1);
        assert_eq!(body.matches("<w:tr>").count(), 3, "three rows");
        assert!(body.contains("<w:tblHeader/>") && body.contains("<w:gridCol w:w=\"2000\"/><w:gridCol"), "{body}");
        // The header is bold, the body is not; the second column is aligned right.
        let table = &body[body.find("<w:tbl>").unwrap()..body.find("</w:tbl>").unwrap()];
        assert!(table.contains("<w:b/>") && table.contains("<w:jc w:val=\"right\"/>"), "{table}");
        assert_eq!(table.matches("<w:tc>").count(), 6);
        assert!(table.contains("<w:p/>"), "an empty cell still holds a paragraph");
        // Text before and after is in paragraphs, in order, with an empty one after the table.
        let (before, after) = (body.find("Before.").unwrap(), body.find("After.").unwrap());
        assert!(before < body.find("<w:tbl>").unwrap() && body.find("</w:tbl><w:p/>").unwrap() < after);
    }

    #[test]
    fn sets_curly_quotes_only_when_asked() {
        let chapters = [Chapter { heading: "One".into(), part: None, text: "He said \"hi\" -- it's fine.".into(), figures: None }];
        let load = |name: &str| Err(Error::NotFound(name.into()));
        // The words of the document, with its runs joined.
        let words = |smart: bool| {
            let mut m = meta();
            m.smart = smart;
            let xml = read(&build(&m, &chapters, &load, "2026-12-06T00:00:00Z").unwrap().0, "word/document.xml");
            xml.split("<w:t xml:space=\"preserve\">").skip(1).map(|p| p.split("</w:t>").next().unwrap()).collect::<String>()
        };
        assert!(words(false).contains("He said &quot;hi&quot; -- it's fine."));
        assert!(words(true).contains("He said “hi” – it’s fine."), "{}", words(true));
    }
}
