//! Rich Markdown & bidirectional knowledge-graph note engine:
//! - CommonMark/GFM HTML rendering (`comrak`)
//! - `[[wikilinks]]`, `[[target|alias]]`, `((block-ref))` transclusions, `#tags`, inline/display LaTeX math
//! - Automatic bidirectional `GraphEdge` extraction for Logseq-style backlinks
//! - Character-level `yrs` (Yjs) CRDT state for conflict-free multi-device note merging.

use std::sync::LazyLock;

use folio_model::{EntityId, GraphEdge, new_id, now_ms};
use regex::Regex;
use serde::{Deserialize, Serialize};
use yrs::{Doc, GetString, ReadTxn, StateVector, Text, Transact, Update, updates::decoder::Decode};

static WIKILINK_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]").unwrap());
static BLOCKREF_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\(\(([A-Za-z0-9_-]{4,64})\)\)").unwrap());
static TAG_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?:^|\s)#([A-Za-z][A-Za-z0-9_/-]{1,48})").unwrap());
static MATH_BLOCK_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)\$\$(.+?)\$\$").unwrap());
static MATH_INLINE_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\$([^$\n]+?)\$").unwrap());

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Wikilink {
    pub target: String,
    pub alias: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct NoteSemantics {
    pub wikilinks: Vec<Wikilink>,
    pub block_refs: Vec<String>,
    pub tags: Vec<String>,
    pub math_expressions: Vec<String>,
}

/// Extracts `[[wikilinks]]`, `((block-refs))`, `#tags`, and LaTeX math from Markdown note text.
pub fn extract_note_semantics(markdown: &str) -> NoteSemantics {
    let mut sem = NoteSemantics::default();

    for c in WIKILINK_RE.captures_iter(markdown) {
        sem.wikilinks.push(Wikilink {
            target: c[1].trim().to_string(),
            alias: c.get(2).map(|m| m.as_str().trim().to_string()),
        });
    }
    for c in BLOCKREF_RE.captures_iter(markdown) {
        sem.block_refs.push(c[1].to_string());
    }
    for c in TAG_RE.captures_iter(markdown) {
        let t = c[1].to_string();
        if !sem.tags.contains(&t) {
            sem.tags.push(t);
        }
    }
    let without_blocks = MATH_BLOCK_RE.replace_all(markdown, |c: &regex::Captures<'_>| {
        sem.math_expressions.push(c[1].trim().to_string());
        ""
    });
    for c in MATH_INLINE_RE.captures_iter(&without_blocks) {
        sem.math_expressions.push(c[1].trim().to_string());
    }
    sem
}

/// Converts extracted wikilinks and block transclusions into unified `GraphEdge` records.
pub fn build_graph_edges_for_note(
    library_id: &str,
    note_id: &str,
    sem: &NoteSemantics,
) -> Vec<GraphEdge> {
    let ts = now_ms();
    let mut edges = Vec::new();
    for wl in &sem.wikilinks {
        edges.push(GraphEdge {
            id: new_id(),
            library_id: library_id.to_string(),
            src_kind: "note".into(),
            src_id: note_id.to_string(),
            dst_kind: "note_or_doc".into(),
            dst_id: wl.target.clone(),
            relation: "wikilink".into(),
            created_at_ms: ts,
            deleted_hlc: None,
        });
    }
    for bref in &sem.block_refs {
        edges.push(GraphEdge {
            id: new_id(),
            library_id: library_id.to_string(),
            src_kind: "note".into(),
            src_id: note_id.to_string(),
            dst_kind: "anchor".into(),
            dst_id: bref.clone(),
            relation: "block_ref".into(),
            created_at_ms: ts,
            deleted_hlc: None,
        });
    }
    edges
}

/// Renders Markdown to clean GFM HTML via `comrak`.
pub fn render_markdown_html(markdown: &str) -> String {
    let mut opts = comrak::Options::default();
    opts.extension.strikethrough = true;
    opts.extension.table = true;
    opts.extension.tasklist = true;
    opts.extension.footnotes = true;
    comrak::markdown_to_html(markdown, &opts)
}

/// Character-level CRDT wrapper backed by `yrs` (Yjs in Rust) so offline concurrent note edits
/// across Windows & macOS devices merge losslessly.
pub struct CrdtNoteDoc {
    doc: Doc,
}

impl CrdtNoteDoc {
    pub fn new_with_text(initial: &str) -> Self {
        let doc = Doc::new();
        let text = doc.get_or_insert_text("body");
        let mut txn = doc.transact_mut();
        text.insert(&mut txn, 0, initial);
        drop(txn);
        Self { doc }
    }

    pub fn from_state_update(update_bytes: &[u8]) -> Option<Self> {
        let doc = Doc::new();
        let update = Update::decode_v1(update_bytes).ok()?;
        let mut txn = doc.transact_mut();
        txn.apply_update(update).ok()?;
        drop(txn);
        Some(Self { doc })
    }

    pub fn insert_at(&self, index: u32, chunk: &str) {
        let text = self.doc.get_or_insert_text("body");
        let mut txn = self.doc.transact_mut();
        text.insert(&mut txn, index, chunk);
    }

    pub fn merge_update(&self, remote_update: &[u8]) -> bool {
        let Ok(update) = Update::decode_v1(remote_update) else {
            return false;
        };
        let mut txn = self.doc.transact_mut();
        txn.apply_update(update).is_ok()
    }

    pub fn encode_full_state(&self) -> Vec<u8> {
        let txn = self.doc.transact();
        txn.encode_state_as_update_v1(&StateVector::default())
    }

    pub fn text(&self) -> String {
        let text = self.doc.get_or_insert_text("body");
        let txn = self.doc.transact();
        text.get_string(&txn)
    }
}

/// Formats a side-by-side drag-and-drop excerpt clip linked back to a PDF page or EPUB CFI anchor.
pub fn format_excerpt_clip_markdown(
    quote: &str,
    doc_title: &str,
    location_label: &str,
    anchor_id: &EntityId,
) -> String {
    format!(
        "> {}\n> — [[{}]] ({}) (({}))\n",
        quote.trim().replace('\n', "\n> "),
        doc_title,
        location_label,
        anchor_id
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_wikilinks_block_refs_tags_math_and_merges_yrs_crdt() {
        let md = "Reviewing [[FSRS Paper|Ye 2024]] with ((anc_01J9)) #spaced-rep.\nInline $R(t) = (1 + t/9S)^{-1}$ and $$E = mc^2$$.";
        let sem = extract_note_semantics(md);
        assert_eq!(sem.wikilinks.len(), 1);
        assert_eq!(sem.wikilinks[0].target, "FSRS Paper");
        assert_eq!(sem.wikilinks[0].alias.as_deref(), Some("Ye 2024"));
        assert_eq!(sem.block_refs, vec!["anc_01J9"]);
        assert_eq!(sem.tags, vec!["spaced-rep"]);
        assert_eq!(sem.math_expressions.len(), 2);

        // Concurrent offline edits merge cleanly via Yrs CRDT
        let base = CrdtNoteDoc::new_with_text("Hello world");
        let snap = base.encode_full_state();
        let peer_a = CrdtNoteDoc::from_state_update(&snap).unwrap();
        let peer_b = CrdtNoteDoc::from_state_update(&snap).unwrap();
        peer_a.insert_at(11, " from Windows");
        peer_b.insert_at(0, "[Note] ");

        assert!(peer_a.merge_update(&peer_b.encode_full_state()));
        assert!(peer_b.merge_update(&peer_a.encode_full_state()));
        assert_eq!(peer_a.text(), peer_b.text());
        assert!(peer_a.text().contains("[Note] "));
        assert!(peer_a.text().contains("from Windows"));
    }

    #[test]
    fn tags_are_deduplicated_and_need_a_leading_space_or_line_start() {
        let sem = extract_note_semantics("#trust and #trust again, issue#12 and #a\n#repair/after");
        assert_eq!(sem.tags, vec!["trust", "repair/after"]);
    }

    #[test]
    fn display_math_is_not_read_twice_as_inline_math() {
        let sem = extract_note_semantics("$$\\sum_i x_i$$ then $y$");
        assert_eq!(sem.math_expressions, vec!["\\sum_i x_i", "y"]);
    }

    #[test]
    fn block_refs_need_four_to_sixty_four_id_characters() {
        let sem = extract_note_semantics("((abc)) ((abcd)) ((has space))");
        assert_eq!(sem.block_refs, vec!["abcd"]);
    }

    #[test]
    fn graph_edges_cover_wikilinks_then_block_refs() {
        let sem = extract_note_semantics("See [[Kim 2009]] and ((anc_1234)).");
        let edges = build_graph_edges_for_note("lib", "note-1", &sem);
        assert_eq!(edges.len(), 2);
        assert_eq!(
            (
                edges[0].relation.as_str(),
                edges[0].dst_id.as_str(),
                edges[0].dst_kind.as_str()
            ),
            ("wikilink", "Kim 2009", "note_or_doc")
        );
        assert_eq!(
            (
                edges[1].relation.as_str(),
                edges[1].dst_id.as_str(),
                edges[1].dst_kind.as_str()
            ),
            ("block_ref", "anc_1234", "anchor")
        );
        assert!(
            edges
                .iter()
                .all(|e| e.src_id == "note-1" && e.library_id == "lib")
        );
        assert_ne!(edges[0].id, edges[1].id);
    }

    #[test]
    fn markdown_renders_gfm_and_drops_raw_html() {
        let html = render_markdown_html("~~old~~\n\n- [x] done\n\n<script>alert(1)</script>");
        assert!(html.contains("<del>old</del>"), "{html}");
        assert!(html.contains("type=\"checkbox\""), "{html}");
        assert!(!html.contains("<script>"), "{html}");
    }

    #[test]
    fn crdt_rejects_garbage_updates() {
        assert!(CrdtNoteDoc::from_state_update(&[0xff, 0x00, 0x13]).is_none());
        let doc = CrdtNoteDoc::new_with_text("keep");
        assert!(!doc.merge_update(&[0xff, 0xff]));
        assert_eq!(doc.text(), "keep");
    }

    #[test]
    fn excerpt_clips_quote_every_line_and_link_back() {
        let md = format_excerpt_clip_markdown(
            "  line one\nline two ",
            "Kim 2009",
            "p. 4",
            &"anc_1".to_string(),
        );
        assert_eq!(
            md,
            "> line one\n> line two\n> — [[Kim 2009]] (p. 4) ((anc_1))\n"
        );
    }
}
