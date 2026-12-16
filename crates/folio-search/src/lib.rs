//! Hybrid Full-Text (`tantivy` BM25F) + Dense Vector Reciprocal Rank Fusion (RRF) +
//! Deterministic Extractive Grounded Summarization / QA with exact page/CFI citations.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde::{Deserialize, Serialize};
use tantivy::collector::TopDocs;
use tantivy::query::{BooleanQuery, QueryParser, TermQuery};
use tantivy::schema::{
    FAST, Field, INDEXED, IndexRecordOption, STORED, STRING, Schema, TextFieldIndexing,
    TextOptions, Value,
};
use tantivy::snippet::SnippetGenerator;
use tantivy::{Index, IndexReader, IndexWriter, TantivyDocument, Term, doc};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SearchError {
    #[error("tantivy error: {0}")]
    Tantivy(#[from] tantivy::TantivyError),
    #[error("query parse error: {0}")]
    QueryParse(#[from] tantivy::query::QueryParserError),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

pub type Result<T> = std::result::Result<T, SearchError>;

/// An "access denied" from the file system: on Windows, a file another handle still holds.
fn is_transient_lock(e: &SearchError) -> bool {
    let io_kind = match e {
        SearchError::Io(io) => Some(io.kind()),
        SearchError::Tantivy(tantivy::TantivyError::IoError(io)) => Some(io.kind()),
        _ => None,
    };
    io_kind == Some(std::io::ErrorKind::PermissionDenied)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IndexableChunk {
    pub chunk_id: String,
    pub doc_id: String,
    pub library_id: String,
    pub doc_kind: String,
    pub title: String,
    pub authors: String,
    pub tags: String,
    pub notes: String,
    pub body: String,
    pub location: String, // e.g. "page:12" or "epubcfi(/6/14!/4/2)"
    pub year: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub chunk_id: String,
    pub doc_id: String,
    pub title: String,
    pub location: String,
    pub snippet_html: String,
    pub score: f32,
}

pub struct FullTextIndex {
    index: Index,
    reader: IndexReader,
    f_chunk_id: Field,
    f_doc_id: Field,
    f_library_id: Field,
    f_doc_kind: Field,
    f_title: Field,
    f_authors: Field,
    f_tags: Field,
    f_notes: Field,
    f_body: Field,
    f_location: Field,
    f_year: Field,
}

impl FullTextIndex {
    pub fn open_or_create(dir: impl AsRef<Path>) -> Result<Self> {
        std::fs::create_dir_all(dir.as_ref())?;
        let (schema, fields) = build_schema();
        let index = match Index::open_in_dir(dir.as_ref()) {
            Ok(idx) => idx,
            Err(_) => Index::create_in_dir(dir.as_ref(), schema)?,
        };
        let reader = index.reader()?;
        Ok(Self::from_parts(index, reader, fields))
    }

    pub fn open_in_ram() -> Result<Self> {
        let (schema, fields) = build_schema();
        let index = Index::create_in_ram(schema);
        let reader = index.reader()?;
        Ok(Self::from_parts(index, reader, fields))
    }

    fn from_parts(index: Index, reader: IndexReader, f: SchemaFields) -> Self {
        Self {
            index,
            reader,
            f_chunk_id: f.chunk_id,
            f_doc_id: f.doc_id,
            f_library_id: f.library_id,
            f_doc_kind: f.doc_kind,
            f_title: f.title,
            f_authors: f.authors,
            f_tags: f.tags,
            f_notes: f.notes,
            f_body: f.body,
            f_location: f.location,
            f_year: f.year,
        }
    }

    pub fn writer(&self, heap_bytes: usize) -> Result<IndexWriter> {
        Ok(self.index.writer(heap_bytes.max(15_000_000))?)
    }

    /// Adds or replaces chunks. On Windows a just-merged segment file can still be held open for a
    /// moment (the reader's memory map, a virus scanner), so "access denied" is retried a few times;
    /// the work is idempotent (delete then add by chunk id), so a retry never duplicates anything.
    pub fn index_chunks(&self, chunks: &[IndexableChunk]) -> Result<()> {
        let mut delay_ms = 25;
        for attempt in 1.. {
            match self.index_chunks_once(chunks) {
                Err(e) if attempt < 6 && is_transient_lock(&e) => {
                    std::thread::sleep(std::time::Duration::from_millis(delay_ms));
                    delay_ms *= 2;
                }
                other => return other,
            }
        }
        unreachable!("the loop returns by the sixth attempt")
    }

    fn index_chunks_once(&self, chunks: &[IndexableChunk]) -> Result<()> {
        let mut writer = self.writer(64_000_000)?;
        for c in chunks {
            writer.delete_term(Term::from_field_text(self.f_chunk_id, &c.chunk_id));
            writer.add_document(doc!(
                self.f_chunk_id => c.chunk_id.as_str(),
                self.f_doc_id => c.doc_id.as_str(),
                self.f_library_id => c.library_id.as_str(),
                self.f_doc_kind => c.doc_kind.as_str(),
                self.f_title => c.title.as_str(),
                self.f_authors => c.authors.as_str(),
                self.f_tags => c.tags.as_str(),
                self.f_notes => c.notes.as_str(),
                self.f_body => c.body.as_str(),
                self.f_location => c.location.as_str(),
                self.f_year => c.year,
            ))?;
        }
        writer.commit()?;
        // Let background merges (and their old-file clean-up) finish before the next writer opens,
        // so two writers never race over the same segment files.
        writer.wait_merging_threads()?;
        self.reader.reload()?;
        Ok(())
    }

    /// BM25F multi-field search boosted by scholarly relevance (`title 3.0 > authors/tags 2.0 > notes 1.8 > body 1.0`).
    pub fn search_bm25(&self, query_str: &str, top_k: usize) -> Result<Vec<SearchHit>> {
        self.search_bm25_filtered(query_str, top_k, None)
    }

    /// Limits the candidate set to one exact library ID before ranking and applying the hit cap.
    pub fn search_bm25_in_library(
        &self,
        library_id: &str,
        query_str: &str,
        top_k: usize,
    ) -> Result<Vec<SearchHit>> {
        self.search_bm25_filtered(query_str, top_k, Some(library_id))
    }

    fn search_bm25_filtered(
        &self,
        query_str: &str,
        top_k: usize,
        library_id: Option<&str>,
    ) -> Result<Vec<SearchHit>> {
        let searcher = self.reader.searcher();
        let mut parser = QueryParser::for_index(
            &self.index,
            vec![
                self.f_title,
                self.f_authors,
                self.f_tags,
                self.f_notes,
                self.f_body,
            ],
        );
        parser.set_field_boost(self.f_title, 3.0);
        parser.set_field_boost(self.f_authors, 2.0);
        parser.set_field_boost(self.f_tags, 2.0);
        parser.set_field_boost(self.f_notes, 1.8);
        parser.set_field_boost(self.f_body, 1.0);

        let mut query = parser.parse_query(query_str)?;
        if let Some(id) = library_id {
            let library = TermQuery::new(
                Term::from_field_text(self.f_library_id, id),
                IndexRecordOption::Basic,
            );
            query = Box::new(BooleanQuery::intersection(vec![query, Box::new(library)]));
        }
        let top_docs = searcher.search(&query, &TopDocs::with_limit(top_k).order_by_score())?;
        let snippet_gen = SnippetGenerator::create(&searcher, &*query, self.f_body)?;

        let mut hits = Vec::with_capacity(top_docs.len());
        for (score, addr) in top_docs {
            let retrieved: TantivyDocument = searcher.doc(addr)?;
            let snippet = snippet_gen.snippet_from_doc(&retrieved).to_html();
            hits.push(SearchHit {
                chunk_id: get_str(&retrieved, self.f_chunk_id),
                doc_id: get_str(&retrieved, self.f_doc_id),
                title: get_str(&retrieved, self.f_title),
                location: get_str(&retrieved, self.f_location),
                snippet_html: snippet,
                score,
            });
        }
        Ok(hits)
    }
}

struct SchemaFields {
    chunk_id: Field,
    doc_id: Field,
    library_id: Field,
    doc_kind: Field,
    title: Field,
    authors: Field,
    tags: Field,
    notes: Field,
    body: Field,
    location: Field,
    year: Field,
}

fn build_schema() -> (Schema, SchemaFields) {
    let mut b = Schema::builder();
    let text_indexed = TextOptions::default()
        .set_indexing_options(
            TextFieldIndexing::default()
                .set_tokenizer("en_stem")
                .set_index_option(IndexRecordOption::WithFreqsAndPositions),
        )
        .set_stored();

    let fields = SchemaFields {
        chunk_id: b.add_text_field("chunk_id", STRING | STORED),
        doc_id: b.add_text_field("doc_id", STRING | STORED),
        library_id: b.add_text_field("library_id", STRING | FAST),
        doc_kind: b.add_text_field("doc_kind", STRING | FAST),
        title: b.add_text_field("title", text_indexed.clone()),
        authors: b.add_text_field("authors", text_indexed.clone()),
        tags: b.add_text_field("tags", text_indexed.clone()),
        notes: b.add_text_field("notes", text_indexed.clone()),
        body: b.add_text_field("body", text_indexed),
        location: b.add_text_field("location", STORED),
        year: b.add_i64_field("year", INDEXED | FAST | STORED),
    };
    (b.build(), fields)
}

fn get_str(doc: &TantivyDocument, field: Field) -> String {
    doc.get_first(field)
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string()
}

/// Compact quantized I8 vector index with SIMD-friendly cosine scoring (bridges seamlessly to `usearch` HNSW).
#[derive(Debug, Clone, Default)]
pub struct CompactVectorIndex {
    dim: usize,
    ids: Vec<String>,
    /// L2-normalized vectors quantized to `i8` (`[-127, 127]`) for 4× memory reduction.
    vectors_i8: Vec<i8>,
}

impl CompactVectorIndex {
    pub fn new(dim: usize) -> Self {
        Self {
            dim,
            ids: Vec::new(),
            vectors_i8: Vec::new(),
        }
    }

    pub fn len(&self) -> usize {
        self.ids.len()
    }

    pub fn is_empty(&self) -> bool {
        self.ids.is_empty()
    }

    pub fn insert(&mut self, id: impl Into<String>, vec: &[f32]) {
        assert_eq!(vec.len(), self.dim);
        let norm = vec.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-12);
        self.ids.push(id.into());
        for &v in vec {
            let q = ((v / norm) * 127.0).clamp(-127.0, 127.0).round() as i8;
            self.vectors_i8.push(q);
        }
    }

    pub fn search(&self, query: &[f32], top_k: usize) -> Vec<(String, f32)> {
        self.search_where(query, top_k, |_| true)
    }

    /// Apply the caller's scope before scoring or taking the first k neighbors.
    pub fn search_where(
        &self,
        query: &[f32],
        top_k: usize,
        include: impl Fn(&str) -> bool,
    ) -> Vec<(String, f32)> {
        if self.ids.is_empty() || query.len() != self.dim {
            return Vec::new();
        }
        let qnorm = query.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-12);
        let q_i8: Vec<i32> = query
            .iter()
            .map(|&v| ((v / qnorm) * 127.0).clamp(-127.0, 127.0).round() as i32)
            .collect();

        let mut scored: Vec<(usize, f32)> = self
            .vectors_i8
            .chunks_exact(self.dim)
            .enumerate()
            .filter(|(idx, _)| include(&self.ids[*idx]))
            .map(|(idx, row)| {
                let dot: i32 = row
                    .iter()
                    .zip(q_i8.iter())
                    .map(|(&a, &b)| (a as i32) * b)
                    .sum();
                (idx, (dot as f32) / (127.0 * 127.0))
            })
            .collect();

        scored.sort_by(|a, b| b.1.total_cmp(&a.1));
        scored
            .into_iter()
            .take(top_k)
            .map(|(i, s)| (self.ids[i].clone(), s))
            .collect()
    }
}

/// Reciprocal Rank Fusion (`RRF(d) = sum 1 / (k + rank)` with standard `k = 60`).
pub fn reciprocal_rank_fusion(
    bm25_ranked: &[SearchHit],
    dense_ranked: &[(String, f32)],
    k: f32,
) -> Vec<(String, f32)> {
    let mut scores: HashMap<String, f32> = HashMap::new();
    for (rank, hit) in bm25_ranked.iter().enumerate() {
        *scores.entry(hit.chunk_id.clone()).or_default() += 1.0 / (k + (rank as f32) + 1.0);
    }
    for (rank, (id, _)) in dense_ranked.iter().enumerate() {
        *scores.entry(id.clone()).or_default() += 1.0 / (k + (rank as f32) + 1.0);
    }
    let mut fused: Vec<(String, f32)> = scores.into_iter().collect();
    fused.sort_by(|a, b| b.1.total_cmp(&a.1));
    fused
}

/// Grounded extractive citation returned by deterministic extractive QA / summarization.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GroundedExcerpt {
    pub doc_id: String,
    pub location: String,
    pub sentence: String,
    pub score: f32,
}

/// Deterministic, zero-hallucination extractive QA & summarization over retrieved passages.
/// Combines query-term overlap with LexRank-style sentence centrality and returns exact
/// verbatim sentences anchored to their PDF page / EPUB CFI locations.
pub fn grounded_extractive_answer(
    question: &str,
    passages: &[(String, String, String)], // (doc_id, location, text)
    max_sentences: usize,
) -> Vec<GroundedExcerpt> {
    let q_terms: HashSet<String> = tokenize_lower(question).into_iter().collect();
    let mut candidates: Vec<(String, String, String, HashSet<String>)> = Vec::new();

    for (doc_id, loc, text) in passages {
        for sent in split_sentences(text) {
            let toks: HashSet<String> = tokenize_lower(sent).into_iter().collect();
            if toks.len() >= 4 {
                candidates.push((doc_id.clone(), loc.clone(), sent.trim().to_string(), toks));
            }
        }
    }

    if candidates.is_empty() {
        return Vec::new();
    }

    // Score each sentence by query-overlap + LexRank Jaccard centrality across passages
    let mut scored: Vec<GroundedExcerpt> = candidates
        .iter()
        .enumerate()
        .map(|(i, (doc_id, loc, sent, toks))| {
            let q_hits = toks.intersection(&q_terms).count() as f32;
            let q_score = if q_terms.is_empty() {
                0.0
            } else {
                q_hits / (q_terms.len() as f32).sqrt()
            };
            let mut centrality = 0.0f32;
            for (j, (_, _, _, other)) in candidates.iter().enumerate() {
                if i == j {
                    continue;
                }
                let inter = toks.intersection(other).count() as f32;
                let union = toks.union(other).count().max(1) as f32;
                centrality += inter / union;
            }
            let norm_centrality = centrality / (candidates.len().max(1) as f32);
            GroundedExcerpt {
                doc_id: doc_id.clone(),
                location: loc.clone(),
                sentence: sent.clone(),
                score: q_score * 0.75 + norm_centrality * 0.25,
            }
        })
        .collect();

    scored.sort_by(|a, b| b.score.total_cmp(&a.score));
    scored.truncate(max_sentences);
    scored
}

fn tokenize_lower(s: &str) -> Vec<String> {
    s.split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() >= 3)
        .map(|w| w.to_lowercase())
        .collect()
}

fn split_sentences(text: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut start = 0usize;
    for (idx, ch) in text.char_indices() {
        if matches!(ch, '.' | '!' | '?') {
            let slice = text[start..=idx].trim();
            if !slice.is_empty() {
                out.push(slice);
            }
            start = idx + ch.len_utf8();
        }
    }
    if start < text.len() {
        let tail = text[start..].trim();
        if !tail.is_empty() {
            out.push(tail);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hybrid_tantivy_rrf_and_grounded_qa_work() {
        let idx = FullTextIndex::open_in_ram().unwrap();
        idx.index_chunks(&[
            IndexableChunk {
                chunk_id: "c1".into(),
                doc_id: "d1".into(),
                library_id: "lib1".into(),
                doc_kind: "pdf".into(),
                title: "FSRS Spaced Repetition".into(),
                authors: "Jarrett Ye".into(),
                tags: "memory anki".into(),
                notes: "".into(),
                body: "FSRS models memory stability and difficulty to optimize review intervals."
                    .into(),
                location: "page:3".into(),
                year: 2024,
            },
            IndexableChunk {
                chunk_id: "c2".into(),
                doc_id: "d2".into(),
                library_id: "lib1".into(),
                doc_kind: "epub_reflow".into(),
                title: "Quantum Optics".into(),
                authors: "A. Physicist".into(),
                tags: "physics".into(),
                notes: "".into(),
                body: "Photon entanglement in nonlinear optical cavities.".into(),
                location: "epubcfi(/6/8!/4/2)".into(),
                year: 2022,
            },
        ])
        .unwrap();

        let bm25 = idx.search_bm25("memory stability intervals", 5).unwrap();
        assert_eq!(bm25[0].doc_id, "d1");

        let mut vec_idx = CompactVectorIndex::new(4);
        vec_idx.insert("c1", &[0.9, 0.2, 0.1, 0.0]);
        vec_idx.insert("c2", &[0.0, 0.1, 0.9, 0.3]);
        let dense = vec_idx.search(&[0.85, 0.25, 0.1, 0.0], 2);
        let fused = reciprocal_rank_fusion(&bm25, &dense, 60.0);
        assert_eq!(fused[0].0, "c1");

        let ans = grounded_extractive_answer(
            "How does FSRS optimize intervals?",
            &[(
                "d1".into(),
                "page:3".into(),
                "FSRS models memory stability and difficulty to optimize review intervals. Unrelated boilerplate sentence here.".into(),
            )],
            1,
        );
        assert_eq!(ans[0].location, "page:3");
        assert!(ans[0].sentence.contains("stability"));
    }

    fn chunk(id: &str, title: &str, body: &str) -> IndexableChunk {
        IndexableChunk {
            chunk_id: id.into(),
            doc_id: format!("doc-{id}"),
            library_id: "lib1".into(),
            doc_kind: "pdf".into(),
            title: title.into(),
            authors: String::new(),
            tags: String::new(),
            notes: String::new(),
            body: body.into(),
            location: "page:1".into(),
            year: 2020,
        }
    }

    #[test]
    fn reindexing_a_chunk_replaces_it_instead_of_duplicating_it() {
        let idx = FullTextIndex::open_in_ram().unwrap();
        idx.index_chunks(&[chunk("c1", "Old title", "trust repair after violations")])
            .unwrap();
        idx.index_chunks(&[chunk("c1", "New title", "trust repair after violations")])
            .unwrap();
        let hits = idx.search_bm25("trust", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].title, "New title");
        assert!(hits[0].snippet_html.contains("<b>trust</b>"));
    }

    #[test]
    fn a_query_can_be_limited_to_one_document() {
        // The local API's per-item full-text search: `+doc_id:"…"` keeps only that paper's
        // passages, however many better matches other papers have.
        let idx = FullTextIndex::open_in_ram().unwrap();
        let mut many: Vec<IndexableChunk> = (0..30)
            .map(|i| chunk(&format!("x{i}"), "Trust", "trust trust trust in teams"))
            .collect();
        many.push(chunk("mine", "Other", "a passing remark on trust"));
        idx.index_chunks(&many).unwrap();
        assert!(
            !idx.search_bm25("+trust", 5)
                .unwrap()
                .iter()
                .any(|h| h.doc_id == "doc-mine")
        );
        let hits = idx.search_bm25("+doc_id:\"doc-mine\" +trust", 5).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].doc_id, "doc-mine");
    }

    #[test]
    fn title_matches_outrank_body_matches() {
        let idx = FullTextIndex::open_in_ram().unwrap();
        idx.index_chunks(&[
            chunk("body", "Unrelated heading", "a short note on legitimacy"),
            chunk("title", "Legitimacy", "a short note on something else"),
        ])
        .unwrap();
        let hits = idx.search_bm25("legitimacy", 10).unwrap();
        assert_eq!(hits[0].chunk_id, "title");
        assert_eq!(hits.len(), 2);
    }

    #[test]
    fn only_access_denied_is_retried() {
        let denied = std::io::Error::from(std::io::ErrorKind::PermissionDenied);
        assert!(is_transient_lock(&SearchError::Io(denied)));
        let wrapped =
            tantivy::TantivyError::from(std::io::Error::from(std::io::ErrorKind::PermissionDenied));
        assert!(is_transient_lock(&SearchError::Tantivy(wrapped)));
        let missing = std::io::Error::from(std::io::ErrorKind::NotFound);
        assert!(!is_transient_lock(&SearchError::Io(missing)));
    }

    #[test]
    fn malformed_queries_are_errors_not_panics() {
        let idx = FullTextIndex::open_in_ram().unwrap();
        assert!(idx.search_bm25("title:(unclosed", 5).is_err());
    }

    #[test]
    fn vector_index_handles_empty_and_mismatched_queries() {
        let mut v = CompactVectorIndex::new(3);
        assert!(v.is_empty());
        assert!(v.search(&[1.0, 0.0, 0.0], 5).is_empty());
        v.insert("x", &[1.0, 0.0, 0.0]);
        v.insert("y", &[0.0, 1.0, 0.0]);
        assert_eq!(v.len(), 2);
        assert!(v.search(&[1.0, 0.0], 5).is_empty(), "wrong dimension");
        let hits = v.search(&[2.0, 0.0, 0.0], 1);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].0, "x");
        // Quantised cosine of identical directions stays close to 1.
        assert!((hits[0].1 - 1.0).abs() < 0.01, "{}", hits[0].1);
    }

    #[test]
    fn rrf_rewards_items_found_by_both_rankers() {
        let hit = |id: &str| SearchHit {
            chunk_id: id.into(),
            doc_id: String::new(),
            title: String::new(),
            location: String::new(),
            snippet_html: String::new(),
            score: 0.0,
        };
        let bm25 = vec![hit("a"), hit("b")];
        let dense = vec![("c".to_string(), 0.9), ("b".to_string(), 0.8)];
        let fused = reciprocal_rank_fusion(&bm25, &dense, 60.0);
        assert_eq!(fused[0].0, "b");
        let b = fused[0].1;
        assert!((b - (1.0 / 62.0 + 1.0 / 62.0)).abs() < 1e-6);
        assert_eq!(fused.len(), 3);
    }

    #[test]
    fn sentence_splitting_and_tokens() {
        assert_eq!(
            split_sentences("One here. Two there! Three? tail"),
            vec!["One here.", "Two there!", "Three?", "tail"]
        );
        assert_eq!(tokenize_lower("An FSRS-6 test, ok"), vec!["fsrs", "test"]);
    }

    #[test]
    fn grounded_answers_skip_fragments_and_keep_verbatim_text() {
        let passages = vec![(
            "d".to_string(),
            "page:2".to_string(),
            "Too short. Psychological safety predicts team learning behaviour strongly."
                .to_string(),
        )];
        let ans = grounded_extractive_answer("What predicts team learning?", &passages, 5);
        assert_eq!(ans.len(), 1);
        assert_eq!(
            ans[0].sentence,
            "Psychological safety predicts team learning behaviour strongly."
        );
        assert!(grounded_extractive_answer("anything", &[], 3).is_empty());
    }
}
