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

fn paragraph_text(p: Node<'_, '_>, ns: &str) -> String {
    let mut text = String::new();
    for node in p
        .descendants()
        .filter(|n| n.tag_name().namespace() == Some(ns))
    {
        match node.tag_name().name() {
            "t" => text.extend(
                node.children()
                    .filter(Node::is_text)
                    .filter_map(|n| n.text()),
            ),
            "tab" => text.push('\t'),
            "br" | "cr" => text.push('\n'),
            _ => {}
        }
    }
    text
}

fn paragraph(p: Node<'_, '_>, ns: &str, text: String, style: &str) -> WordBlock {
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
        // The display prefix belongs only to the style we write. A literal
        // bullet typed by an author in a normal list must survive.
        return WordBlock::Bullet {
            text: text.strip_prefix("• ").map(str::to_owned).unwrap_or(text),
        };
    }
    if style.starts_with("list") || p.descendants().any(|n| tagged(n, ns, "numPr")) {
        return WordBlock::Bullet { text };
    }
    // The editor has paragraph-level switches. Avoid extending the style of
    // one isolated run to the author's entire paragraph.
    let mut any = false;
    let mut bold = true;
    let mut italic = true;
    for run in p.descendants().filter(|n| tagged(*n, ns, "r")) {
        if !run.descendants().any(|n| tagged(n, ns, "t")) {
            continue;
        }
        any = true;
        let enabled = |name| {
            run.descendants()
                .find(|n| tagged(*n, ns, name))
                .is_some_and(|n| !matches!(n.attribute((ns, "val")), Some("0" | "false" | "off")))
        };
        bold &= enabled("b");
        italic &= enabled("i");
    }
    WordBlock::Paragraph {
        text,
        bold: any && bold,
        italic: any && italic,
    }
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
    for child in body
        .children()
        .filter(|n| n.tag_name().namespace() == Some(ns))
    {
        match child.tag_name().name() {
            "p" => {
                let text = paragraph_text(child, ns);
                let style = child
                    .descendants()
                    .find(|n| tagged(*n, ns, "pStyle"))
                    .and_then(|n| n.attribute((ns, "val")))
                    .unwrap_or("")
                    .to_ascii_lowercase();
                supported |= !text.is_empty() || child.descendants().any(|n| tagged(n, ns, "t"));
                if title.is_none() && blocks.is_empty() && style == "title" {
                    title = Some(text);
                } else {
                    blocks.push(paragraph(child, ns, text, &style));
                }
            }
            "tbl" => {
                let mut rows = Vec::new();
                for tr in child.children().filter(|n| tagged(*n, ns, "tr")) {
                    let mut row = Vec::new();
                    for tc in tr.children().filter(|n| tagged(*n, ns, "tc")) {
                        cells += 1;
                        if cells > 10_000 {
                            return Err(invalid("more than 10,000 table cells"));
                        }
                        let mut content = String::new();
                        for (i, p) in tc.descendants().filter(|n| tagged(*n, ns, "p")).enumerate() {
                            if i > 0 {
                                content.push('\n');
                            }
                            content.push_str(&paragraph_text(p, ns));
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
