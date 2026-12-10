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
            let squeezed: String = lower(v)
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
    fn unterminated_and_odd_markup_is_safe() {
        assert_eq!(sanitize_snapshot_html("a < b and c<d"), "a < b and c");
        assert!(!sanitize_snapshot_html("<script>never closed").contains("never"));
        assert_eq!(sanitize_snapshot_html("x <!-- open comment"), "x ");
        assert_eq!(sanitize_snapshot_html("plain"), "plain");
    }
}
