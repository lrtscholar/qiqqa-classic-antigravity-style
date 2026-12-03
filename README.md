# Folio Studio — Clean-Sheet Rust Desktop Research, Reading, Active Recall & Writing Studio

**Folio Studio** is a clean-sheet, subscription-free, **non-cloud-AI, CPU-only** desktop rewrite of Classic Qiqqa (`jimmejardine/qiqqa-open-source`) engineered in **Rust** for **Windows (x64)** and **macOS (Apple Silicon & Intel)**, unifying academic library management, PDF & EPUB 2/3 reading, Sioyek split Portals, low-latency stylus vector ink, bidirectional Markdown notes, Brainstorm JSONCanvas 1.0, native FSRS v7 spaced repetition, ASReview-style active-learning systematic screening, Local Citation Network exploration, Kokoro-82M CPU read-aloud, and Typst/CSL publishing into **one unified local data graph** scaled to **10,000–100,000+ documents**.

---

## Architecture & Cargo Workspace (21 Crates + Desktop Shell)

All domain logic lives in a strictly UI-agnostic headless Rust workspace (`crates/folio-*`) with **MIT OR Apache-2.0** license hygiene enforced via [`deny.toml`](deny.toml):

| Layer | Crates | Key Capabilities |
|---|---|---|
| **1. Core Model, Storage & Sync** | `folio-model`, `folio-store`, `folio-sync` | Shared UUIDv7 IDs & `UniversalAnchor`, 15-table WAL SQLite + 4×16-bit SimHash LSH bands + covering keyset pagination, immutable BLAKE3 blob CAS, cloud-folder-safe `ops/ops-<device>.zlog` CRDT op-logs + **live TCP Local LAN P2P sync** (`serve_lan_sync_once` / `sync_with_lan_peer`) |
| **2. Ingestion, PDF, EPUB & Search** | `folio-ingest`, `folio-pdf`, `folio-epub`, `folio-search` | Watch Folders (`path;tag1;tag2`), exact BLAKE3 + SimHash near-dedup, Vanilla References, real PDF (`lopdf`) & EPUB 2/3 (`epubcfi`) ingestion, XY-Cut++ multi-column ordering, deterministic scientific layout classifier, KOReader smart crop, Sioyek Smart Jump, vector-ink PDF 1.7 writer & offline SVG/RGBA page tile renderer, Tantivy BM25F + quantized I8 vector RRF + 3rd-stage CPU reranker & grounded extractive QA |
| **3. Ink, Notes & Brainstorm** | `folio-ink`, `folio-notes`, `folio-canvas` | Calligraphic pressure/tilt `kurbo` + `perfect-freehand` outlines, delta-quantized `zstd` strokes, `rstar` R-tree hit-testing/lasso, layers, deterministic snap-to-shape, Saber-style smart HSL dark-mode inversion, SVG & vector PDF export, `comrak` + `yrs` CRDT notes with `[[wikilinks]]`/backlinks & KaTeX math, `obsidianmd/jsoncanvas` 1.0 codec |
| **4. Recall, Review, Citations & Output** | `folio-srs`, `folio-citations`, `folio-review`, `folio-graph`, `folio-publish` | Native `fsrs` v7.0 (zero Burn/GPU), 1-click highlight & SVG **Image Occlusion `.apkg`** + live **AnkiConnect v6** client (`127.0.0.1:8765`), `hayagriva` + `citationberg` CSL 1.0.2 with clean-sheet MIT styles, Crossref/OpenAlex/Semantic Scholar/OpenCitations/arXiv parsers + JabRef citekeys, YAKE AutoTags + Expedition clustering + ASReview ELAS-Ultra SVM screening, `petgraph` PageRank + co-citation + bibliographic coupling + `leiden-rs` communities, Annotation Reports, SpeedRead RSVP, **Typst / Pandoc / LaTeX / OOXML Word `.docx` InCite** |
| **5. Local CPU ML, Speech & Importers** | `folio-ml`, `folio-speech`, `folio-import-qiqqa`, `folio-import-zotero` | Verified CPU Model-Pack SPDX/BLAKE3/LRU RAM governance + disk health diagnostics + Kokoro non-VNNI FP32 guardrail + pure-Rust **SafeTensors Model2Vec** loader + Whisper/OCR CPU dispatch planners, clean-sheet **MIT English G2P phonemizer** + 24 kHz PCM WAV encoder + audio-synced ink sessions, complete **Classic Qiqqa importer** (12 audited legacy quirks, binary WPF ISF stroke decoder, MS-NRBF `.brain` → JSONCanvas 1.0, and **legacy Word `.docx` InCite `MERGEFIELD` migrator**), safe read-only `zotero.sqlite` + storage importer |
| **6. Facade, CLI, Extension & Desktop Shell** | `folio-app`, `apps/cli`, `apps/desktop`, `extensions/browser-capture` | `StudioEngine` coordinator + localhost HTTP browser capture server (`127.0.0.1:23119`), `folio-cli` (`init`, `ingest`, `import-qiqqa`, `import-zotero`, `search`, `ask`, `report`, `sync`, `lan-serve`, `lan-sync`, `connector`, `format-docx`, `migrate-docx`, `models`, `qiqqa-compat`, `bench`), Manifest V3 Browser Extension, and **Tauri v2 + TypeScript desktop studio** (CodeMirror 6 + KaTeX + `perfect-freehand` + multi-tab reader + writing margin + `studio-pdf://` protocol + multi-monitor Portals) |

---

## Quick Start & Verification

### 1. Run Rust Tests, Lints & Classic Qiqqa Parity Gates
```bash
cargo fmt --all -- --check
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
bash oracles/qiqqa-parity/verify_parity.sh
```

### 2. Run Real 100,000-Document & 10,000-Stroke Benchmark Suite
```bash
cargo run --release -p folio-cli -- bench --docs 100000 --tantivy-docs 10000 --strokes 10000 --elas-docs 2000
```

### 3. CLI Research, Migration, Sync & Publishing Workflows
```bash
# Migrate a Classic Qiqqa library (Qiqqa.library, Intranet Issue #145, .brain, binary WPF ISF, OCR WordList v3, Qiqqa.pwds)
folio-cli --studio ./my-studio import-qiqqa /path/to/QiqqaLibrary

# Migrate legacy Classic Qiqqa Word .docx InCite MERGEFIELD clusters into portable [@citekey] citations
folio-cli --studio ./my-studio migrate-docx paper_old.docx paper_migrated.docx

# Format inline [@citekey] citations & append clean-sheet CSL bibliography inside a Word .docx
folio-cli --studio ./my-studio format-docx draft.docx formatted.docx --citekey ye2022stochastic

# Migrate a local Zotero library (read-only zotero.sqlite + storage/ PDF & EPUB attachments)
folio-cli --studio ./my-studio import-zotero /path/to/Zotero

# Grounded extractive QA over your local library (zero cloud LLMs)
folio-cli --studio ./my-studio ask "How does FSRS update memory stability?"

# Inspect local CPU ISA profile, Kokoro FP32/INT8 guardrail & offline Model Pack BLAKE3 status
folio-cli --studio ./my-studio models

# Start local browser capture connector (for extensions/browser-capture/) or LAN P2P sync peer
folio-cli --studio ./my-studio connector --bind 127.0.0.1:23119
folio-cli --studio ./my-studio lan-serve --bind 0.0.0.0:23120
```

### 4. Build Desktop Shell (Windows x64 & macOS Apple Silicon / Intel)
```bash
# Frontend assets (CodeMirror 6 + KaTeX + perfect-freehand)
cd apps/desktop
npm ci
npm run typecheck
npm run build

# Native Tauri v2 desktop bundle (run on Windows x64 or macOS host with Tauri CLI v2)
cargo tauri build
```

---

## License Hygiene
Core workspace crates are dual-licensed under **MIT OR Apache-2.0** and audited against [`deny.toml`](deny.toml):
- Zero GPL/AGPL/LGPL/Non-Commercial/CC-BY-SA crate or npm dependencies (`mupdf-sys`, `espeak-rs`, and `hayagriva/archive` CC-BY-SA styles are explicitly excluded; clean-sheet MIT CSL 1.0.2 XML styles and MIT G2P phonemization are embedded directly).
- Copyleft academic tools (Zotero, Anki, Xournal++, Rnote, Saber, Sioyek, KOReader, JabRef, Logseq) are integrated strictly via open format interoperability or clean-sheet Rust re-implementation.

