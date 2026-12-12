//! Read only the main Word part. Never resolve embedded or linked external files.
use super::{OfficeError, Result, WordBlock, WordDocumentModel};
use roxmltree::{Document, Node, ParsingOptions};
use std::fs::File;
use std::io::{Cursor, Read};
use std::path::Path;

const MAX_DOCX: u64 = 64 * 1024 * 1024;
const MAX_XML: u64 = 12 * 1024 * 1024;
const MAIN: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const STRICT: &str = "http://purl.oclc.org/ooxml/wordprocessingml/main";

#[cfg(test)]
mod tests;

fn invalid(reason: &str) -> OfficeError {
    OfficeError::InvalidDocx(reason.into())
}

/// Check the open handle, then bound the read even if the file grows.
pub fn import_docx_file(path: impl AsRef<Path>) -> Result<WordDocumentModel> {
    let file = File::open(path)?;
    let metadata = file.metadata()?;
    if !metadata.is_file() || metadata.len() > MAX_DOCX {
        return Err(invalid("choose a Word file of at most 64 MB"));
    }
    let mut bytes = Vec::new();
    file.take(MAX_DOCX + 1).read_to_end(&mut bytes)?;
    import_docx_bytes(&bytes, "")
}

/// The second argument is retained for API compatibility. A suggested filename
/// must never be turned into an authored title or used as document content.
pub fn import_docx_bytes(bytes: &[u8], _fallback_title: &str) -> Result<WordDocumentModel> {
    if bytes.len() as u64 > MAX_DOCX {
        return Err(invalid("the Word file exceeds 64 MB"));
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))?;
    if archive.has_duplicate_names() {
        return Err(invalid("duplicate document parts"));
    }
    let part = archive
        .by_name("word/document.xml")
        .map_err(|_| invalid("missing word/document.xml"))?;
    let size = part.size();
    if size > MAX_XML {
        return Err(invalid("the expanded Word text exceeds 12 MB"));
    }
    let mut xml = String::new();
    // Never rely solely on the ZIP directory's stated uncompressed size.
    part.take(size + 1).read_to_string(&mut xml)?;
    if xml.len() as u64 != size {
        return Err(invalid(
            "the document text does not match its declared size",
        ));
    }
    parse_document(&xml)
}

fn tagged(node: Node<'_, '_>, ns: &str, name: &str) -> bool {
    node.has_tag_name((ns, name))
}

// Only walk containers that can supply visible text. Deleted or moved-out
// runs, paragraph settings, and nested drawing text are separate content.
fn visible<'a, 'input: 'a>(
    root: Node<'a, 'input>,
    ns: &'a str,
    target: &'static str,
) -> impl Iterator<Item = Node<'a, 'input>> {
    let mut pending: Vec<_> = root.children().rev().collect();
    std::iter::from_fn(move || {
        while let Some(node) = pending.pop() {
            if node.tag_name().namespace() != Some(ns) {
                continue;
            }
            let name = node.tag_name().name();
            // An accepted table owns its contents. Never flatten the same
            // paragraphs a second time when walking the enclosing body.
            let found = match target {
                "blocks" => matches!(name, "p" | "tbl"),
                _ => name == target,
            };
            if found {
                return Some(node);
            }
            if matches!(
                name,
                "ins"
                    | "moveTo"
                    | "sdt"
                    | "sdtContent"
                    | "customXml"
                    | "smartTag"
                    | "fldSimple"
                    | "hyperlink"
                    | "dir"
                    | "bdo"
            ) || (target == "p" && matches!(name, "tbl" | "tr" | "tc"))
            {
                pending.extend(node.children().rev());
            }
        }
        None
    })
}

#[derive(Default)]
struct ParagraphText {
    text: String,
    supported: bool,
    bold: bool,
    italic: bool,
}

fn paragraph_text(p: Node<'_, '_>, ns: &str) -> ParagraphText {
    let mut value = ParagraphText::default();
    for run in visible(p, ns, "r") {
        let props = run.children().find(|n| tagged(*n, ns, "rPr"));
        let enabled = |name| {
            props
                .and_then(|properties| properties.children().find(|n| tagged(*n, ns, name)))
                .is_some_and(|n| !matches!(n.attribute((ns, "val")), Some("0" | "false" | "off")))
        };
        if enabled("vanish") {
            continue;
        }
        let mut seen = false;
        for node in run
            .children()
            .filter(|n| n.tag_name().namespace() == Some(ns))
        {
            match node.tag_name().name() {
                "t" => value.text.extend(
                    node.children()
                        .filter(Node::is_text)
                        .filter_map(|n| n.text()),
                ),
                "tab" | "ptab" => value.text.push('\t'),
                "br" | "cr" => value.text.push('\n'),
                "noBreakHyphen" => value.text.push('\u{2011}'),
                "softHyphen" => value.text.push('\u{ad}'),
                _ => continue,
            }
            seen = true;
        }
        if seen {
            value.bold = (!value.supported || value.bold) && enabled("b");
            value.italic = (!value.supported || value.italic) && enabled("i");
            value.supported = true;
        }
    }
    value
}

fn paragraph(value: ParagraphText, style: &str, numbered: bool) -> WordBlock {
    let ParagraphText {
        text, bold, italic, ..
    } = value;
    if let Some(level) = style
        .strip_prefix("heading")
        .and_then(|s| s.trim().parse::<u8>().ok())
        && (1..=9).contains(&level)
    {
        return WordBlock::Heading { level, text };
    }
    if style.contains("quote") {
        return WordBlock::Quote { text };
    }
    if style == "foliolistbullet" {
        // Quick Word and Writer use a space and a tab respectively.
        return WordBlock::Bullet {
            text: text
                .strip_prefix("• ")
                .or_else(|| text.strip_prefix("•\t"))
                .map(str::to_owned)
                .unwrap_or(text),
        };
    }
    if style.starts_with("list") || numbered {
        return WordBlock::Bullet { text };
    }
    WordBlock::Paragraph { text, bold, italic }
}

fn parse_document(xml: &str) -> Result<WordDocumentModel> {
    if xml.contains("<!DOCTYPE") || xml.contains("<!ENTITY") {
        return Err(invalid("unsupported XML declarations"));
    }
    let doc = Document::parse_with_options(
        xml,
        ParsingOptions {
            allow_dtd: false,
            nodes_limit: 250_000,
            ..Default::default()
        },
    )?;
    let root = doc.root_element();
    let ns = root.tag_name().namespace().unwrap_or_default();
    if !matches!(ns, MAIN | STRICT) || !tagged(root, ns, "document") {
        return Err(invalid("missing Word document root"));
    }
    let mut bodies = root.children().filter(|n| tagged(*n, ns, "body"));
    let body = bodies
        .next()
        .ok_or_else(|| invalid("missing w:body element"))?;
    if bodies.next().is_some() {
        return Err(invalid("multiple Word document bodies"));
    }
    let mut blocks = Vec::new();
    let mut cells = 0;
    let mut title = None;
    let mut supported = false;
    for child in visible(body, ns, "blocks") {
        match child.tag_name().name() {
            "p" => {
                let text = paragraph_text(child, ns);
                let properties = child.children().find(|n| tagged(*n, ns, "pPr"));
                let style = properties
                    .and_then(|props| props.children().find(|n| tagged(*n, ns, "pStyle")))
                    .and_then(|n| n.attribute((ns, "val")))
                    .unwrap_or("")
                    .to_ascii_lowercase();
                supported |= text.supported;
                if title.is_none() && blocks.is_empty() && style == "title" {
                    title = Some(text.text);
                } else {
                    let numbered = properties
                        .is_some_and(|props| props.children().any(|n| tagged(n, ns, "numPr")));
                    blocks.push(paragraph(text, &style, numbered));
                }
            }
            "tbl" => {
                let mut rows = Vec::new();
                cells += child.descendants().filter(|n| tagged(*n, ns, "tc")).count();
                if cells > 10_000 {
                    return Err(invalid("more than 10,000 table cells"));
                }
                for tr in visible(child, ns, "tr") {
                    let mut row = Vec::new();
                    for tc in visible(tr, ns, "tc") {
                        let mut content = String::new();
                        for (i, p) in visible(tc, ns, "p").enumerate() {
                            if i > 0 {
                                content.push('\n');
                            }
                            content.push_str(&paragraph_text(p, ns).text);
                        }
                        row.push(content);
                    }
                    if !row.is_empty() {
                        rows.push(row);
                    }
                }
                if !rows.is_empty() {
                    supported = true;
                    blocks.push(WordBlock::Table { rows });
                }
            }
            _ => {}
        }
        if blocks.len() > 5_000 {
            return Err(invalid("more than 5,000 blocks"));
        }
    }
    if !supported {
        return Err(invalid("no supported text or tables were found"));
    }
    Ok(WordDocumentModel {
        title: title.unwrap_or_default(),
        blocks,
    })
}
