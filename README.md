# Folio Studio — Clean-Sheet Rust Desktop Research, Reading, Active Recall & Writing Studio

**Folio Studio** is a clean-sheet, subscription-free, **non-cloud-AI, CPU-only** desktop rewrite of Classic Qiqqa (`jimmejardine/qiqqa-open-source`) engineered in **Rust** for **Windows (x64)** and **macOS (Apple Silicon & Intel)**, unifying academic library management, PDF & EPUB 2/3 reading, Sioyek split Portals, low-latency stylus vector ink, bidirectional Markdown notes, Brainstorm JSONCanvas 1.0, native FSRS v7 spaced repetition, ASReview-style active-learning systematic screening, Local Citation Network exploration, Kokoro-82M CPU read-aloud, and Typst/CSL publishing into **one unified local data graph** scaled to **10,000–100,000+ documents**.

---

## Architecture & Cargo Workspace (21 Crates + Desktop Shell)

All domain logic lives in a strictly UI-agnostic headless Rust workspace (`crates/folio-*`) with **MIT OR Apache-2.0** license hygiene enforced via [`deny.toml`](deny.toml):

| Layer | Crates | Key Capabilities |
|---|---|---|
| **1. Core Model, Storage & Sync** | `folio-model`, `folio-store`, `folio-sync` | Shared UUIDv7 IDs & `UniversalAnchor`, 15-table WAL SQLite + 4×16-bit SimHash LSH bands + covering keyset pagination, immutable BLAKE3 blob CAS, cloud-folder-safe `ops/ops-<device>.zlog` CRDT op-logs + LAN P2P wire framing |
| **2. Ingestion, PDF, EPUB & Search** | `folio-ingest`, `folio-pdf`, `folio-epub`, `folio-search` | Watch Folders (`path;tag1;tag2`), exact BLAKE3 + SimHash near-dedup, Vanilla References, XY-Cut++ multi-column reading order, KOReader smart crop, Sioyek Smart Jump, EPUB 2/3 CFI + W3C `TextQuoteSelector`, Tantivy BM25F + quantized I8 vector RRF hybrid search & grounded extractive QA |
| **3. Ink, Notes & Brainstorm** | `folio-ink`, `folio-notes`, `folio-canvas` | Calligraphic pressure/tilt `kurbo` outlines, delta-quantized `zstd` strokes, `rstar` R-tree hit-testing/lasso, deterministic snap-to-shape, Saber-style smart HSL dark-mode inversion, SVG export, `comrak` + `yrs` CRDT notes with `[[wikilinks]]`/backlinks, `obsidianmd/jsoncanvas` 1.0 codec |
| **4. Recall, Review, Citations & Output** | `folio-srs`, `folio-citations`, `folio-review`, `folio-graph`, `folio-publish` | Native `fsrs` v7.0 (zero Burn/GPU), 1-click highlight & image-occlusion cards, Anki `.apkg` + AnkiConnect, `hayagriva` + `citationberg` CSL 1.0.2 + JabRef citekeys/linting + RIS/BibTeX/OpenAlex, YAKE AutoTags + Expedition clustering + ASReview ELAS-Ultra SVM screening, `petgraph` PageRank + co-citation + bibliographic coupling + `leiden-rs` communities, Annotation Reports, SpeedRead RSVP, Typst manuscripts & InCite Word clusters |
| **5. Local CPU ML, Speech & Importers** | `folio-ml`, `folio-speech`, `folio-import-qiqqa`, `folio-import-zotero` | Verified CPU Model-Pack SPDX/BLAKE3/LRU RAM governance + Kokoro non-VNNI INT8 guardrail + pure-Rust static embeddings, Kokoro word-timed read-aloud + audio-synced ink sessions, complete Classic Qiqqa importer (12 audited legacy quirks + pure-Rust MS-NRBF `.brain` -> JSONCanvas 1.0), safe read-only `zotero.sqlite` + storage importer |
| **6. Facade, CLI & Desktop Shell** | `folio-app`, `apps/cli`, `apps/desktop` | `StudioEngine` coordinator + P0–P4 priority scheduler, `folio-cli` (`init`, `ingest`, `import-qiqqa`, `import-zotero`, `search`, `report`, `sync`, `qiqqa-compat`, `bench`), and Tauri v2 + TypeScript desktop studio with multi-window Portals & `studio-pdf://` protocol |

---

## Quick Start & Verification

### 1. Run Rust Tests, Lints & Classic Qiqqa Parity Gates
```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
bash oracles/qiqqa-parity/verify_parity.sh
```

### 2. Run Real 100,000-Document & 10,000-Stroke Benchmark Suite
```bash
cargo run --release -p folio-cli -- bench --docs 100000 --tantivy-docs 10000 --strokes 10000 --elas-docs 2000
```

### 3. Migrate a Classic Qiqqa or Zotero Library via CLI
```bash
# Classic Qiqqa (supports Qiqqa.library, Intranet Issue #145, .brain, ISF inks, OCR WordList v3, Qiqqa.pwds)
cargo run --release -p folio-cli -- --studio ./my-studio import-qiqqa /path/to/QiqqaLibrary

# Zotero (read-only zotero.sqlite + storage/ PDF & EPUB attachments)
cargo run --release -p folio-cli -- --studio ./my-studio import-zotero /path/to/Zotero
```

### 4. Build Desktop Shell (Windows x64 & macOS Apple Silicon / Intel)
```bash
# Frontend assets
cd apps/desktop
npm install
npm run build

# Native Tauri v2 desktop bundle (run on Windows x64 or macOS host with Tauri CLI v2)
cargo tauri build
```

---

## License Hygiene
Core workspace crates are dual-licensed under **MIT OR Apache-2.0** and audited against `deny.toml`:
- Zero GPL/AGPL/Non-Commercial crate dependencies (`mupdf-sys`, `espeak-rs`, and `hayagriva/archive` CC-BY-SA styles are explicitly excluded).
- Copyleft academic tools (Zotero, Anki, Xournal++, Rnote, Saber, Sioyek, KOReader, JabRef, Logseq) are integrated strictly via open format interoperability or clean-sheet Rust re-implementation.
