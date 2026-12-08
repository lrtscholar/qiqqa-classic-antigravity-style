# Folio Studio — Clean-Sheet Rust Desktop Research, Reading, Active Recall & Writing Studio

**Folio Studio** is a clean-sheet, subscription-free, **non-cloud-AI, CPU-only** desktop rewrite of Classic Qiqqa (`jimmejardine/qiqqa-open-source`) engineered in **Rust** for **Windows (x64)** and **macOS (Apple Silicon & Intel)**, unifying academic library management, PDF & EPUB 2/3 reading, Sioyek split Portals, low-latency stylus vector ink, bidirectional Markdown notes, Brainstorm JSONCanvas 1.0, native FSRS-6 spaced repetition, ASReview-style active-learning systematic screening, Local Citation Network exploration, Kokoro-82M CPU read-aloud, and Typst/CSL publishing into **one unified local data graph** scaled to **10,000–100,000+ documents**.

---

## Architecture & Cargo Workspace (22 Crates + Desktop Shell)

All domain logic lives in a strictly UI-agnostic headless Rust workspace (`crates/folio-*`) with **MIT OR Apache-2.0** license hygiene enforced via [`deny.toml`](deny.toml):

| Layer | Crates | Key Capabilities |
|---|---|---|
| **1. Core Model, Storage & Sync** | `folio-model`, `folio-store`, `folio-sync` | Shared UUIDv7 IDs & `UniversalAnchor`, 15-table WAL SQLite + 4×16-bit SimHash LSH bands + covering keyset pagination, immutable BLAKE3 blob CAS, cloud-folder-safe `ops/ops-<device>.zlog` CRDT op-logs (ops added after v1.1, such as tag removal, go to `ops/opsx-<device>.zlog`, which v1.0/v1.1 builds never read: those peers keep syncing everything else but don't see tag removals or notes/ink moved by a duplicate merge; manual tags added before upgrading carry no sync timestamp, so a removal made on another device still removes them, as before). Extension ops whose paper hasn't synced yet wait (shown in Configuration → Last Sync Status) and are skipped after 20 syncs or 7 days + **live TCP Local LAN P2P sync** (`serve_lan_sync_once` / `sync_with_lan_peer`) |
| **2. Ingestion, PDF, EPUB & Search** | `folio-ingest`, `folio-pdf`, `folio-epub`, `folio-search` | Watch Folders (`path;tag1;tag2`), exact BLAKE3 + SimHash near-dedup, Vanilla References, real PDF (`lopdf`) & EPUB 2/3 (`epubcfi`) ingestion, XY-Cut++ multi-column ordering, deterministic scientific layout classifier, KOReader smart crop, Sioyek Smart Jump & automatic References-section page detection, vector-ink PDF 1.7 writer & offline SVG/RGBA page tile renderer, Tantivy BM25F + quantized I8 vector RRF + 3rd-stage CPU reranker & grounded extractive QA |
| **3. Ink, Notes & Brainstorm** | `folio-ink`, `folio-notes`, `folio-canvas` | Calligraphic pressure/tilt `kurbo` + `perfect-freehand` outlines, touchscreen Pen-Only palm rejection & two-finger pinch-to-zoom, **searchable handwritten ink transcripts & instant retrieval**, delta-quantized `zstd` strokes, `rstar` R-tree hit-testing/lasso, layers, deterministic snap-to-shape, Saber-style smart HSL dark-mode inversion, SVG & vector PDF export, `comrak` + `yrs` CRDT notes with `[[wikilinks]]`/backlinks & KaTeX math, `obsidianmd/jsoncanvas` 1.0 codec |
| **4. Recall, Review, Citations, Office & Output** | `folio-srs`, `folio-citations`, `folio-review`, `folio-graph`, `folio-publish`, `folio-office` | Native `fsrs` v7.0 (zero Burn/GPU), 1-click highlight & SVG **Image Occlusion `.apkg`** + live **AnkiConnect v6** client (`127.0.0.1:8765`), `hayagriva` + `citationberg` CSL 1.0.2 with clean-sheet MIT styles, **live online Crossref/OpenAlex/Semantic Scholar/OpenCitations/arXiv HTTP enrichment** + JabRef citekeys, YAKE AutoTags + Expedition clustering + ASReview ELAS-Ultra SVM screening, `petgraph` PageRank + co-citation + bibliographic coupling + `leiden-rs` communities + manual paper citation linking, Annotation Reports, SpeedRead RSVP, **embedded pure-Rust IronCalc 0.9 Excel spreadsheet engine** (300–500+ Excel formulas, `.xlsx`/`.csv`, Library Evidence Matrix), **pure-Rust rich Word `.docx` OOXML editor engine** with live InCite `[@citekey]` & CSL bibliography formatting, and **embedded pure-Rust Typst v0.15 live SVG & PDF compiler** |
| **5. Local CPU ML, Speech & Importers** | `folio-ml`, `folio-speech`, `folio-import-qiqqa`, `folio-import-zotero` | Verified 2025–2026 MIT/Apache-2.0 CPU Model-Pack catalog (`Potion-Retrieval-32M`, `Potion-Multilingual-128M`, `PP-DocLayoutV4`/`PP-OCRv5`, `LightOnOCR-2-1B`, `Moonshine-Base`, `KittenTTS-Nano`, `Kokoro-82M`, `Whisper-Small`) + SPDX/BLAKE3/LRU RAM governance + **streaming HTTP BLAKE3 downloader/uninstaller** + opt-in `ort` v2 ONNX Runtime bridge + Kokoro non-VNNI FP32 guardrail + pure-Rust **SafeTensors Model2Vec** loader, clean-sheet **MIT English G2P phonemizer** + 24 kHz offline WAV prosody synthesis + audio-synced ink sessions, complete **Classic Qiqqa importer** & **legacy Word `.docx` InCite `MERGEFIELD` migrator**, safe read-only `zotero.sqlite` + storage importer |
| **6. Facade, CLI, Extension & Desktop Shell** | `folio-app`, `apps/cli`, `apps/desktop`, `extensions/browser-capture` | `StudioEngine` coordinator + auto-spawned background Browser Capture (`127.0.0.1:23119`, per-install token) & Watch Folder daemons, `folio-cli`, Manifest V3 Browser Extension, and **Tauri v2 + TypeScript desktop studio** featuring **Split Studio** (Single, Halves L\|R & T/B, 3-Pane, Quarters 2×2 with mouse/touch drag-to-resize dividers, Same-Document References Split, embedded Word `.docx` & IronCalc `.xlsx` panes, and **multi-monitor Pop-Out OS windows** for any pane), global **Touch & Stylus Mode**, PDF.js + Reflowable EPUB CFI + Sioyek Portals, CodeMirror 6 + KaTeX, `perfect-freehand` + live `MediaRecorder` lecture capture, FSRS-6, ASReview ELAS, interactive Citation Map + 1-click citing, embedded Typst v0.15, and `.github/workflows/release.yml` Windows `.msi`/`.exe` & macOS `.dmg` installer builds |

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

### 3. CLI Research, Enrichment, Typst Publishing, Migration & Sync Workflows
```bash
# Live online DOI / arXiv enrichment (Crossref -> OpenAlex -> Semantic Scholar / arXiv + citation edges)
folio-cli --studio ./my-studio enrich 10.1145/3534678.3539081

# Compile a Typst manuscript in-process (pure-Rust Typst v0.15 + live library.bib) to a real PDF
folio-cli --studio ./my-studio compile-typst paper.typ paper.pdf

# Download & BLAKE3-verify an optional MIT/Apache-2.0 CPU Model Pack
folio-cli --studio ./my-studio download-model kokoro-82m-cpu https://example.org/kokoro.onnx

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
folio-cli --studio ./my-studio lan-serve --bind 0.0.0.0:24242
```

### 4. Build Desktop Shell & Release Installers (Windows x64 & macOS Apple Silicon / Intel)
```bash
# Frontend assets (PDF.js + Reflowable EPUB CFI + CodeMirror 6 + KaTeX + perfect-freehand)
cd apps/desktop
npm ci
npm run typecheck
npm run build

# Native Tauri v2 desktop installers (.msi/.exe on Windows x64, .dmg/.app on macOS arm64 & Intel)
cargo tauri build
```
Automated cross-platform installers are also built via [`.github/workflows/release.yml`](.github/workflows/release.yml) on `v*` tags or manual `workflow_dispatch`.

---

## Browser Build

`cd apps/desktop && npm run build:web` writes a static, relative-path build to `apps/desktop/dist-web/` that runs from any web server (or `npx vite preview --outDir dist-web`).

- **Your library stays in the browser.** Imported PDFs and references are kept in this browser's IndexedDB (records load at start-up, PDFs when opened), across reloads and open tabs. Sample papers are never stored. Export a unified vault backup to move a library.
- **Installable and offline.** A web manifest and a small service worker let Chrome/Edge install it as an app, open PDFs from the operating system, and start without a connection. The worker caches only this site's own files.
- **Save while browsing.** Configuration (Shift+F1), section 5, offers a *Save to Folio* bookmarklet: on an article page it hands the citation tags to Folio, which asks before saving. The desktop app's extension (`extensions/browser-capture/`) also downloads the PDF with your own login.
- **Reference details from Crossref and OpenAlex.** *Find* in a record's Properties (or the command palette) looks the record up by its DOI, a DOI printed in its PDF, or a scored title match, and shows every proposed field with its source before anything changes. *Fill in missing details* does the same for many records, filling only empty fields of near-certain matches. An optional contact email (Crossref's polite pool, Unpaywall) and a free OpenAlex key live in Open Discovery's settings.
- Desktop-only features (watch folders, the local connector, LAN sync, native OCR) say so in place instead of failing silently.

## License Hygiene
Core workspace crates are dual-licensed under **MIT OR Apache-2.0** and audited against [`deny.toml`](deny.toml):
- Zero GPL/AGPL/LGPL/Non-Commercial/CC-BY-SA crate or npm dependencies (`mupdf-sys`, `espeak-rs`, and `hayagriva/archive` CC-BY-SA styles are explicitly excluded; clean-sheet MIT CSL 1.0.2 XML styles and MIT G2P phonemization are embedded directly).
- Shipped npm packages are checked by `npm run check:licenses` (CI fails on anything outside MIT, Apache-2.0, ISC, BSD, 0BSD, Zlib, CC0 or Unlicense).
- The one exception is the Tauri desktop shell, which includes five unmodified MPL-2.0 crates that Tauri depends on; see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
- Copyleft academic tools (Zotero, Anki, Xournal++, Rnote, Saber, Sioyek, KOReader, JabRef, Logseq) are integrated strictly via open format interoperability or clean-sheet Rust re-implementation.

