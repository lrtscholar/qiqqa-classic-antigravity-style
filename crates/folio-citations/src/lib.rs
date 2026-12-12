//! Native Rust academic reference, BibTeX/BibLaTeX, RIS, CSL 1.0.2 (`hayagriva` + `citationberg`),
//! JabRef-inspired citation-key & integrity linter, and deterministic scholarly web/API extractors
//! (OpenAlex, Crossref, Semantic Scholar, OpenCitations, arXiv, Highwire/Dublin Core/JSON-LD/COinS).

use std::collections::{BTreeMap, HashSet};
use std::sync::LazyLock;

use hayagriva::citationberg::{IndependentStyle, LocaleFile};
use hayagriva::io::from_biblatex_str;
use hayagriva::{BibliographyDriver, BibliographyRequest, CitationItem, CitationRequest, Library};
use regex::Regex;
use serde::{Deserialize, Serialize};
use thiserror::Error;

mod atomic_write;
mod bibtex;
mod csl_case;
mod csl_engine;
mod csl_export;
mod csl_export_bibtex;
mod csl_export_ris;
mod csl_latex;
mod csl_locale_en_us;
mod csl_names;
mod csl_punct;
mod csl_rich_text;
mod csl_sources;
mod csl_style_prep;
mod feed_fetch;
mod interchange;
mod journal_feed;
mod lint;
/// TLS settings for every HTTP agent here. The workspace builds ureq with native-tls only; its
/// default provider (Rustls) is not compiled in and would panic on the first https request.
pub fn native_tls() -> ureq::tls::TlsConfig {
    ureq::tls::TlsConfig::builder()
        .provider(ureq::tls::TlsProvider::NativeTls)
        .build()
}

mod oa_pdf;
mod online;
mod sources;
mod styles;

pub use atomic_write::write_file_atomically;
pub use bibtex::*;
pub use csl_engine::*;
pub use csl_export::*;
pub use csl_export_bibtex::*;
pub use csl_export_ris::*;
pub use csl_latex::{escape_latex, latex_to_plain, latex_to_rich, rich_to_latex, rich_to_plain};
pub use csl_locale_en_us::*;
pub use csl_sources::*;
pub use feed_fetch::*;
pub use interchange::*;
pub use journal_feed::*;
pub use lint::*;
pub use oa_pdf::*;
pub use online::*;
pub use sources::*;
pub use styles::*;

#[derive(Debug, Error)]
pub enum CitationError {
    #[error("biblatex parse error: {0}")]
    Biblatex(String),
    #[error("csl style parse error: {0}")]
    CslStyle(String),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("http fetch error: {0}")]
    Http(String),
}

pub type Result<T> = std::result::Result<T, CitationError>;

/// Normalized scholarly record exchanged across BibTeX/BibLaTeX, RIS, CSL-JSON, HTML, and APIs.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ScholarlyReference {
    pub citekey: String,
    pub entry_type: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<i32>,
    pub venue: String,
    pub volume: Option<String>,
    pub issue: Option<String>,
    pub pages: Option<String>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub url: Option<String>,
    pub abstract_text: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_scholarly_redirects_are_checked_at_every_hop() {
        let doi = "https://doi.org/10.1145/12345";
        for ok in [
            "https://api.crossref.org/v1/works/10.1145/12345/transform",
            "https://data.crossref.org/10.1145/12345",
            "https://api.datacite.org/dois/10.5281/x",
            "/10.1145/12345",
        ] {
            let next = next_open_scholarly_hop(doi, ok).unwrap();
            assert!(next.starts_with("https://"), "{ok} -> {next}");
        }
        assert_eq!(
            next_open_scholarly_hop(doi, "/abc").unwrap(),
            "https://doi.org/abc"
        );
        for bad in [
            "https://dl.acm.org/doi/10.1145/12345",
            "http://api.crossref.org/works/x",
            "http://192.168.1.1/admin",
            "https://127.0.0.1/",
            "https://data.crossref.org:8443/x",
            "https://user@data.crossref.org/x",
            "https://data.crossref.org.evil.example/x",
            "//evil.example/x",
            "relative/path",
            "file:///etc/passwd",
            "",
        ] {
            assert!(next_open_scholarly_hop(doi, bad).is_err(), "{bad}");
        }
        // Negotiation hosts are redirect targets only, never fetched directly.
        assert!(!is_allowed_open_scholarly_url(
            "https://data.crossref.org/x"
        ));
    }

    #[test]
    fn open_scholarly_allowlist_is_strict() {
        assert!(is_allowed_open_scholarly_url(
            "https://api.openalex.org/works?search=x"
        ));
        assert!(is_allowed_open_scholarly_url(
            "https://export.arxiv.org/api/query?search_query=all:x"
        ));
        assert!(is_allowed_open_scholarly_url("https://doi.org/10.1/abc"));
        assert!(is_allowed_open_scholarly_url(
            "https://openlibrary.org/api/books?bibkeys=ISBN:9780262033848&format=json&jscmd=data"
        ));
        assert!(!is_allowed_open_scholarly_url(
            "http://api.openalex.org/works"
        ));
        assert!(!is_allowed_open_scholarly_url(
            "https://evil.example/api.openalex.org"
        ));
        assert!(!is_allowed_open_scholarly_url(
            "https://api.openalex.org.evil.example/works"
        ));
        assert!(!is_allowed_open_scholarly_url(
            "https://user@api.openalex.org/works"
        ));
        assert!(!is_allowed_open_scholarly_url(
            "https://api.openalex.org:8443/works"
        ));
        assert!(fetch_open_scholarly_text("https://example.com/", None).is_err());
    }

    #[test]
    fn bibtex_jabref_ris_html_and_openalex_work() {
        let bib = r#"@article{ye2024fsrs,
            title = {A Stochastic Shortest Path Algorithm for Optimizing Spaced Repetition Scheduling},
            author = {Ye, Jarrett and Su, Jing},
            year = {2024},
            journal = {KDD},
            doi = {10.1145/3534678.3539081}
        }"#;
        let parsed = parse_bibtex_entries(bib).unwrap();
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].year, Some(2024));
        assert!(check_reference_integrity(&parsed[0]).is_empty());

        let mut used = HashSet::new();
        let k1 = generate_jabref_citekey(&parsed[0], &used);
        assert_eq!(k1, "ye2024stochastic");
        used.insert(k1);
        assert_eq!(
            generate_jabref_citekey(&parsed[0], &used),
            "ye2024stochasticb"
        );

        let exported_bib = export_bibtex(&parsed);
        assert!(exported_bib.contains("@article{ye2024fsrs,"));

        let ris = export_ris(&parsed);
        let back = parse_ris(&ris);
        assert_eq!(back[0].title, parsed[0].title);

        let html = r#"<html><head>
            <meta name="citation_title" content="XY-Cut++: Advanced Layout Ordering" />
            <meta name="citation_author" content="Liu, Wei" />
            <meta name="citation_publication_date" content="2025/04/14" />
            <meta name="citation_doi" content="10.48550/arXiv.2504.10258" />
        </head></html>"#;
        let meta = extract_scholarly_meta_from_html(html);
        assert_eq!(meta.title, "XY-Cut++: Advanced Layout Ordering");
        assert_eq!(meta.doi.as_deref(), Some("10.48550/arXiv.2504.10258"));
        assert_eq!(meta.citekey, "liu2025cut");
    }

    #[test]
    fn parses_crossref_semantic_scholar_opencitations_arxiv_browser_and_renders_csl() {
        let cr = serde_json::json!({
            "message": {
                "title": ["Active Learning Reviews"],
                "author": [{"family": "van de Schoot", "given": "Rens"}],
                "issued": {"date-parts": [[2021]]},
                "container-title": ["Nature Machine Intelligence"],
                "DOI": "10.1038/s42256-020-00287-7",
                "reference": [{"DOI": "10.1000/ref1"}]
            }
        });
        let (cr_ref, cr_refs) = parse_crossref_work_json(&cr);
        assert_eq!(cr_ref.year, Some(2021));
        assert_eq!(cr_refs, vec!["10.1000/ref1"]);

        let s2 = serde_json::json!({
            "title": "FSRS Scheduling",
            "authors": [{"name": "Jarrett Ye"}],
            "year": 2022,
            "venue": "KDD",
            "externalIds": {"DOI": "10.1145/3534678.3539081", "ArXiv": "2206.00001"},
            "references": [{"externalIds": {"DOI": "10.1000/wozniak"}}],
            "citations": [{"paperId": "s2-cite-1"}]
        });
        let (s2_ref, refs, cits) = parse_semantic_scholar_json(&s2);
        assert_eq!(s2_ref.arxiv_id.as_deref(), Some("2206.00001"));
        assert_eq!(refs, vec!["10.1000/wozniak"]);
        assert_eq!(cits, vec!["s2-cite-1"]);

        let oc = serde_json::json!([{"citing": "10.1/a", "cited": "10.1/b"}]);
        assert_eq!(
            parse_opencitations_json(&oc),
            vec![("10.1/a".into(), "10.1/b".into())]
        );

        let atom = r#"<feed><entry>
            <id>http://arxiv.org/abs/2504.10258v1</id>
            <published>2025-04-14T12:00:00Z</published>
            <title>XY-Cut++: Layout Ordering</title>
            <summary>Multi-column PDF ordering.</summary>
            <author><name>Wei Liu</name></author>
        </entry></feed>"#;
        let ax = parse_arxiv_atom_xml(atom).unwrap();
        assert_eq!(ax.arxiv_id.as_deref(), Some("2504.10258v1"));
        assert_eq!(ax.year, Some(2025));

        let cap = serde_json::json!({
            "items": [{
                "title": "Browser Captured Paper",
                "creators": [{"firstName": "Ada", "lastName": "Lovelace"}],
                "date": "2025-01-10",
                "DOI": "10.1000/browser.1"
            }]
        });
        let captured = parse_browser_capture_payload(&cap);
        assert_eq!(captured.len(), 1);
        assert_eq!(captured[0].citekey, "lovelace2025browser");

        // End-to-end Hayagriva + Citationberg CSL 1.0.2 rendering with clean-sheet MIT styles!
        let ck = cr_ref.citekey.clone();
        let bib = export_bibtex(&[cr_ref]);
        let (inlines, bib_entries) =
            render_csl_bibliography(&bib, &[ck.as_str()], CLEAN_SHEET_AUTHOR_YEAR_CSL, &[])
                .unwrap();
        assert_eq!(inlines.len(), 1);
        assert!(inlines[0].contains("2021"));
        assert_eq!(bib_entries.len(), 1);
        assert!(bib_entries[0].contains("Active Learning Reviews"));

        let (num_inlines, num_bib) =
            render_csl_bibliography(&bib, &[ck.as_str()], CLEAN_SHEET_NUMERIC_CSL, &[]).unwrap();
        assert_eq!(num_inlines.len(), 1);
        assert!(num_inlines[0].contains('1'));
        assert_eq!(num_bib.len(), 1);
    }

    #[test]
    fn crossref_journal_feed_jats_sanitizer_and_jabref_linter_work() {
        let single_url = build_crossref_feed_url(
            &JournalFeedQuery {
                issns: vec!["2522-5839".into()],
                rows: Some(10),
                ..Default::default()
            },
            true,
        );
        assert!(single_url.starts_with("https://api.crossref.org/journals/2522-5839/works?"));
        // No made-up contact address is sent.
        assert!(!single_url.contains("mailto="));

        let multi_url = build_crossref_feed_url(
            &JournalFeedQuery {
                issns: vec!["2522-5839".into(), "0162-8828".into()],
                query: Some("spaced repetition".into()),
                ..Default::default()
            },
            true,
        );
        assert!(multi_url.starts_with("https://api.crossref.org/works?"));
        assert!(multi_url.contains("issn:2522-5839,issn:0162-8828"));
        assert!(multi_url.contains("sort=relevance"));

        let feed_payload = serde_json::json!({
            "message": {
                "items": [
                    {
                        "DOI": "10.1038/s42256-026-00001-1",
                        "title": ["Issue Information"],
                        "published": {"date-parts": [[2026, 5, 1]]}
                    },
                    {
                        "DOI": "10.1038/s42256-026-00999-2",
                        "title": ["<i>Transformer</i> &amp; FSRS Memory Models"],
                        "author": [{"family": "Curie", "given": "Marie"}],
                        "published-online": {"date-parts": [[2026, 11, 14]]},
                        "container-title": ["Nature Machine Intelligence"],
                        "ISSN": ["2522-5839"],
                        "abstract": "<jats:title>Abstract</jats:title><jats:p>We study <jats:italic>active</jats:italic> recall &amp; retention.</jats:p>",
                        "is-referenced-by-count": 42
                    }
                ]
            }
        });
        let items = parse_crossref_works_feed_json(&feed_payload);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "Transformer & FSRS Memory Models");
        assert_eq!(items[0].published_date, "2026-11-14");
        assert_eq!(
            items[0].abstract_text,
            "We study active recall & retention."
        );
        assert_eq!(items[0].cited_by_count, 42);
        assert_eq!(items[0].citekey, "curie2026transformer");
        assert!(items[0].bibtex.contains("@article{curie2026transformer,"));

        let lint_ref = ScholarlyReference {
            citekey: "ye2025fsrs".into(),
            entry_type: "article".into(),
            title: "Optimizing FSRS &amp; BM25 Retrieval".into(),
            authors: vec!["Ye, Jarrett".into()],
            year: Some(2025),
            venue: "arXiv Preprint".into(),
            pages: Some("101-118".into()),
            doi: Some("https://doi.org/10.1145/12345".into()),
            ..Default::default()
        };
        let issues = lint_scholarly_reference(&lint_ref);
        assert!(
            issues.iter().any(|i| i.code == "doi_url_prefix"
                && i.suggested_fix.as_deref() == Some("10.1145/12345"))
        );
        assert!(
            issues.iter().any(|i| i.code == "single_hyphen_pages"
                && i.suggested_fix.as_deref() == Some("101--118"))
        );
        assert!(issues.iter().any(|i| i.code == "html_in_title"));
        assert!(issues.iter().any(|i| i.code == "unprotected_acronyms"));
        assert!(issues.iter().any(|i| i.code == "preprint_upgrade_check"));
    }

    #[test]
    fn live_http_fetch_parses_crossref_and_arxiv_from_loopback() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let srv = std::thread::spawn(move || {
            for _ in 0..2 {
                let (mut sock, _) = listener.accept().unwrap();
                let mut buf = [0u8; 2048];
                let n = sock.read(&mut buf).unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let (ct, body) = if req.contains("/crossref") {
                    (
                        "application/json",
                        r#"{"message":{"title":["Live Crossref Paper"],"author":[{"given":"Grace","family":"Hopper"}],"published":{"date-parts":[[2024]]},"container-title":["ACM Computing"],"DOI":"10.1000/live.1","reference":[{"DOI":"10.1000/ref.0"}]}}"#,
                    )
                } else {
                    (
                        "application/atom+xml",
                        r#"<feed><entry><id>http://arxiv.org/abs/2504.10258v1</id><published>2025-04-14T00:00:00Z</published><title>XY-Cut++ Live</title><summary>Layout.</summary><author><name>Wei Liu</name></author></entry></feed>"#,
                    )
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: {ct}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                sock.write_all(resp.as_bytes()).unwrap();
            }
        });

        let cr_json = fetch_json_url(&format!("http://{addr}/crossref")).unwrap();
        let (cr_ref, cr_refs) = parse_crossref_work_json(&cr_json);
        assert_eq!(cr_ref.title, "Live Crossref Paper");
        assert_eq!(cr_ref.year, Some(2024));
        assert_eq!(cr_refs, vec!["10.1000/ref.0".to_string()]);

        let ax_xml = fetch_text_url(&format!("http://{addr}/arxiv")).unwrap();
        let ax_ref = parse_arxiv_atom_xml(&ax_xml).unwrap();
        assert_eq!(ax_ref.title, "XY-Cut++ Live");
        assert_eq!(ax_ref.arxiv_id.as_deref(), Some("2504.10258v1"));

        srv.join().unwrap();
    }
}
