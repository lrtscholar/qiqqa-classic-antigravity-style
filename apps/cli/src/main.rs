//! `folio-cli` — Headless CLI, Classic Qiqqa Parity Harness (`qiqqa-compat`),
//! and Real 100,000-Document / 10,000-Stroke Benchmark Suite (`bench`).

use std::fs;
use std::path::PathBuf;
use std::time::Instant;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use folio_app::StudioEngine;
use folio_import_qiqqa::{
    clean_qiqqa_bibtex, convert_qiqqa_brain_to_jsoncanvas, decrypt_qiqqa_reversible,
    encrypt_qiqqa_reversible, parse_incite_mergefield, parse_qiqqa_highlights,
    parse_qiqqa_wordlist_v3, qiqqa_sha1_x1,
};
use folio_ingest::compute_text_simhash;
use folio_ink::{IndexedStroke, PageInkIndex, compute_bbox, encode_points_zstd};
use folio_model::{
    DocKind, Document, InkPoint, LibraryQuery, SortDir, SortField, SrsCard, WatchFolderSpec,
    new_id, now_ms,
};
use folio_review::{ScreeningModel, SparseTfIdfCorpus, rank_active_learning_pool};
use folio_search::{FullTextIndex, IndexableChunk};
use folio_srs::{ReviewRating, SrsScheduler};
use folio_store::StudioStore;

mod mcp;

#[derive(Parser)]
#[command(
    name = "folio-cli",
    version,
    about = "Folio Studio — Clean-Sheet Rust Research, Reading, Active Recall & Writing Studio CLI"
)]
struct Cli {
    /// Path to portable Folio Studio data directory.
    #[arg(long, default_value = "./folio-data")]
    studio: PathBuf,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Initialize a portable Folio Studio directory and print environment/CPU profile.
    Init {
        #[arg(long, default_value = "Research Library")]
        title: String,
    },
    /// Ingest a PDF/EPUB file or scan a folder recursively.
    Ingest {
        path: PathBuf,
        #[arg(long)]
        tag: Vec<String>,
    },
    /// Import a Classic Qiqqa library directory (Qiqqa.library or Intranet Qiqqa.LibraryMetadata.s3db).
    ImportQiqqa { qiqqa_dir: PathBuf },
    /// Import a local Zotero directory (zotero.sqlite + storage/).
    ImportZotero { zotero_dir: PathBuf },
    /// Run hybrid BM25F + dense vector search across the library.
    Search {
        query: String,
        #[arg(long, default_value_t = 10)]
        limit: usize,
    },
    /// Generate a Markdown Annotation Report for all documents in the default library.
    Report {
        #[arg(long, default_value = "Annotation Report")]
        title: String,
    },
    /// Replay cloud-folder-safe CRDT op-logs from synced devices.
    Sync,
    /// Ask a research question using 3-stage BM25F + Vector RRF + Rerank grounded extractive QA.
    Ask {
        question: String,
        #[arg(long, default_value_t = 5)]
        excerpts: usize,
    },
    /// Run the local Zotero Connector / Folio Browser Extension HTTP server (default 127.0.0.1:23119).
    Connector {
        #[arg(long, default_value = "127.0.0.1:23119")]
        bind: String,
    },
    /// Run an MCP (Model Context Protocol) server on stdin/stdout for Claude and other MCP
    /// clients. It uses the running app's local API; see docs/zotero/MCP.md.
    Mcp {
        /// Local API token (default: FOLIO_TOKEN, else the app's local_api.json). Not the
        /// browser connector's token.
        #[arg(long)]
        token: Option<String>,
        /// The app's data folder, to read the token from (default: the platform's app data folder).
        #[arg(long)]
        data_dir: Option<PathBuf>,
        /// Address of the app's connector server.
        #[arg(long, default_value = "127.0.0.1:23119")]
        addr: String,
    },
    /// Listen for one incoming Local LAN P2P sync peer over TCP.
    LanServe {
        #[arg(long, default_value = "0.0.0.0:24242")]
        bind: String,
    },
    /// Pull missing op-logs from a Local LAN P2P sync peer over TCP.
    LanSync {
        peer: String,
        /// Pairing code printed by `lan-serve` on the other device.
        #[arg(long)]
        code: String,
    },
    /// Process inline `[@citekey]` markers & append a Hayagriva CSL bibliography in a `.docx` file.
    FormatDocx {
        input: PathBuf,
        output: PathBuf,
        #[arg(long)]
        citekey: Vec<String>,
        #[arg(long)]
        numeric: bool,
    },
    /// Migrate a legacy Classic Qiqqa InCite `.docx` (MERGEFIELD clusters) into portable `[@citekey]` markers.
    MigrateDocx { input: PathBuf, output: PathBuf },
    /// Live online scholarly metadata enrichment (Crossref / OpenAlex / Semantic Scholar / arXiv) by DOI or arXiv ID.
    Enrich { identifier: String },
    /// Compile a Typst manuscript in-process (pure Rust Typst v0.15 + live `library.bib`) to a real PDF file.
    CompileTypst { input: PathBuf, output_pdf: PathBuf },
    /// Download and BLAKE3-verify a curated MIT/Apache-2.0 CPU Model Pack into `<studio>/models/`.
    DownloadModel { pack_id: String, url: String },
    /// Import a BibTeX (`.bib`) or RIS (`.ris`) bibliography file into the default library.
    ImportBib { file: PathBuf },
    /// Export the default library bibliography as BibTeX (default) or RIS (`--format ris`).
    ExportBib {
        #[arg(long, default_value = "bibtex")]
        format: String,
    },
    /// Audit exact-DOI and 64-bit SimHash near-duplicate clusters in the default library.
    Duplicates,
    /// Run Expedition c-TF-IDF topic clustering and YAKE AutoTags extraction on the default library.
    Expedition {
        #[arg(long, default_value_t = 4)]
        themes: usize,
        #[arg(long)]
        persist: bool,
    },
    /// Inspect local CPU hardware ISA profile & offline Model Pack integrity/license status.
    Models,
    /// Deterministic Classic Qiqqa parity subcommands (compatible with `rust-anything` / `trycmd`).
    QiqqaCompat {
        #[command(subcommand)]
        op: CompatOp,
    },
    /// Execute real 100,000-document SQLite, SimHash LSH, Tantivy, 10k-stroke Ink R-tree,
    /// FSRS v7, and ASReview ELAS CPU benchmarks!
    Bench {
        /// Number of synthetic academic documents to insert & benchmark.
        #[arg(long, default_value_t = 100_000)]
        docs: usize,
        /// Number of documents to index into Tantivy BM25F.
        #[arg(long, default_value_t = 10_000)]
        tantivy_docs: usize,
        /// Number of stylus ink strokes on one page to index & hit-test in rstar R-tree.
        #[arg(long, default_value_t = 10_000)]
        strokes: usize,
        /// Number of documents in the ASReview ELAS active-learning pool.
        #[arg(long, default_value_t = 2_000)]
        elas_docs: usize,
    },
}

#[derive(Subcommand)]
enum CompatOp {
    /// Compute exact Classic Qiqqa X1 SHA-1 fingerprint for a file or UTF-8 text.
    Fingerprint {
        #[arg(long)]
        text: Option<String>,
        #[arg(long)]
        file: Option<PathBuf>,
    },
    /// Encrypt or decrypt Classic Qiqqa `Qiqqa.pwds` 3-digit decimal AES-256-CBC values.
    Pwd {
        #[arg(long)]
        encrypt: Option<String>,
        #[arg(long)]
        decrypt: Option<String>,
    },
    /// Convert a Classic Qiqqa `.brain` file to `obsidianmd/jsoncanvas` 1.0 JSON on stdout.
    BrainToCanvas { file: PathBuf },
    /// Parse a Classic Qiqqa OCR `WordList` v3 text file and print clean JSON words.
    ParseWordlist { file: PathBuf },
    /// Parse a Classic Qiqqa `highlights` JSON/proto file (dropping zero-area tombstones).
    ParseHighlights { file: PathBuf },
    /// Parse a Classic Qiqqa InCite Word `MERGEFIELD` cluster string.
    ParseMergefield { field: String },
    /// Strip Classic Qiqqa `BibTeXActionComments` directives from a BibTeX string.
    CleanBibtex { text: String },
}

fn main() -> Result<()> {
    let cli = Cli::parse();
    match cli.command {
        Commands::Init { title } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let libs = engine.store().list_libraries()?;
            if libs.is_empty() {
                engine.create_library(title, "Initialized via folio-cli")?;
            }
            let overview = engine.overview()?;
            println!("{}", serde_json::to_string_pretty(&overview)?);
        }
        Commands::Ingest { path, tag } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            if path.is_dir() {
                let spec = WatchFolderSpec {
                    path: path.display().to_string(),
                    auto_tags: tag,
                    recursive: true,
                };
                let outcomes = engine.scan_watch_folder(&lib.id, &spec)?;
                println!("{}", serde_json::to_string_pretty(&outcomes)?);
            } else {
                let bytes =
                    fs::read(&path).with_context(|| format!("reading {}", path.display()))?;
                let fname = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("doc.pdf");
                let outcome = engine.ingest_document_bytes(&lib.id, fname, &bytes, &tag)?;
                println!("{}", serde_json::to_string_pretty(&outcome)?);
            }
        }
        Commands::ImportQiqqa { qiqqa_dir } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let rep = engine.import_qiqqa(&qiqqa_dir, &lib.id)?;
            println!("{}", serde_json::to_string_pretty(&rep)?);
        }
        Commands::ImportZotero { zotero_dir } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let rep = engine.import_zotero(&zotero_dir, &lib.id, None)?;
            println!("{}", serde_json::to_string_pretty(&rep)?);
        }
        Commands::Search { query, limit } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let hits = engine.search_hybrid(&lib.id, &query, limit)?;
            println!("{}", serde_json::to_string_pretty(&hits)?);
        }
        Commands::Report { title } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let page = engine.query_library(&LibraryQuery {
                library_id: lib.id,
                limit: 500,
                ..Default::default()
            })?;
            let ids: Vec<String> = page.rows.into_iter().map(|r| r.id).collect();
            let (_entries, md) = engine.generate_annotation_report(&title, &ids)?;
            println!("{md}");
        }
        Commands::Sync => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let rep = engine.sync_replay_ops()?;
            println!("{}", serde_json::to_string_pretty(&rep)?);
        }
        Commands::Ask { question, excerpts } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let (hits, answers) =
                engine.search_and_answer_grounded(&lib.id, &question, excerpts)?;
            println!(
                "{}",
                serde_json::to_string_pretty(&serde_json::json!({
                    "question": question,
                    "hits": hits,
                    "grounded_excerpts": answers
                }))?
            );
        }
        Commands::Connector { bind } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let listener = std::net::TcpListener::bind(&bind)?;
            let settings = folio_app::connector::ConnectorSettings::load_or_create(&cli.studio)?;
            eprintln!(
                "Folio Studio browser connector listening on http://{bind}. Connector token: {} (paste it into the extension)",
                settings.token
            );
            loop {
                if let Ok(res) = folio_app::connector::serve_browser_connector_once(
                    &listener,
                    &settings,
                    &mut engine,
                    &lib.id,
                ) && res.saved > 0
                {
                    println!("{}", serde_json::to_string_pretty(&res)?);
                }
            }
        }
        Commands::Mcp {
            token,
            data_dir,
            addr,
        } => {
            let addr: std::net::SocketAddr = addr
                .parse()
                .with_context(|| format!("{addr} is not an address such as 127.0.0.1:23119"))?;
            anyhow::ensure!(
                addr.ip().is_loopback(),
                "the MCP server only talks to Folio Studio on this computer (127.0.0.1)"
            );
            let token = mcp::resolve_token(token, data_dir).map_err(anyhow::Error::msg)?;
            let api = mcp::HttpLocalApi { addr, token };
            let stdin = std::io::stdin();
            mcp::serve(&api, stdin.lock(), std::io::stdout())?;
        }
        Commands::LanServe { bind } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let listener = std::net::TcpListener::bind(&bind)?;
            let code = folio_app::new_pairing_code();
            eprintln!(
                "Folio Studio LAN sync peer listening on {bind}. Pairing code: {code} (traffic is encrypted end to end once paired)"
            );
            let peer_id = engine.serve_lan_sync_once(&listener, &lib.id, &code)?;
            println!("{}", serde_json::json!({"synced_peer": peer_id}));
        }
        Commands::LanSync { peer, code } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let addr: std::net::SocketAddr = peer.parse().context("parsing peer ip:port")?;
            let summary = engine.sync_with_lan_peer(addr, &lib.id, &code, &[])?;
            println!("{}", serde_json::to_string_pretty(&summary)?);
        }
        Commands::FormatDocx {
            input,
            output,
            citekey,
            numeric,
        } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let raw = fs::read(&input)?;
            let (out_bytes, count) =
                engine.format_docx_with_csl(&lib.id, &raw, &citekey, numeric)?;
            fs::write(&output, out_bytes)?;
            println!(
                "{}",
                serde_json::json!({"output": output.display().to_string(), "citations_formatted": count})
            );
        }
        Commands::MigrateDocx { input, output } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let raw = fs::read(&input)?;
            let (out_bytes, report) = engine.migrate_qiqqa_docx(&lib.id, &raw)?;
            fs::write(&output, out_bytes)?;
            println!("{}", serde_json::to_string_pretty(&report)?);
        }
        Commands::Enrich { identifier } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let doc = engine.enrich_document_by_identifier(&lib.id, None, &identifier)?;
            println!("{}", serde_json::to_string_pretty(&doc)?);
        }
        Commands::CompileTypst { input, output_pdf } => {
            use base64::Engine as _;
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let src = fs::read_to_string(&input)
                .with_context(|| format!("reading Typst source {}", input.display()))?;
            let compiled = engine.compile_typst_for_library(&lib.id, &src)?;
            let pdf_bytes = base64::engine::general_purpose::STANDARD
                .decode(&compiled.pdf_base64)
                .context("decoding compiled Typst PDF bytes")?;
            fs::write(&output_pdf, &pdf_bytes)?;
            println!(
                "{}",
                serde_json::to_string_pretty(&serde_json::json!({
                    "output_pdf": output_pdf.display().to_string(),
                    "page_count": compiled.page_count,
                    "pdf_bytes": pdf_bytes.len(),
                    "warnings": compiled.warnings,
                }))?
            );
        }
        Commands::DownloadModel { pack_id, url } => {
            let engine = StudioEngine::open(&cli.studio)?;
            let receipt = engine.download_model_pack_by_id(&pack_id, &url)?;
            println!("{}", serde_json::to_string_pretty(&receipt)?);
        }
        Commands::ImportBib { file } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let raw = fs::read_to_string(&file)
                .with_context(|| format!("reading bibliography {}", file.display()))?;
            let filename = file
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("import.bib");
            let imported = engine.import_bibliography_text(&lib.id, filename, &raw)?;
            println!(
                "{}",
                serde_json::to_string_pretty(&serde_json::json!({
                    "imported_count": imported.len(),
                    "citekeys": imported.iter().map(|d| d.citekey.as_deref().unwrap_or("")).collect::<Vec<_>>(),
                }))?
            );
        }
        Commands::ExportBib { format } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let out = if format.eq_ignore_ascii_case("ris") {
                engine.export_library_ris(&lib.id)?
            } else {
                engine.export_library_bibtex(&lib.id)?
            };
            println!("{out}");
        }
        Commands::Duplicates => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let clusters = engine.find_duplicate_clusters(&lib.id)?;
            println!("{}", serde_json::to_string_pretty(&clusters)?);
        }
        Commands::Expedition { themes, persist } => {
            let mut engine = StudioEngine::open(&cli.studio)?;
            let lib = engine.ensure_default_library()?;
            let view = engine.run_expedition_and_autotags(&lib.id, &[], &[], themes, persist)?;
            println!("{}", serde_json::to_string_pretty(&view)?);
        }
        Commands::Models => {
            let engine = StudioEngine::open(&cli.studio)?;
            let overview = engine.overview()?;
            let packs = engine.diagnose_model_packs();
            let kokoro_precision = engine.recommended_kokoro_precision();
            println!(
                "{}",
                serde_json::to_string_pretty(&serde_json::json!({
                    "cpu_profile": overview.cpu,
                    "kokoro_precision": kokoro_precision,
                    "packs": packs,
                }))?
            );
        }
        Commands::QiqqaCompat { op } => run_qiqqa_compat(op)?,
        Commands::Bench {
            docs,
            tantivy_docs,
            strokes,
            elas_docs,
        } => run_benchmarks(docs, tantivy_docs, strokes, elas_docs)?,
    }
    Ok(())
}

fn run_qiqqa_compat(op: CompatOp) -> Result<()> {
    match op {
        CompatOp::Fingerprint { text, file } => {
            let bytes = if let Some(f) = file {
                fs::read(f)?
            } else {
                text.unwrap_or_default().into_bytes()
            };
            println!("{}", qiqqa_sha1_x1(&bytes));
        }
        CompatOp::Pwd { encrypt, decrypt } => {
            if let Some(pt) = encrypt {
                println!("{}", encrypt_qiqqa_reversible(&pt)?);
            } else if let Some(ct) = decrypt {
                println!("{}", decrypt_qiqqa_reversible(&ct)?);
            }
        }
        CompatOp::BrainToCanvas { file } => {
            let bytes = fs::read(file)?;
            let conv = convert_qiqqa_brain_to_jsoncanvas(&bytes)?;
            println!("{}", serde_json::to_string_pretty(&conv)?);
        }
        CompatOp::ParseWordlist { file } => {
            let raw = fs::read_to_string(file)?;
            let words = parse_qiqqa_wordlist_v3(&raw);
            println!("{}", serde_json::to_string_pretty(&words)?);
        }
        CompatOp::ParseHighlights { file } => {
            let bytes = fs::read(file)?;
            let hls = parse_qiqqa_highlights(&bytes);
            println!("{}", serde_json::to_string_pretty(&hls)?);
        }
        CompatOp::ParseMergefield { field } => {
            let parsed = parse_incite_mergefield(&field);
            println!("{}", serde_json::to_string_pretty(&parsed)?);
        }
        CompatOp::CleanBibtex { text } => {
            println!("{}", clean_qiqqa_bibtex(&text));
        }
    }
    Ok(())
}

fn run_benchmarks(
    num_docs: usize,
    tantivy_docs: usize,
    num_strokes: usize,
    elas_docs: usize,
) -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let lib_id = "bench-lib";

    // 1. SQLite WAL bulk insert of `num_docs` PDF/EPUB documents (default 100,000)
    let topics = [
        "Spaced Repetition",
        "Active Learning Systematic Review",
        "Citation Graph Centrality",
        "Vector Ink Calligraphy",
        "Multi-Column PDF Layout",
        "EPUB Reflowable Anchoring",
        "Local Hybrid BM25 Retrieval",
        "Typst Academic Typesetting",
    ];
    let stages = ["Unread", "Skimmed", "Read", "Reviewed", "Cited"];
    let venues = [
        "NeurIPS", "ACL", "CHI", "SIGIR", "Nature", "PLOS ONE", "arXiv",
    ];

    let mut store = StudioStore::open(tmp.path().join("bench.sqlite"))?;
    let mut docs = Vec::with_capacity(num_docs);
    let base_ts = now_ms();
    for i in 0..num_docs {
        let topic = topics[i % topics.len()];
        let title = format!("{topic} Methodological Benchmark Study #{i}");
        let mut doc = Document::new_minimal(
            lib_id,
            if i % 4 == 0 {
                DocKind::EpubReflow
            } else {
                DocKind::Pdf
            },
            title.clone(),
        );
        doc.id = format!("{:012}", i);
        doc.authors_display = format!("Researcher {}, Coauthor {}", i % 500, i % 97);
        doc.year = Some(1995 + (i % 32) as i32);
        doc.venue = venues[i % venues.len()].to_string();
        doc.reading_stage = stages[i % stages.len()].to_string();
        doc.rating = (i % 6) as u8;
        doc.page_or_spine_cnt = 8 + (i % 42) as u32;
        doc.added_at_ms = base_ts - (i as i64) * 1000;
        doc.simhash64 = Some(compute_text_simhash(&title, &doc.venue));
        docs.push(doc);
    }

    let t0 = Instant::now();
    store.bulk_upsert_documents(&docs)?;
    let sqlite_insert_ms = t0.elapsed().as_secs_f64() * 1000.0;

    // 2. Keyset pagination latency over 100,000 rows (page 1 & deep cursor jump)
    let t1 = Instant::now();
    let p1 = store.query_documents_keyset(&LibraryQuery {
        library_id: lib_id.into(),
        sort_field: Some(SortField::AddedAt),
        sort_dir: Some(SortDir::Desc),
        limit: 100,
        ..Default::default()
    })?;
    let keyset_p1_ms = t1.elapsed().as_secs_f64() * 1000.0;

    let t1b = Instant::now();
    let _p2 = store.query_documents_keyset(&LibraryQuery {
        library_id: lib_id.into(),
        sort_field: Some(SortField::AddedAt),
        sort_dir: Some(SortDir::Desc),
        after_sort_value: p1.next_sort_value.clone(),
        after_id: p1.next_id.clone(),
        limit: 100,
        ..Default::default()
    })?;
    let keyset_next_ms = t1b.elapsed().as_secs_f64() * 1000.0;

    // 3. Pivot 2D intersection matrix over 100,000 docs
    let t_piv = Instant::now();
    let pivot = store.pivot_counts(lib_id, "reading_stage", "doc_kind")?;
    let pivot_ms = t_piv.elapsed().as_secs_f64() * 1000.0;

    // 4. O(1) SimHash 4x16-bit LSH band near-duplicate lookup over 100,000 docs
    let target_sim = docs[num_docs / 2].simhash64.unwrap();
    let t_lsh = Instant::now();
    let near_dups = store.find_simhash_near_duplicates(lib_id, target_sim, 3, None)?;
    let simhash_lsh_ms = t_lsh.elapsed().as_secs_f64() * 1000.0;

    // 5. Tantivy BM25F indexing + query latency
    let fts = FullTextIndex::open_or_create(tmp.path().join("tantivy"))?;
    let chunks: Vec<IndexableChunk> = docs
        .iter()
        .take(tantivy_docs)
        .map(|d| IndexableChunk {
            chunk_id: format!("{}:0", d.id),
            doc_id: d.id.clone(),
            library_id: lib_id.into(),
            doc_kind: d.doc_kind.as_str().into(),
            title: d.title.clone(),
            authors: d.authors_display.clone(),
            tags: String::new(),
            notes: String::new(),
            body: format!(
                "{} published at {} exploring offline academic workflows, FSRS spaced repetition, and deterministic ranking.",
                d.title, d.venue
            ),
            location: "page:1".into(),
            year: d.year.unwrap_or(0) as i64,
        })
        .collect();
    let t_ft_idx = Instant::now();
    fts.index_chunks(&chunks)?;
    let tantivy_index_ms = t_ft_idx.elapsed().as_secs_f64() * 1000.0;

    let t_ft_q = Instant::now();
    let hits = fts.search_bm25("spaced repetition deterministic ranking", 20)?;
    let tantivy_query_ms = t_ft_q.elapsed().as_secs_f64() * 1000.0;

    // 6. Vector Ink: 10,000 strokes delta-zstd compression + rstar R-tree viewport & eraser hit-test
    let mut indexed_strokes = Vec::with_capacity(num_strokes);
    let mut total_raw_bytes = 0usize;
    let mut total_zstd_bytes = 0usize;
    let t_ink_build = Instant::now();
    for s in 0..num_strokes {
        let bx = (s % 100) as f32 * 10.0;
        let by = (s / 100) as f32 * 10.0;
        let pts: Vec<InkPoint> = (0..12)
            .map(|k| InkPoint {
                x: bx + k as f32 * 0.7,
                y: by + (k as f32 * 0.3).sin() * 2.0,
                pressure: 0.4 + (k as f32) * 0.04,
                tilt_x: 12.0,
                tilt_y: -8.0,
                dt_ms: k * 8,
            })
            .collect();
        total_raw_bytes += pts.len() * std::mem::size_of::<InkPoint>();
        let z = encode_points_zstd(&pts)?;
        total_zstd_bytes += z.len();
        let bbox = compute_bbox(&pts, 2.0);
        indexed_strokes.push(IndexedStroke {
            id: format!("s{s}"),
            layer_id: "default".into(),
            bbox,
            points: pts,
            audio_offset_ms: None,
        });
    }
    let ink_index = PageInkIndex::bulk_load(indexed_strokes);
    let ink_build_ms = t_ink_build.elapsed().as_secs_f64() * 1000.0;

    let t_ink_q = Instant::now();
    let visible = ink_index.query_viewport(100.0, 100.0, 260.0, 260.0);
    let hit = ink_index.hit_test_eraser(152.0, 150.5, 4.0);
    let ink_query_us = t_ink_q.elapsed().as_secs_f64() * 1_000_000.0;

    // 7. FSRS v7 scheduling throughput (10,000 card reviews)
    let sched = SrsScheduler::default();
    let mut card = SrsCard {
        id: new_id(),
        deck_id: "d".into(),
        source_anchor_id: None,
        card_kind: folio_model::CardKind::Basic,
        front_md: "Q".into(),
        back_md: "A".into(),
        occlusion_json: None,
        state: 0,
        stability: 0.0,
        difficulty: 0.0,
        due_at_ms: base_ts,
        last_review_ms: None,
        reps: 0,
        lapses: 0,
        suspended: false,
        anki_guid: None,
        deleted_hlc: None,
    };
    let t_fsrs = Instant::now();
    for step in 0..10_000 {
        let (updated, _log) =
            sched.review_card(&card, ReviewRating::Good, 2000, base_ts + step * 86_400_000)?;
        if step == 0 {
            card = updated;
        }
    }
    let fsrs_10k_ms = t_fsrs.elapsed().as_secs_f64() * 1000.0;

    // 8. ASReview ELAS-Ultra TF-IDF + Linear SVM active-learning re-ranking
    let pool_texts: Vec<String> = docs
        .iter()
        .take(elas_docs)
        .map(|d| format!("{} {}", d.title, d.venue))
        .collect();
    let t_elas_fit = Instant::now();
    let corpus = SparseTfIdfCorpus::build(&pool_texts, true, 8_000);
    let elas_fit_ms = t_elas_fit.elapsed().as_secs_f64() * 1000.0;

    let t_elas_rank = Instant::now();
    let mut labels = vec![0i8; pool_texts.len()];
    for idx in [0usize, 8, 16] {
        if idx < labels.len() {
            labels[idx] = 1;
        }
    }
    for idx in [1usize, 2, 3, 4] {
        if idx < labels.len() {
            labels[idx] = -1;
        }
    }
    let ranked =
        rank_active_learning_pool(&corpus, &labels, ScreeningModel::ElasUltraLinearSvm, 0, 50);
    let elas_rank_ms = t_elas_rank.elapsed().as_secs_f64() * 1000.0;

    let report = serde_json::json!({
        "config": {
            "sqlite_docs": num_docs,
            "tantivy_docs": tantivy_docs,
            "ink_strokes": num_strokes,
            "elas_pool_docs": elas_docs,
        },
        "sqlite_wal": {
            "bulk_insert_ms": round2(sqlite_insert_ms),
            "docs_per_sec": round2(num_docs as f64 / (sqlite_insert_ms / 1000.0)),
            "keyset_page1_ms": round2(keyset_p1_ms),
            "keyset_next_page_ms": round2(keyset_next_ms),
            "pivot_2d_ms": round2(pivot_ms),
            "pivot_cells": pivot.len(),
            "simhash_lsh_lookup_ms": round2(simhash_lsh_ms),
            "simhash_candidates_found": near_dups.len(),
        },
        "tantivy_bm25f": {
            "index_ms": round2(tantivy_index_ms),
            "query_ms": round2(tantivy_query_ms),
            "hits_returned": hits.len(),
        },
        "vector_ink_rstar": {
            "encode_and_bulk_load_ms": round2(ink_build_ms),
            "viewport_plus_eraser_query_us": round2(ink_query_us),
            "viewport_visible_strokes": visible.len(),
            "eraser_hits": hit.len(),
            "compression_ratio": round2(total_raw_bytes as f64 / total_zstd_bytes.max(1) as f64),
        },
        "fsrs_v7": {
            "reviews_10k_ms": round2(fsrs_10k_ms),
            "reviews_per_sec": round2(10_000.0 / (fsrs_10k_ms / 1000.0)),
        },
        "asreview_elas_ultra": {
            "tfidf_fit_ms": round2(elas_fit_ms),
            "svm_rerank_ms": round2(elas_rank_ms),
            "unscreened_ranked": ranked.ranked_unlabeled.len(),
        }
    });
    println!("{}", serde_json::to_string_pretty(&report)?);
    Ok(())
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}
