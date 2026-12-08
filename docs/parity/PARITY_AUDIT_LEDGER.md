# Folio Studio v2.0 — Parity Audit Ledger

Living matrix for the v2.0 parity mission. Each row compares Folio Studio against the named
benchmark apps (from their public manuals/UIs). Status: `MISSING | PARTIAL | PARITY | SURPASSED`.
Judge: `PENDING | PASS | FAIL`. Paths are relative to `apps/desktop/src/` unless noted.

Baseline audit: wave 0 (2026-12-08), read-only code inventory of `release/v2.0` @ 654ea26.
A row moves to PASS only after an independent judge pass reads the code and a Playwright run
exercises it in the rendered UI.

## Cross-cutting blockers

| # | Finding | Domains | Status | Judge |
|---|---|---|---|---|
| X1 | `src-tauri/tauri.conf.json` CSP `connect-src` allows only `api.crossref.org`; OpenAlex, Semantic Scholar, arXiv, PubMed, Unpaywall, doi.org fetches fail in the desktop app (`open_discovery.ts:70-108`) | 2, 4, 5 | MISSING | FAIL |
| X2 | Tauri v2 native drag-drop is on by default, so HTML5 file drop (`main_native.ts:310`) likely never fires in the desktop app | 2 | PARTIAL | FAIL |
| X3 | Two parallel stores: legacy Notes/Brainstorm/SRS vs knowledge suites (vault/Anki) | 7, 8 | MISSING | FAIL |
| X4 | Fabricated data paths: meta-analysis "Import Vault papers" invents yi/sei (`office_prisma.ts:486-503`); canned comment/R&R text (`office_writer.ts:219,362`); seeded demo notes/DBs/cards on fresh profiles (`knowledge_seed_*.ts`) | 7, 9, 10 | MISSING | FAIL |
| X5 | Overstated labels: hashed "EmbeddingGemma" vectors, fact-checker confidence formula, JSON ".apkg", "Weekly" digest, fake auto margin crop (scale ×1.14) | 3, 4, 6, 8 | PARTIAL | FAIL |

## Domain 1 — Scholarly Clipboard Manager & Batch Excerpt Collector (NEW)
Benchmarks: Ditto, CopyQ, Paste (macOS), Raycast Clipboard History, LiquidText excerpts, Zotero Quick Copy.

| Capability | Benchmark | Status | Evidence | Judge |
|---|---|---|---|---|
| Capture stack (reader, EPUB, metadata, equations, tables, AI answers, notes, citations) | Ditto/CopyQ history | MISSING | Reader copy is native, no provenance (Domain 3 audit) | PENDING |
| Explicit "Add to Clipboard Stack" `Ctrl+Shift+C` | CopyQ "add to tab" | MISSING | — | PENDING |
| Collection Mode toggle | Paste "paste stack" | MISSING | — | PENDING |
| Multi-select (Select All / by Paper / by Tag / Shift+Click range) | Ditto multi-select | MISSING | — | PENDING |
| Drag reorder | Paste pinboards | MISSING | — | PENDING |
| Paste-all → system clipboard | Ditto "paste multiple" | MISSING | — | PENDING |
| Paste-all → Notes / Obsidian vault (cursor or new LitNote) | LiquidText export | MISSING | — | PENDING |
| Paste-all → Writer / Word | Zotero Quick Copy | MISSING | — | PENDING |
| Paste-all → Notion row memo | — | MISSING | — | PENDING |
| Paste-all → Calc rows / Anki cloze | — | MISSING | — | PENDING |
| Provenance fields (docId, citekey, authors, year, page, color, type, tags, pinned, createdAt) | LiquidText excerpt links | MISSING | — | PENDING |
| Formatters: plain joined, bulleted w/ citations, MD blockquote + Obsidian link, numbered outline, TSV/MD evidence table, APA/IEEE/Chicago quotes | Zotero Quick Copy formats | MISSING | — | PENDING |
| `Ctrl+Shift+V` floating picker + dockable pane | Raycast / Paste | MISSING | — | PENDING |
| Search/filter by paper/type/tag | Ditto search | MISSING | — | PENDING |
| FIFO paste queue | Paste "paste stack" / CopyQ | MISSING | — | PENDING |
| Pin, inline edit, merge, dedupe toggle, undo clear | Ditto/CopyQ | MISSING | — | PENDING |
| Drag clip onto Canvas/Notes/Writer | Paste drag-out | MISSING | — | PENDING |
| Click-to-jump to source PDF page | LiquidText excerpt jump | MISSING | — | PENDING |
| Vault backup/restore coverage | — | MISSING | — | PENDING |

## Domain 2 — Reference manager, catalog & ingestion
Benchmarks: Classic Qiqqa, Zotero 7, JabRef, EndNote 21, Mendeley, Bookends, ReadCube Papers.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Watch folders | PARITY | `src-tauri/src/lib.rs:226-240`, `settings.ts:233-251` | scans active library only | PENDING |
| Drop PDF/EPUB | PARTIAL | `main_native.ts:191` | X2 | FAIL |
| Import BibTeX / RIS | PARTIAL | `main_actions.ts:150` | picker only, not drop | FAIL |
| Import CSL-JSON | PARTIAL | `library_pro.ts:272` | paste only | FAIL |
| Import NBIB / EndNote XML | MISSING | — | parsers | FAIL |
| DOI/ISBN/PMID/arXiv lookup + side-by-side diff merge | PARTIAL | `main_actions.ts:202` | ISBN/PMID, diff merge, no window.prompt | FAIL |
| Custom columns + density | MISSING | — | column picker | FAIL |
| Smart Collections | PARTIAL | `library_pro.ts:26` | facet state, rename/edit | FAIL |
| Boolean facet explorer | PARITY | `qiqqa_library_filters.ts:34` | cross-facet OR | PENDING |
| Nested tags `A::B::C` + tree | MISSING | — | tree + filter | FAIL |
| Drag paper onto tag/collection | MISSING | — | dragstart on rows | FAIL |
| Duplicate merge preserving annotations/citekeys | PARTIAL | `qiqqa_duplicates.ts:10` | merge op | FAIL |
| Citekey pattern language | PARTIAL | `library_pro.ts:52` | `[auth][year][shorttitle]` patterns | FAIL |
| PDF rename patterns | MISSING | — | | FAIL |
| Custom BibTeX fields | PARITY | `qiqqa_doc_metadata_html.ts:103` | | PENDING |
| Inline metadata edit | PARITY | `qiqqa_doc_metadata_panel.ts:168` | | PENDING |
| Hover metadata popup | PARITY | `qiqqa_library.ts:507` | | PENDING |
| Keyboard J/K, Space preview, Del, Ctrl+A batch edit | PARTIAL | `qiqqa_library.ts:569-600` | J/K, Space, Del, batch dialog | FAIL |

## Domain 3 — Reader, annotator, ink, OCR, split workspace
Benchmarks: LiquidText, MarginNote 4, Sioyek, Acrobat Pro, PDF-XChange, Okular, Skim, KOReader, GoodNotes/Notability.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Calibrated PDF.js selection highlight | PARITY | `qiqqa_reader_tools.ts:14` | must not regress | PENDING |
| 12 colors + hex + eraser | PARITY | `qiqqa_widgets_core.ts:34`, `qiqqa_reader_tools.ts:130,135` | | PENDING |
| Drag-to-highlight | PARITY | `qiqqa_reader_interactions.ts:134` | | PENDING |
| Resizable translucent box notes | PARITY | `qiqqa_reader_boxes.ts:96-105,251` | | PENDING |
| Underline / strikethrough / callout | MISSING | — | 3 tools | FAIL |
| Area snapshot | PARITY | `qiqqa_reader_boxes.ts:14` | | PENDING |
| Equation crop | MISSING | — | crop → LaTeX/clip | FAIL |
| 1/2/4-Up continuous | PARITY | `qiqqa_reader_layout.ts:77-79` | | PENDING |
| Book spread (cover offset) | PARTIAL | `qiqqa_reader_menus.ts:294` | odd/even offset | FAIL |
| Fit Width / Fit Page | PARITY | `qiqqa_reader_keyboard.ts:77-84` | | PENDING |
| Auto margin crop | PARTIAL | `pdf_reader.ts:175` (×1.14 only) | real detection | FAIL |
| Hover reference portals | MISSING | — | Sioyek core feature | FAIL |
| Smart jump on in-text ref | PARTIAL | `main_doc_detail.ts:31-41` | click-to-jump | FAIL |
| Same-PDF split, 2/3/4 quadrants, tear-off | PARITY | `split_workspace.ts:89-116,316` | | PENDING |
| Named split presets | MISSING | — | save/load | FAIL |
| Synced scroll | MISSING | — | | FAIL |
| Pressure ink, palm rejection, shape snap | PARITY | `ink.ts:30,241`, `main_ink_view.ts:568` | | PENDING |
| Lasso → copy/OCR/note | PARTIAL | `main_ink_view.ts:190` | actions | FAIL |
| Cross-library ink search | PARTIAL | `main_ink_view.ts:255` | single library | FAIL |
| Offline OCR | PARITY | `pdf_reader.ts:273-310` | | PENDING |
| Ctrl+F with match list | PARITY | `qiqqa_reader_search.ts:87` | | PENDING |
| TTS follow-along highlight | PARTIAL | `main_actions.ts:417-452` | word highlight; reads page text | FAIL |
| Copy with provenance | PARTIAL | native copy | doc id/page (Domain 1) | FAIL |

## Domain 4 — Journal pool & discovery radar
Benchmarks: BrowZine, ResearchRabbit, Semantic Scholar Feeds, Google Scholar Alerts, OpenAlex, Dimensions.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| <1 ms zero-network pool filter | PARITY | `journal_pool_filter.ts:19` | keep | PENDING |
| Harvest OpenAlex / S2 / arXiv / PubMed / Unpaywall into pool | PARTIAL | `open_discovery.ts:74-100` (search only); X1 | harvester + CSP | FAIL |
| Triage hotkeys J/K S I X C + dismissed state | MISSING | — | | FAIL |
| Author watchlist | PARITY | `journal_alerts.ts:588-617` | | PENDING |
| Keyword watchlist alerts / new badge | PARTIAL | `journal_alerts.ts:676` | new-since-sync | FAIL |
| OA PDF 1-click fetch into library | PARTIAL | `open_discovery.ts:194` | download+attach | FAIL |
| Relevance vs library | PARITY | `journal_pool_filter.ts:57,113` | | PENDING |
| Saved filter views (full state) | PARTIAL | `journal_alerts.ts:260-283` | | FAIL |
| 7-day digest MD/BibTeX | PARTIAL | `journal_pool_export.ts:62` | true 7-day window | FAIL |

## Domain 5 — 3D shelf, topic islands, citation galaxy
Benchmarks: Classic Qiqqa, Litmaps, Connected Papers, ResearchRabbit, VOSviewer, CiteSpace, Inciteful, Scite.ai.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Cover-flow, bookshelf, tabletop piles, Z-tunnel, flip card | PARITY | `shelf3d_shelf.ts:60-715` | pile seeding arbitrary | PENDING |
| Topic islands, contours, zoom/pan | PARITY | `shelf3d_landscape.ts:254-623` | | PENDING |
| Timeline replay | PARITY | `galaxy_view.ts:619-645` | | PENDING |
| 5 network modes on real references | PARTIAL | `galaxy_engine.ts:108-170` (text-match guesses) | reference data (OpenAlex referenced_works) | FAIL |
| Intent badges supporting/contrasting/mentioning | PARTIAL | `galaxy_view.ts:350` (manual) | mentioning + classification | FAIL |
| PageRank / betweenness / shortest path | PARITY | `galaxy_engine.ts:254,300,406` | | PENDING |
| Multi-seed snowballing (refs + citations) | PARTIAL | `galaxy_engine.ts:469` (keyword search) | walk graph | FAIL |
| Legend, label de-overlap | PARITY | `galaxy_view_timeline.ts:171,243` | | PENDING |
| SVG/GEXF/GraphML/Pajek/JSON | PARITY | `galaxy_view.ts:653-685` | | PENDING |
| True 2× PNG | PARTIAL | `galaxy_view.ts:74` | scale | FAIL |

## Domain 6 — Local semantic search & offline copilot
Benchmarks: Elicit, Consensus, NotebookLM, SciSpace, Perplexity Academic, Khoj, AnythingLLM.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Matryoshka 128–768d | PARTIAL | `cpu_lab_embed.ts:268-372` (hashed) | label honestly or real model | FAIL |
| BM25F + RRF + MMR | PARITY | `cpu_lab_search.ts:343-411` | | PENDING |
| Ollama/llama.cpp streaming | PARTIAL | `cpu_lab_model.ts:79` (`stream:false`) | streaming | FAIL |
| Grounded Q&A jump + span highlight | PARTIAL | `cpu_lab_wire_tools.ts:48-73` | highlight span | FAIL |
| Tri-stance fact-checker | PARTIAL | `cpu_lab_copilot.ts:110-215` | honest confidence | FAIL |
| Gap/RQ radar, Reviewer #2, related-work, glossary, missing refs | PARITY | `cpu_lab_*` | heuristic, labelled | PENDING |
| 7-slot brief push (matrix/Obsidian/Notion/clipboard) | PARTIAL | `cpu_lab_wire_tools.ts:387-465` | Notion, vault, Clipboard Manager | FAIL |
| Prompt templates | MISSING | — | | FAIL |
| Custom extraction columns auto-fill | PARTIAL | `synthesis_matrix.ts:240` | | FAIL |

## Domain 7 — Obsidian vault, Dataview, Canvas, Notion databases
Benchmarks: Obsidian (+Dataview, Canvas, Excalidraw), Logseq, Roam, Heptabase, Notion, Airtable, AFFiNE.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Legacy Notes/Brainstorm unified with vault | MISSING | `main_notes_views.ts:53-206` | X3 | FAIL |
| Folder scheme, slash cmds, wikilinks, @citekey, transclusion, callouts, KaTeX, backlinks | PARITY | `knowledge_markdown.ts`, `knowledge_obsidian_wiring.ts` | | PENDING |
| Block refs `((block))` | MISSING | — | | FAIL |
| Frontmatter property editor | PARTIAL | `knowledge_obsidian_wiring.ts:263` | typed grid | FAIL |
| Force graph local/global | PARITY | `knowledge_graph_model.ts:140` | static layout | PENDING |
| JSON Canvas drag from Library/Clipboard | PARTIAL | `knowledge_obsidian_canvas.ts:134,240` | drop targets | FAIL |
| Pre-built DBs incl. IRB | PARTIAL | `knowledge_seed_notion.ts` | IRB template; templates not seeded rows | FAIL |
| Relations between DBs + rollups | MISSING | `knowledge_notion.ts:108` | | FAIL |
| Formula engine, table aggregations, views, side-peek, CSV/MD/JSON | PARITY | `knowledge_db_engine.ts`, `knowledge_notion_views.ts` | | PENDING |
| Kanban WIP limits enforced | PARTIAL | `knowledge_notion_views.ts:104` | | FAIL |

## Domain 8 — Anki & FSRS-6 studio
Benchmarks: Anki Desktop (FSRS-6 + Image Occlusion Enhanced), RemNote, SuperMemo, Readwise.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Legacy SRS unified | MISSING | `main_study_views.ts` vs `knowledge_anki*` | X3 | FAIL |
| Decks, Basic/Reversed/Cloze, leeches, filtered decks, heatmap, forecast, TSV | PARITY | `knowledge_anki_*` | | PENDING |
| Type-in-answer | MISSING | — | | FAIL |
| Occlusion from PDF snapshot | PARTIAL | `knowledge_anki_creator.ts:157` | snapshot hand-off | FAIL |
| FSRS-6 21 weights + retention slider | PARTIAL | `fsrs6_core.ts:12-40` | optimizer optional | PENDING |
| Ctrl+Z undo | PARTIAL | `knowledge_anki_study.ts:51` | binding | FAIL |
| Real .apkg | PARTIAL | `knowledge_anki_io.ts:115` (JSON) | SQLite apkg via folio-srs | FAIL |
| AnkiConnect two-way | PARTIAL | `knowledge_anki_io.ts:228` | pull | FAIL |

## Domain 9 — Writer Pro, Calc, Impress
Benchmarks: LibreOffice Writer/Calc/Impress, Word + EndNote CWYW, Overleaf, Typst, Scrivener, Google Docs.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| 7 journal templates, phrasebank, cluster picker, KaTeX, diagnostics, anonymization, R&R | PARITY | `office_writer_core.ts`, `submission_desk_core.ts:242` | SMJ template | PENDING |
| Chapter binder / outline | MISSING | — | | FAIL |
| Live track changes | PARTIAL | `office_writer.ts:170-205` | keystroke-level | FAIL |
| Margin comments (no canned text) | PARTIAL | `office_writer.ts:219` | X4 | FAIL |
| CSL styles | PARTIAL | `office_types.ts:17` | label honestly / .csl | PENDING |
| Writer .docx | PARTIAL | `office_writer.ts:239` (HTML .doc) | real docx | FAIL |
| Calc 16 functions, heatmaps, pivot booktabs, 5 charts, OLS CI, 2× PNG | PARITY | `office_calc_engine.ts:223-307`, `office_calc.ts` | | PENDING |
| Calc .xlsx | PARTIAL | IronCalc pane only | | FAIL |
| Impress generators, layouts, bib slide, notes, timer, HTML, poster | PARITY | `office_impress.ts` | | PENDING |
| Figures from Calc/meta-analysis into Impress | PARTIAL | `office_impress.ts:110-118` | 1-click | FAIL |

## Domain 10 — Systematic review, meta-analysis, qualitative coding, integrity
Benchmarks: Covidence, Rayyan, ASReview, RevMan, metafor/JASP, StatCheck, NVivo/ATLAS.ti.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Screening Include/Exclude/Maybe + reasons + keys + PRISMA sync | PARTIAL | `main_study_views.ts:705-748` | Maybe, reasons, keys, sync | FAIL |
| PRISMA 2020 SVG, PICO/SPIDER/CIMO, κ/PABAK, RoB 2 | PARITY | `office_prisma*.ts`, `office_meta.ts:360` | | PENDING |
| DL random + fixed, forest, contour funnel, Egger, leave-one-out | PARITY | `office_meta.ts:70-125`, `office_prisma.ts:377-583` | | PENDING |
| Subgroup analysis (Q-between) | MISSING | `office_meta.ts:22` | | FAIL |
| Import from Synthesis Matrix (no invented values) | MISSING | `office_prisma.ts:486-503` | X4 | FAIL |
| GRIM, StatCheck, power curve, ES converter | PARITY | `office_meta.ts:193-449` | | PENDING |
| Gioia matrix linked to highlights | PARTIAL | `office_prisma.ts:707-825` | links | FAIL |

## Domain 11 — Home, cross-suite unification, themes, customization
Benchmarks: Linear, Raycast, VS Code, Looseleaf, Classic Qiqqa, Freedom/Forest.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Event bus, vault covers all `folio_*` keys, code-splitting | PARITY | `research_bus.ts:120`, `studio_vault_core.ts:73` | label 7 keys | PENDING |
| Toolbar modes, pinner, shortcut presets + conflicts, named layouts, floating sidebars | PARITY | `ui_customization*.ts`, `keymap_core.ts:79-221` | | PENDING |
| 40 palettes with AA/AAA contrast | PARITY | `theme_palettes.ts`, `a11y_contrast.ts` | verify new modules | PENDING |
| Home cards drag reorder + resize | PARTIAL | `qiqqa_start_hub.ts:90-118` | drag, sizes | FAIL |
| Distraction Parking Lot | MISSING | `focus_productivity.ts:12` (never rendered) | | FAIL |
| 365-day heatmap | PARTIAL | `qiqqa_start_hub_cards.ts:432` (22/38 weeks) | | FAIL |
| To-dos synced with Notion Kanban | PARTIAL | `qiqqa_start_hub.ts:332` | sync | FAIL |
| Pomodoro, soundscapes, quotes, cover-flow, next-read, Alt+N, Ctrl+K | PARITY | `focus_soundscape.ts:7`, `keymap_core.ts:57-61` | | PENDING |

## Judge rounds

| Round | Date | Scope | Result |
|---|---|---|---|
| 0 | 2026-12-08 | Baseline inventory (4 read-only auditors) | 0/11 domains pass; blockers listed above |

## Work split (parallel threads, PRs into `release/v2.0`)

| Lane | Rows owned |
|---|---|
| A — Library | Domain 2 + X2 |
| B — Reader | Domain 3 (keep calibrated selection, Fit Width, 1/2/4-Up intact) |
| C — Discovery | Domains 4, 5 + X1 |
| D — Knowledge | Domains 7, 8 + X3 + seeded demo data |
| E — Office & review | Domains 9, 10 + fabricated yi/sei and canned text |
| Parity thread | Domain 1 (Clipboard Manager), Domain 6, Domain 11, persona rounds, judge, ledger merges |
