//! `POST /connector/saveSnapshot`: a self-contained HTML copy of the page the user is on (the
//! extension inlines images and styles), stored as a snapshot attachment.
//!
//! Body (JSON): `{ "url", "title", "html", "docId"?, "sessionID"?, "itemKey"?, "doi"? }`. The
//! snapshot goes to `docId` when that record exists, else to the record a save session made
//! for `itemKey`, else to the record with the page's DOI, else to a new "web page" record.
//!
//! The HTML is cleaned before it is stored (no scripts, frames, plugins, forms posting
//! anywhere, event handlers or `javascript:` links), and Folio shows it only in a sandboxed
//! frame with a content policy that allows no scripts, so a snapshot can never run code.

use crate::connector::Reply;
use crate::{Result, StudioEngine};
use serde_json::{Value, json};

/// Largest request body: the snapshot cap plus room for the JSON around it.
pub const MAX_SNAPSHOT_BODY: usize = crate::engine_attachments::MAX_SNAPSHOT_BYTES + 1024 * 1024;

/// Elements removed with everything inside them.
const DROP_WITH_CONTENT: &[&str] = &[
    "script", "iframe", "frame", "frameset", "object", "embed", "applet", "noscript", "template",
    "portal",
];
/// Elements removed (their tag only; the content, if any, stays).
const DROP_TAG: &[&str] = &["base", "link", "form", "meta"];

fn lower(s: &str) -> String {
    s.to_ascii_lowercase()
}

/// Decodes HTML character references in an attribute value (`&#x73;`, `&#58;`, `&colon;`,
/// with or without the closing `;`), as a browser does before it reads a URL, so an
/// encoded `javascript:` or `data:` scheme is recognised.
fn decode_char_refs(v: &str) -> String {
    const NAMED: &[(&str, char)] = &[
        ("colon", ':'),
        ("tab", '\t'),
        ("newline", '\n'),
        ("lpar", '('),
        ("rpar", ')'),
        ("sol", '/'),
        ("bsol", '\\'),
        ("comma", ','),
        ("period", '.'),
        ("semi", ';'),
        ("amp", '&'),
        ("quot", '"'),
        ("apos", '\''),
        ("lt", '<'),
        ("gt", '>'),
        ("nbsp", ' '),
    ];
    let mut out = String::with_capacity(v.len());
    let mut rest = v;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        let after = &rest[at + 1..];
        let (decoded, used) = if let Some(num) = after.strip_prefix('#') {
            let (hex, digits) = match num.strip_prefix(['x', 'X']) {
                Some(h) => (true, h),
                None => (false, num),
            };
            let len = digits
                .chars()
                .take_while(|c| {
                    if hex {
                        c.is_ascii_hexdigit()
                    } else {
                        c.is_ascii_digit()
                    }
                })
                .count();
            let code = u32::from_str_radix(&digits[..len], if hex { 16 } else { 10 }).ok();
            match code {
                Some(c) if len > 0 => {
                    let mut used = 1 + usize::from(hex) + len;
                    if after[used..].starts_with(';') {
                        used += 1;
                    }
                    (Some(char::from_u32(c).unwrap_or('\u{fffd}')), used)
                }
                _ => (None, 0),
            }
        } else {
            let len = after
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric())
                .count();
            let name = after[..len].to_ascii_lowercase();
            match NAMED.iter().find(|(n, _)| *n == name) {
                Some((_, c)) => (Some(*c), len + usize::from(after[len..].starts_with(';'))),
                None => (None, 0),
            }
        };
        match decoded {
            Some(c) => {
                out.push(c);
                rest = &after[used..];
            }
            None => {
                out.push('&');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// Adds a content policy that allows no scripts, frames, forms or network loads to a stored
/// snapshot, for the copy opened in another app (the system browser would otherwise run
/// anything the cleaning missed). Placed after `<head>` when there is one, else first.
pub fn with_no_script_policy(html: &[u8]) -> Vec<u8> {
    const META: &str = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline' data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'\">";
    let text = String::from_utf8_lossy(html);
    let low = text.to_ascii_lowercase();
    let at = low
        .find("<head")
        .and_then(|h| tag_end(low.as_bytes(), h).map(|e| e + 1))
        .or_else(|| {
            low.trim_start()
                .starts_with("<!doctype")
                .then(|| low.find('>').map(|e| e + 1))
                .flatten()
        })
        .unwrap_or(0);
    let mut out = String::with_capacity(text.len() + META.len());
    out.push_str(&text[..at]);
    out.push_str(META);
    out.push_str(&text[at..]);
    out.into_bytes()
}

/// Finds the end of a tag starting at `start` (the `<`), honouring quoted attribute values.
fn tag_end(b: &[u8], start: usize) -> Option<usize> {
    let mut q: Option<u8> = None;
    let mut i = start + 1;
    while i < b.len() {
        let c = b[i];
        match q {
            Some(qc) if c == qc => q = None,
            Some(_) => {}
            None if c == b'"' || c == b'\'' => q = Some(c),
            None if c == b'>' => return Some(i),
            None => {}
        }
        i += 1;
    }
    None
}

fn tag_name(tag: &str) -> String {
    tag.trim_start_matches('<')
        .trim_start_matches('/')
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect::<String>()
        .to_ascii_lowercase()
}

/// Rebuilds a start tag keeping only safe attributes: no `on*` handlers, no `javascript:` /
/// `vbscript:` / non-image `data:` URLs, no `srcdoc`, `formaction` or `http-equiv`.
fn clean_start_tag(tag: &str, name: &str) -> String {
    let self_closing = tag.trim_end_matches('>').trim_end().ends_with('/');
    let inner = tag
        .trim_start_matches('<')
        .trim_end_matches('>')
        .trim_end_matches('/');
    let body = &inner[name.len().min(inner.len())..];
    let b = body.as_bytes();
    let mut out = format!("<{name}");
    let mut i = 0;
    while i < b.len() {
        while i < b.len() && (b[i].is_ascii_whitespace() || b[i] == b'/') {
            i += 1;
        }
        let ns = i;
        while i < b.len() && !b[i].is_ascii_whitespace() && b[i] != b'=' && b[i] != b'/' {
            i += 1;
        }
        if ns == i {
            break;
        }
        let attr = lower(&body[ns..i]);
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        let mut value: Option<String> = None;
        if i < b.len() && b[i] == b'=' {
            i += 1;
            while i < b.len() && b[i].is_ascii_whitespace() {
                i += 1;
            }
            if i < b.len() && (b[i] == b'"' || b[i] == b'\'') {
                let qc = b[i];
                let vs = i + 1;
                i += 1;
                while i < b.len() && b[i] != qc {
                    i += 1;
                }
                value = Some(body[vs..i.min(b.len())].to_string());
                i += 1;
            } else {
                let vs = i;
                while i < b.len() && !b[i].is_ascii_whitespace() {
                    i += 1;
                }
                value = Some(body[vs..i].to_string());
            }
        }
        if !attr
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == ':')
            || attr.starts_with("on")
            || matches!(
                attr.as_str(),
                "srcdoc" | "formaction" | "http-equiv" | "ping" | "action"
            )
        {
            continue;
        }
        if let Some(v) = &value {
            let squeezed: String = lower(&decode_char_refs(v))
                .chars()
                .filter(|c| !c.is_whitespace() && !c.is_control())
                .collect();
            let is_url_attr = matches!(
                attr.as_str(),
                "href"
                    | "src"
                    | "srcset"
                    | "xlink:href"
                    | "action"
                    | "background"
                    | "poster"
                    | "data"
                    | "lowsrc"
            );
            if squeezed.contains("javascript:") || squeezed.contains("vbscript:") {
                continue;
            }
            if is_url_attr
                && squeezed.starts_with("data:")
                && !squeezed.starts_with("data:image/")
                && !squeezed.starts_with("data:font/")
            {
                continue;
            }
            if attr == "style"
                && (squeezed.contains("expression(") || squeezed.contains("url(javascript"))
            {
                continue;
            }
            let escaped = v.replace('"', "&quot;");
            out.push_str(&format!(" {attr}=\"{escaped}\""));
        } else {
            out.push_str(&format!(" {attr}"));
        }
    }
    out.push_str(if self_closing { "/>" } else { ">" });
    out
}

/// Removes active content from a saved page (see the module docs). Not a general-purpose
/// sanitiser: the viewer's sandbox and content policy are the real barrier; this keeps stored
/// files clean as a second line.
pub fn sanitize_snapshot_html(html: &str) -> String {
    let b = html.as_bytes();
    let mut out = String::with_capacity(html.len());
    let mut i = 0;
    let mut last = 0;
    while i < b.len() {
        if b[i] != b'<' {
            i += 1;
            continue;
        }
        // Comments are dropped whole (conditional comments can hold markup).
        if html[i..].starts_with("<!--") {
            out.push_str(&html[last..i]);
            let end = html[i + 4..].find("-->").map_or(b.len(), |e| i + 4 + e + 3);
            i = end;
            last = i;
            continue;
        }
        let next = b.get(i + 1).copied().unwrap_or(b' ');
        if !(next.is_ascii_alphabetic() || next == b'/') {
            i += 1;
            continue;
        }
        let Some(end) = tag_end(b, i) else {
            // An unterminated tag: drop the rest.
            out.push_str(&html[last..i]);
            last = b.len();
            break;
        };
        let tag = &html[i..=end];
        let name = tag_name(tag);
        out.push_str(&html[last..i]);
        let closing = next == b'/';
        if DROP_WITH_CONTENT.contains(&name.as_str()) {
            if closing {
                i = end + 1;
                last = i;
                continue;
            }
            // Skip to the matching close tag (or the end).
            let close = format!("</{name}");
            let rest = lower(&html[end + 1..]);
            i = match rest.find(&close) {
                Some(p) => {
                    let at = end + 1 + p;
                    tag_end(b, at).map_or(b.len(), |e| e + 1)
                }
                None => b.len(),
            };
            last = i;
            continue;
        }
        if DROP_TAG.contains(&name.as_str()) {
            // Keep a plain charset declaration; every other meta, link, base and form tag goes.
            let lt = lower(tag);
            if name == "meta" && lt.contains("charset") && !lt.contains("http-equiv") {
                out.push_str("<meta charset=\"utf-8\">");
            }
            i = end + 1;
            last = i;
            continue;
        }
        if closing {
            out.push_str(&format!("</{name}>"));
        } else if name.is_empty() {
            out.push_str("&lt;");
            i += 1;
            last = i;
            continue;
        } else {
            out.push_str(&clean_start_tag(tag, &name));
        }
        i = end + 1;
        last = i;
    }
    if last < b.len() {
        out.push_str(&html[last..]);
    }
    out
}

/// Saves a snapshot for the connector (`doc_hint` is the record a save session made for the
/// item, when the extension named one). Returns the reply and the event payload for the app.
pub fn save_snapshot_request(
    engine: &mut StudioEngine,
    library_id: &str,
    payload: &Value,
    doc_hint: Option<String>,
) -> Result<(Reply, Option<Value>)> {
    let html = payload["html"].as_str().unwrap_or("");
    let url = payload["url"].as_str().unwrap_or("").trim();
    let title: String = payload["title"]
        .as_str()
        .unwrap_or("")
        .trim()
        .chars()
        .take(500)
        .collect();
    if html.trim().is_empty() {
        return Ok((Reply::error("400 Bad Request", "SNAPSHOT_EMPTY"), None));
    }
    if html.len() > crate::engine_attachments::MAX_SNAPSHOT_BYTES {
        return Ok((
            Reply::error("413 Payload Too Large", "SNAPSHOT_TOO_LARGE"),
            None,
        ));
    }
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Ok((Reply::error("400 Bad Request", "URL_NOT_HTTP"), None));
    }
    let live = |engine: &StudioEngine, id: &str| {
        engine
            .store()
            .get_document(id)
            .ok()
            .flatten()
            .filter(|d| d.deleted_hlc.is_none() && d.library_id == library_id)
            .map(|d| d.id)
    };
    let mut doc_id = payload["docId"]
        .as_str()
        .and_then(|id| live(engine, id))
        .or_else(|| doc_hint.and_then(|id| live(engine, &id)));
    if doc_id.is_none()
        && let Some(doi) = payload["doi"].as_str().filter(|d| !d.trim().is_empty())
    {
        let want = crate::connector_hub::normalize_doi(doi);
        doc_id = engine
            .store()
            .list_identity_rows(library_id)?
            .into_iter()
            .find(|r| {
                r.1.as_deref()
                    .is_some_and(|d| crate::connector_hub::normalize_doi(d) == want)
            })
            .map(|r| r.0);
    }
    let mut created = false;
    let doc_id = match doc_id {
        Some(id) => id,
        None => {
            let item = json!({
                "itemType": "webpage",
                "title": if title.is_empty() { url } else { &title },
                "url": url,
                "accessDate": folio_model::now_ms(),
            });
            let res = crate::connector::capture_browser_items(
                engine,
                library_id,
                &json!({ "items": [item] }),
            )?;
            created = true;
            match res.doc_ids.into_iter().next() {
                Some(id) => id,
                None => return Ok((Reply::error("400 Bad Request", "NO_RECORD"), None)),
            }
        }
    };
    let att = engine.save_web_snapshot(&doc_id, &title, url, html)?;
    let event = json!({
        "docId": doc_id,
        "attachmentId": att.id,
        "title": att.title,
        "createdRecord": created,
        "sizeBytes": att.size_bytes,
    });
    Ok((
        Reply::new(
            "201 Created",
            json!({ "docId": doc_id, "attachmentId": att.id, "createdRecord": created, "sizeBytes": att.size_bytes }),
        ),
        Some(event),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scripts_handlers_and_frames_are_removed() {
        let dirty = r#"<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=https://x"><base href="https://evil/"><script>alert(1)</script><link rel="stylesheet" href="https://cdn/x.css"><style>p{color:red}</style></head>
<body onload="steal()"><p class="a" onclick='x()'>Hello <b>world</b></p><!-- <script>bad()</script> -->
<a href="javascript:alert(1)">bad link</a><a href=" JaVaScRiPt:alert(2)">bad 2</a><a href="https://ok.example/">ok</a>
<img src="data:image/png;base64,AAAA" alt="pic"><img src="data:text/html,<script>x</script>">
<iframe src="https://ads"></iframe><object data="x.swf"></object><form action="https://x"><input name="q"></form>
<SCRIPT type="text/javascript">evil()</SCRIPT><svg><script>x()</script><circle r="1"/></svg>
<div style="width:expression(alert(1))">s</div><p title="a > b">quoted</p></body></html>"#;
        let clean = sanitize_snapshot_html(dirty);
        let low = clean.to_lowercase();
        for bad in [
            "<script",
            "alert(",
            "onload",
            "onclick",
            "javascript:",
            "<iframe",
            "<object",
            "<base",
            "http-equiv",
            "<link",
            "<form",
            "expression(",
            "data:text/html",
            "evil()",
            "steal",
        ] {
            assert!(!low.contains(bad), "{bad} survived: {clean}");
        }
        for good in [
            "<meta charset=\"utf-8\">",
            "<style>p{color:red}</style>",
            "<p class=\"a\">Hello <b>world</b></p>",
            "href=\"https://ok.example/\"",
            "src=\"data:image/png;base64,AAAA\"",
            "<input name=\"q\">",
            "<circle r=\"1\"/>",
            "title=\"a > b\"",
        ] {
            assert!(
                clean.contains(good) || low.contains(&good.to_lowercase()),
                "{good} lost: {clean}"
            );
        }
    }

    #[test]
    fn entity_encoded_schemes_are_recognised() {
        let dirty = r#"<a href="java&#x73;cript:alert(1)">a</a><a href="javascript&colon;x()">b</a><a href="&#106;avascript:y()">c</a><a href="jav&#x09;ascript:z()">d</a><iframe></iframe><img src="data&#58;text/html,<b>x</b>"><a href="data&#x3a;text/html;base64,PHNjcmlwdD4=">e</a><a href="https://ok.example/?a=1&amp;b=2">ok</a><img src="data&#58;image/png;base64,AAAA">"#;
        let clean = sanitize_snapshot_html(dirty);
        for bad in ["cript", "colon", "&#106;", "text/html"] {
            assert!(!clean.contains(bad), "{bad} survived: {clean}");
        }
        assert!(
            clean.contains("href=\"https://ok.example/?a=1&amp;b=2\""),
            "{clean}"
        );
        assert!(clean.contains("image/png"), "{clean}");
        assert_eq!(
            decode_char_refs("a&#x41;&#66&lt;&unknown;&"),
            "aAB<&unknown;&"
        );
    }

    #[test]
    fn opened_copies_carry_a_no_script_policy() {
        let with_head = String::from_utf8(with_no_script_policy(
            b"<!DOCTYPE html><html><HEAD><title>t</title></HEAD><body>x</body></html>",
        ))
        .unwrap();
        assert!(with_head.starts_with("<!DOCTYPE html><html><HEAD><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';"), "{with_head}");
        let bare = String::from_utf8(with_no_script_policy(b"<p>x</p>")).unwrap();
        assert!(bare.starts_with("<meta http-equiv=\"Content-Security-Policy\""));
        assert!(bare.ends_with("<p>x</p>"));
        let doctype_only =
            String::from_utf8(with_no_script_policy(b"<!doctype html><p>x</p>")).unwrap();
        assert!(doctype_only.starts_with("<!doctype html><meta http-equiv"));
    }

    #[test]
    fn unterminated_and_odd_markup_is_safe() {
        assert_eq!(sanitize_snapshot_html("a < b and c<d"), "a < b and c");
        assert!(!sanitize_snapshot_html("<script>never closed").contains("never"));
        assert_eq!(sanitize_snapshot_html("x <!-- open comment"), "x ");
        assert_eq!(sanitize_snapshot_html("plain"), "plain");
    }
}
