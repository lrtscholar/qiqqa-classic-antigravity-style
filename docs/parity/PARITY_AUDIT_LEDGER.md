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
| X1 | Desktop CSP `connect-src` blocked OpenAlex, Semantic Scholar, arXiv, PubMed, Unpaywall and doi.org | 2, 4, 5 | PARITY: every scholarly call goes through `scholarly_fetch.ts` (desktop proxy `fetch_open_scholarly_text`); `connect-src` lists no outside host; `scholarly_fetch_route.test.ts` | PASS (PR 21 @6184a33, round 6) |
| X2 | Tauri native drag-drop swallowed HTML5 file drops | 2 | FIXED (`dragDropEnabled: false`, pop-out windows too) | PASS (PR 28) |
| X3 | Two parallel stores: legacy Notes/Brainstorm/SRS vs knowledge suites | 7, 8 | FIXED (one store; legacy rows adopted once) | PASS (PR 27) |
| X4 | Fabricated data: invented yi/sei, canned comment/R&R text, seeded demo notes/DBs/cards | 7, 9, 10 | FIXED (empty templates, sample purge by fingerprint, no invented values) | PASS (PRs 24, 27) |
| X5 | Overstated labels: hashed "EmbeddingGemma" vectors, confidence formula, JSON ".apkg", "Weekly" digest, fake margin crop | 3, 4, 6, 8 | FIXED (honest labels, real .apkg, real crop, true 7-day digest) | PASS (PRs 21, 26, 27, 29) |

## Domain 1 — Scholarly Clipboard Manager & Batch Excerpt Collector (NEW)
Benchmarks: Ditto, CopyQ, Paste (macOS), Raycast Clipboard History, LiquidText excerpts, Zotero Quick Copy.

Wave 1 (branch `claude/project-thread-pxt5cz`): `clip_stack_core.ts` (pure, unit-tested), `clip_stack_store.ts`,
`clip_stack_list.ts`, `clip_stack_view.ts`, `clip_stack_picker.ts`, `main_clip_stack.ts`, `knowledge_clip_targets.ts`,
`office_clip_target.ts`, `styles/clip_stack.css`. Tests: `tests/unit/clip_stack_core.test.ts` (12),
`tests/unit/clip_stack_store.test.ts` (27: targeted undo, merge undo, dedupe on undo, size-limit eviction, no-op edits, event times),
`tests/unit/corrupt_stores.test.ts` (+1), `e2e/clipboard.spec.ts` (5 tests × 10 personas, incl. WCAG audit).

`folio:clip` contract: `FOLIO_CLIP_EVENT` / `FolioClipDetail` exported from `clip_stack_core.ts` (`contentType`
accepts `cite` as an alias of `citation`; `pageEnd`, `tableRows`, ISO `createdAt`; dispatch with `cancelable: true`,
the stack calls `preventDefault()` once the clip is saved).

Judge rounds: r1 FAIL 7.8 (stale-snapshot undo, card keys, stale caret) → r2 FAIL 8.8 (undo lost later pins/tags)
→ r3 FAIL 9.3 (edit undo wiped later tags) → r4 9.4–9.6, no blockers (undo vs re-capture edge cases) → r5 9.2–9.6 (eviction order on a full stack)
→ r6 9.0–9.5 (merge undo dropped later edits) → r7 9.0–9.4 (merge hand-over duplicated notes) → fixed: a merged clip
changed since the merge now stays next to the restored originals; the undo toast reports restored, kept, folded and
evicted counts → r8 9.2–9.8 (a new clip on a stack full of pinned clips evicted itself) → fixed: captures
evict the oldest unpinned clip by capture time and never the new one; a stack full of pinned clips refuses the
capture, says so, and leaves `folio:clip` uncancelled so the sender can fall back → r9 9.3–9.8 (a failed save was hidden behind the "Added" toast) → fixed: an
unsaved clip says "for this session only" and leaves `folio:clip` uncancelled; a refused copy in Collection Mode
keeps its own clipboard text; e2e checks `defaultPrevented` → r10 PASS (A–F 9.5, G 9.8).

| Capability | Benchmark | Status | Evidence | Judge |
|---|---|---|---|---|
| Capture stack: every in-app Ctrl+C (DOM `copy`) and every `copyText` call (citations, AI answers, notes) with paper/page from the pane. By design no OS-wide clipboard watcher (offline/privacy): copies made in other apps are not recorded | Ditto/CopyQ history | PARTIAL (by design) | `main_clip_stack.ts` `onCopyEvent`, `onProgrammaticCopy`; `copy_text.ts` `onTextCopied` | PASS (r10 @7af23f7) |
| Reader/EPUB/equation-crop/snapshot/copilot clips via `folio:clip` events | LiquidText excerpts | PARITY | `main_clip_stack.ts` `onClipEvent`; emitters in PR 26 (Reader) and PR 29 (copilot) | PASS (r10 @7af23f7) |
| Equations keep TeX (KaTeX annotation), tables keep tabs | CopyQ formats | PARITY | `texFromSelection`, `contextAt`, `normalizeClipText` | PASS (r10 @7af23f7) |
| Explicit "Add to Clipboard Stack" `Ctrl+Shift+C` (does not touch system clipboard) | CopyQ "add to tab" | PARITY | `addSelectionToClipStackNow`; keymap `clipAdd` | PASS (r10 @7af23f7) |
| Collection Mode: copies accumulate; Ctrl+V anywhere pastes the whole collection | Paste "paste stack" | PARITY | `onCopyEvent` sets `clipboardData`; `collectionClips`; e2e "Collection Mode" | PASS (r10 @7af23f7) |
| Multi-select: Select all / collection / by paper / by tag / Shift+Click range / Ctrl+A / Space | Ditto multi-select | PARITY | `clip_stack_view.ts` select bar; `clip_stack_list.ts` `rangeIds` | PASS (r10 @7af23f7) |
| Drag reorder + Alt+↑/↓ | Paste pinboards | PARITY | `clip_stack_list.ts` drag handlers; `moveClipsTo` | PASS (r10 @7af23f7) |
| Paste-all → system clipboard | Ditto "paste multiple" | PARITY | `#cs-to-system`; e2e checks clipboard text | PASS (r10 @7af23f7) |
| Paste-all → caret of the last text field (Notes, Writer, Notion memo, any input) | Raycast "paste to active app" | PARITY | `insertIntoField` (setRangeText / insertText) | PASS (r10 @7af23f7) |
| Paste-all → Obsidian LitNote (one paper) or excerpt-collection note (several) | LiquidText export | PARITY | `knowledge_clip_targets.ts` `appendClipsToVault` | PASS (r10 @7af23f7) |
| Paste-all → Writer Pro manuscript / Word (.docx) blocks | Zotero Quick Copy | PARITY | `office_clip_target.ts`; `markdownToWordBlocks` | PASS (r10 @7af23f7) |
| Paste-all → Notion row memo (existing or new row) | — | PARITY | `appendClipsToNotionRow`, chooser modal | PASS (r10 @7af23f7) |
| Paste-all → Sheet rows / Anki cloze deck `Clipboard::<citekey>` | — | PARITY | `clipsToRows` → `sendMatrixToIronCalcTab`; `addClipClozeCards` | PASS (r10 @7af23f7) |
| Provenance: docId, citekey, authors, year, title, venue, page(+range), colour, type, tags, pinned, createdAt, origin, image | LiquidText excerpt links | PARITY | `Clip` in `clip_stack_core.ts` | PASS (r10 @7af23f7) |
| 9 formats: plain, bulleted+citekeys, MD blockquote+`[[@key]]`, numbered outline, TSV, MD table, APA 7 + refs, IEEE + numbered refs, Chicago footnotes (short form on repeat) | Zotero Quick Copy | SURPASSED | `formatClips`; unit tests | PASS (r10 @7af23f7) |
| `Ctrl+Shift+V` floating picker (filter, ↑↓, Enter, Space mark, Ctrl+Enter, 1–9) + dockable pane `Ctrl+Alt+V`. Overrides the WebView's paste-as-plain-text in fields; use the picker's "Plain joined" format or rebind `clipPicker` | Raycast / Paste | PARITY | `clip_stack_picker.ts`; DockTabKind `clipboard` | PASS (r10 @7af23f7) |
| Search / filter by paper, type, tag, pinned | Ditto search | PARITY | `filterClips` | PASS (r10 @7af23f7) |
| FIFO paste queue (auto-advance on in-app paste; Next/Prev for other apps) | Paste stack / CopyQ | PARITY | `startQueue`/`stepQueue`, `onPasteEvent`; e2e | PASS (r10 @7af23f7) |
| Pin, inline edit (text/note/tags), merge (page ranges), dedupe toggle, targeted undo (20 steps; reverts only what each change did) | Ditto/CopyQ | PARITY | `updateClip`, `mergeClips`, `diffClipChange`/`revertClipChange`; unit + e2e | PASS (r10 @7af23f7) |
| Drag clips out onto Notes/Writer (text/plain) and canvas (`application/x-folio-clips+json`) | Paste drag-out | PARTIAL | `CLIP_DRAG_MIME`; canvas drop is in Knowledge lane | PASS (r10 @7af23f7) |
| Click-to-jump to source page | LiquidText excerpt jump | PARITY | `onJump` → `openDocInReader(docId, page)`; e2e | PASS (r10 @7af23f7) |
| Vault backup/restore + corrupt-data protection | — | PARITY | `folio_clip_stack_v1` in `SUITE_REGISTRY`; `loadLocalJson` | PASS (r10 @7af23f7) |
| Looseleaf + Classic + HC themes, AA/AAA contrast, 24px targets | — | PARITY | `styles/clip_stack.css`; e2e audit on 10 personas | PASS (r10 @7af23f7) |

## Domain 2 — Reference manager, catalog & ingestion
Benchmarks: Classic Qiqqa, Zotero 7, JabRef, EndNote 21, Mendeley, Bookends, ReadCube Papers. Lane A, PR 28 (merged).

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Watch folders | PARITY | `src-tauri/src/lib.rs`, `settings.ts` | scans active library only | PASS (PR 28 @754a6a1) |
| Drop PDF/EPUB (desktop + browser) | PARITY | `main_native.ts`; X2 fixed (`tauri.conf.json` `dragDropEnabled: false`) | | PASS (PR 28 @754a6a1) |
| Import BibTeX / RIS / CSL-JSON / NBIB / EndNote XML (picker, drop, paste) | PARITY | `bib_formats.ts`, `library_import.ts` | | PASS (PR 28 @754a6a1) |
| DOI/ISBN/PMID/arXiv lookup + field-by-field merge | PARITY | `identifier_core.ts`, `identifier_lookup_ui.ts` | | PASS (PR 28 @754a6a1) |
| Custom columns + density (cards/table, 12 columns, sort) | PARITY | `library_view_prefs.ts`, `library_table_view.ts` | | PASS (PR 28 @754a6a1) |
| Smart Collections (search + every facet; manage) | PARITY | `library_smart_ui.ts` | | PASS (PR 28 @754a6a1) |
| Boolean facet explorer | PARITY | `qiqqa_library_filters.ts` | | PASS (PR 28 @754a6a1) |
| Nested tags `A::B::C` + tree | PARITY | `qiqqa_library_filters.ts`, `qiqqa_library_explorer.ts` | | PASS (PR 28 @754a6a1) |
| Drag paper onto tag / stage / collection | PARITY | `library_interactions.ts` | | PASS (PR 28 @754a6a1) |
| Duplicate merge preserving annotations/citekeys | PARITY | merge dialog; old keys kept as BibLaTeX `ids` | annotations move only for identical files | PASS (PR 28 @754a6a1) |
| Citekey pattern language (JabRef tokens + modifiers) | PARITY | `citekey_pattern.ts` | | PASS (PR 28 @754a6a1) |
| PDF rename patterns | PARITY | `main_library_actions.ts` export | | PASS (PR 28 @754a6a1) |
| Custom BibTeX fields, inline edit, hover popup | PARITY | `qiqqa_doc_metadata_*.ts`, `qiqqa_library.ts` | | PASS (PR 28 @754a6a1) |
| Keyboard J/K, Space Quick Look, Del, Ctrl+E batch edit, Ctrl+Shift+M merge | PARITY | `qiqqa_library.ts`, `library_interactions.ts` | | PASS (PR 28 @754a6a1) |
| LAN/folder sync reports held and skipped changes | PARITY | `folio-sync` `skipped_ops`; `sync_status_text.ts` | which changes were skipped is not listed | PASS (PR 28 @754a6a1) |

## Domain 3 — Reader, annotator, ink, OCR, split workspace
Benchmarks: LiquidText, MarginNote 4, Sioyek, Acrobat Pro, PDF-XChange, Okular, Skim, KOReader, GoodNotes/Notability. Lane B, PR 26 (merged). Calibrated-path changes and their e2e guards: `LANE_B_READER_ROWS.md`.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Calibrated PDF.js selection highlight | PARITY | `pdf_reader.ts` (`--scale-factor`, `--total-scale-factor`, `.endOfContent`); `e2e/reader.spec.ts` unchanged | must not regress | PASS (PR 26 @f5d682e) |
| 12 colors + hex + eraser; drag-to-highlight; box notes; area snapshot | PARITY | `qiqqa_reader_tools.ts`, `qiqqa_reader_interactions.ts`, `qiqqa_reader_boxes.ts` | | PASS (PR 26 @f5d682e) |
| Underline / strikethrough / squiggly / callout | PARITY | `qiqqa_doc_extra.ts`, `reader_callout.ts` | | PASS (PR 26 @f5d682e) |
| Equation crop → LaTeX | PARITY | `reader_equation.ts`, `reader_equation_core.ts` | | PASS (PR 26 @f5d682e) |
| 1/2/4-Up continuous; book spread (cover alone) | PARITY | `qiqqa_reader_layout.ts`, `qiqqa_reader_stage.ts` spread spacer | | PASS (PR 26 @f5d682e) |
| Fit Width (ResizeObserver) / Fit Page | PARITY | `qiqqa_reader_fit.ts`, `qiqqa_reader_stage.ts` `rescaleInPlace`; Fit Width shows active in 1-Up only (v1.1 rule) | | PASS (PR 26 @f5d682e) |
| Auto margin crop (real ink detection) | PARITY | `reader_crop.ts`, `reader_view_core.ts` `widenCropToFit` | | PASS (PR 26 @f5d682e) |
| Rotated pages: text layer stays on the glyphs | PARITY | `pdf_reader.ts`, `qiqqa_reader_stage.ts:470` | OCR layer and overlays on rotated pages out of scope | PASS (PR 26 @f5d682e) |
| Hover reference portals; smart jump + back | PARITY | `reader_portals.ts`, `reader_ref_index.ts` | | PASS (PR 26 @f5d682e) |
| Same-PDF split, quadrants, tear-off; named presets; synced scroll | PARITY | `split_workspace.ts`, `split_presets_core.ts`, `reader_sync_scroll.ts` | | PASS (PR 26 @f5d682e) |
| Pressure ink, palm rejection, shape snap; lasso → copy/OCR/note; cross-library ink search | PARITY | `ink.ts`, `ink_view_actions.ts`, `main_ink_view.ts` | OCR is printed-style, not cursive | PASS (PR 26 @f5d682e) |
| Offline OCR; Ctrl+F match list | PARITY | `pdf_reader.ts`, `qiqqa_reader_search.ts` | | PASS (PR 26 @f5d682e) |
| TTS follow-along highlight | PARITY | `reader_tts.ts` | | PASS (PR 26 @f5d682e) |
| Copy with provenance (`folio:clip`) | PARITY | `reader_copy.ts`, `reader_clip_events.ts` | | PASS (PR 26 @f5d682e) |

## Domain 4 — Journal pool & discovery radar
Benchmarks: BrowZine, ResearchRabbit, Semantic Scholar Feeds, Google Scholar Alerts, OpenAlex, Dimensions.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| <1 ms zero-network pool filter | PARITY | `journal_pool_index.ts` (word index built in idle slices), `journal_pool_filter.ts`; `journal_pool_perf.test.ts` asserts < 1 ms per uncached keystroke | | PASS (PR 21 @6184a33) |
| Harvest OpenAlex / S2 / arXiv / PubMed / Unpaywall into pool | PARITY | `journal_radar.ts` (OpenAlex harvest with OA links, user-pressed Sync only); S2/arXiv/PubMed via Open Discovery; X1 | | PASS (PR 21 @6184a33) |
| Triage hotkeys J/K S I X C + dismissed state | PARITY | `journal_triage.ts:130` (J/K S I X C O), dismissed list + restore | | PASS (PR 21 @6184a33) |
| Author watchlist | PARITY | `journal_alerts_view.ts:202`, per-watchlist new counts (`journal_radar.ts`) | | PASS (PR 21 @6184a33) |
| Keyword watchlist alerts / new badge | PARITY | `journal_triage.ts` (New since last visit, `folio_journal_seen_v1`) | | PASS (PR 21 @6184a33) |
| OA PDF 1-click fetch into library | PARITY | `main_journal_import.ts` (record saved first, in-flight guard, batch one at a time with a summary); desktop `folio_citations::fetch_open_access_pdf` (public hosts only at connect time, redirects re-checked, 36 MB, %PDF, native-tls); browser `oa_pdf.ts` into IndexedDB; a hand-attached file is never replaced | | PASS (PR 42 r4 @da5a58a) |
| Relevance vs library | PARITY | `journal_pool_filter.ts` (library facts keyed on a DOI fingerprint) | | PASS (PR 21 @6184a33) |
| Saved filter views (full state) | PARITY | `journal_saved_views.ts` (field/journal, search, rank, status, year, citations, sort; own new counts); `journal_saved_views.test.ts`, `e2e/journal_radar.spec.ts` | | PASS (final r2, PR 43) |
| 7-day digest MD/BibTeX | PARITY | `journal_radar.ts:94` (true 7-day window, .md + .bib) | | PASS (PR 21 @6184a33) |

## Domain 5 — 3D shelf, topic islands, citation galaxy
Benchmarks: Classic Qiqqa, Litmaps, Connected Papers, ResearchRabbit, VOSviewer, CiteSpace, Inciteful, Scite.ai.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Cover-flow, bookshelf, tabletop piles, Z-tunnel, flip card | PARITY | `shelf3d_shelf.ts:60-715` | pile seeding arbitrary | PASS (PR 21 @6184a33) |
| Topic islands, contours, zoom/pan | PARITY | `shelf3d_landscape.ts:254-623` | | PASS (PR 21 @6184a33) |
| Timeline replay | PARITY | `galaxy_view.ts:619-645` | | PASS (PR 21 @6184a33) |
| 5 network modes on real references | PARITY | `citation_refs.ts` (OpenAlex referenced_works, cached `folio_citation_refs_v1`) feeding `galaxy_engine.ts` coupling/co-citation | | PASS (PR 21 @6184a33) |
| Intent badges supporting/contrasting/mentioning | PARITY | `citation_intent.ts` (cue phrases in author-year citing sentences, reference list cut, negation), `galaxy_view_intent.ts` ("Suggest type from PDF", labelled a guess, suggested vs user source, every type editable) | numbered citations get no suggestion | PASS (PR 42 r4 @da5a58a) |
| PageRank / betweenness / shortest path | PARITY | `galaxy_engine.ts:254,300,406` | | PASS (PR 21 @6184a33) |
| Multi-seed snowballing (refs + citations) | PARITY | `citation_refs.ts:110` `snowballViaOpenAlex`, ranked by seeds linked (`citation_refs_core.ts:126`) | | PASS (PR 21 @6184a33) |
| Legend, label de-overlap | PARITY | `galaxy_view_timeline.ts:171,243` | | PASS (PR 21 @6184a33) |
| SVG/GEXF/GraphML/Pajek/JSON | PARITY | `galaxy_view.ts:653-685` | | PASS (PR 21 @6184a33) |
| True 2× PNG | PARITY | `galaxy_view.ts` (canvas = 2 × viewBox, aspect kept; failures reported) | | PASS (final r1 @e79b30c) |

## Domain 6 — Local semantic search & offline copilot
Benchmarks: Elicit, Consensus, NotebookLM, SciSpace, Perplexity Academic, Khoj, AnythingLLM. Lane G, PRs 29 and 35 (merged). Judge-round fix notes and remaining gaps: `lanes/domain-6-copilot.md`.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Embeddings: built-in hashed vectors labelled honestly; live local model embeddings with probe check | PARITY | `cpu_lab_embed.ts`, `cpu_lab_live_embed.ts` | session-only vector cache | PASS (PR 29 @cae0f6f) |
| BM25F + RRF + MMR | PARITY | `cpu_lab_search.ts` | | PASS (PR 29 @cae0f6f) |
| Ollama/llama.cpp streaming with Stop | PARITY | `cpu_lab_model.ts`, `cpu_lab_stream_ui.ts` | | PASS (PR 29 @cae0f6f) |
| Grounded Q&A jump + span highlight | PARITY | `reader_evidence.ts`, `qiqqa_reader_search.ts` | | PASS (PR 29 @cae0f6f) |
| Tri-stance fact-checker (measured key-word share, labelled heuristic) | PARITY | `cpu_lab_copilot.ts` | no citation-statement corpus (scite) | PASS (PR 29 @cae0f6f) |
| Gap/RQ radar, Reviewer #2, related-work, glossary, missing refs | PARITY | `cpu_lab_*` (labelled heuristic) | | PASS (PR 29 @cae0f6f) |
| 7-slot brief push (matrix / Obsidian / Notion / Clipboard Stack) | PARITY | `knowledge_brief_notion.ts`, `cpu_lab_clip.ts` | | PASS (PR 29 @cae0f6f) |
| Prompt templates | PARITY | `cpu_lab_prompts.ts` | | PASS (PR 29 @cae0f6f) |
| Custom extraction columns auto-fill | PARITY | `synthesis_matrix.ts`, `matrix_column_fill.ts` | | PASS (PR 29 @cae0f6f) |

## Domain 7 — Obsidian vault, Dataview, Canvas, Notion databases
Benchmarks: Obsidian (+Dataview, Canvas, Excalidraw), Logseq, Roam, Heptabase, Notion, Airtable, AFFiNE. Lane D, PR 27 (merged).

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Legacy Notes/Brainstorm unified with vault (X3) | PARITY | Notes tab opens the vault; Brainstorm board is vault canvas "Brainstorm"; legacy rows adopted once | | PASS (PR 27 @4953eaf) |
| Folder scheme, slash cmds, wikilinks, @citekey, transclusion, callouts, KaTeX, backlinks | PARITY | `knowledge_markdown.ts`, `knowledge_obsidian_wiring.ts` | | PASS (PR 27 @4953eaf) |
| Block refs `^id`, `((ref))`, block embeds and backlinks | PARITY | lane D block-ref modules | | PASS (PR 27 @4953eaf) |
| Typed Properties grid with YAML round-trip | PARITY | `knowledge_obsidian_wiring.ts` | | PASS (PR 27 @4953eaf) |
| Force graph local/global | PARITY | `knowledge_graph_model.ts` | static layout | PASS (PR 27 @4953eaf) |
| JSON Canvas drops (library rows, clips, notes, URLs) | PARITY | `knowledge_obsidian_canvas.ts` | | PASS (PR 27 @4953eaf) |
| Template DBs incl. IRB, empty on a fresh profile (X4 seed part) | PARITY | `knowledge_seed_notion.ts`; sample purge by fingerprint | | PASS (PR 27 @4953eaf) |
| Relations between DBs + rollups | PARITY | `knowledge_notion.ts` | | PASS (PR 27 @4953eaf) |
| Formula engine, aggregations, views, side-peek, CSV/MD/JSON | PARITY | `knowledge_db_engine.ts`, `knowledge_notion_views.ts`, `knowledge_notion_peek.ts` | | PASS (PR 27 @4953eaf) |
| Kanban WIP limits enforced | PARITY | `knowledge_notion_views.ts` | | PASS (PR 27 @4953eaf) |

## Domain 8 — Anki & FSRS-6 studio
Benchmarks: Anki Desktop (FSRS-6 + Image Occlusion Enhanced), RemNote, SuperMemo, Readwise. Lane D, PR 27 (merged).

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Legacy SRS unified (Flashcards tab opens the Anki studio) | PARITY | `main_study_views.ts`, `knowledge_anki_*` | | PASS (PR 27 @4953eaf) |
| Decks, Basic/Reversed/Cloze, leeches, filtered decks, heatmap, forecast, TSV | PARITY | `knowledge_anki_*` | | PASS (PR 27 @4953eaf) |
| Type-in-answer with character diff | PARITY | `knowledge_anki_center.ts` | | PASS (PR 27 @4953eaf) |
| Occlusion from PDF page snapshot | PARITY | `knowledge_anki_creator.ts` | | PASS (PR 27 @4953eaf) |
| FSRS-6 21 weights + retention slider | PARITY | `fsrs6_core.ts` | optimizer not included | PASS (PR 27 @4953eaf) |
| Ctrl+Z undo in study | PARITY | `knowledge_anki_study.ts` | | PASS (PR 27 @4953eaf) |
| Real .apkg export/import (schema 11) | PARITY | `crates/folio-srs/src/anki_package.rs` | desktop only | PASS (PR 27 @4953eaf) |
| AnkiConnect two-way (send + pull) | PARITY | `ankiconnect_call` (loopback only), `knowledge_anki_io.ts` | | PASS (PR 27 @4953eaf) |

## Domain 9 — Writer Pro, Calc, Impress
Benchmarks: LibreOffice Writer/Calc/Impress, Word + EndNote CWYW, Overleaf, Typst, Scrivener, Google Docs. Lane E, PR 24 (merged).

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| 7 journal templates, phrasebank, cluster picker, KaTeX, diagnostics, anonymization, R&R | PARITY | `office_writer_core.ts`, `submission_desk_core.ts` | | PASS (PR 24 @651fb12) |
| Chapter binder / outline | PARITY | `office_writer_binder.ts` | | PASS (PR 24 @651fb12) |
| Live track changes | PARITY | `office_writer_track.ts` | | PASS (PR 24 @651fb12) |
| Margin comments (no canned text, X4) | PARITY | `office_writer.ts` composer | | PASS (PR 24 @651fb12) |
| CSL styles | PARTIAL (labelled) | Writer uses built-in formatters; CSL in Publish | full CSL in Writer | PASS (PR 24 @651fb12) |
| Writer .docx | PARITY | `office_docx.ts` | | PASS (PR 24 @651fb12) |
| Calc functions, heatmaps, pivots, charts, OLS CI, 2× PNG; .xlsx | PARITY | `office_calc*.ts`, `office_xlsx.ts` | | PASS (PR 24 @651fb12) |
| Impress generators, layouts, notes, timer, HTML, poster; figures pushed from Calc/meta-analysis | PARITY | `office_impress.ts`, `office_figure_push.ts` | | PASS (PR 24 @651fb12) |

## Domain 10 — Systematic review, meta-analysis, qualitative coding, integrity
Benchmarks: Covidence, Rayyan, ASReview, RevMan, metafor/JASP, StatCheck, NVivo/ATLAS.ti. Lane E, PR 24 (merged).

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Screening Include/Exclude/Maybe + reasons + keys + PRISMA sync | PARITY | `screening_core.ts`, `screening_panel.ts` | | PASS (PR 24 @651fb12) |
| Dual screening (blinding, conflicts, κ from votes) | PARTIAL | `review_workflow.ts` | single device; not LAN-synced | PASS (PR 24 @651fb12) |
| Full-text stage with reasons → PRISMA; extraction forms feeding meta-analysis | PARITY | `review_workflow.ts`, `review_panels.ts` | | PASS (PR 24 @651fb12) |
| PRISMA 2020 SVG, PICO/SPIDER/CIMO, κ/PABAK, RoB 2, ROBINS-I | PARITY | `office_prisma*.ts`, `office_robins.ts` | | PASS (PR 24 @651fb12) |
| DL / REML τ², Knapp–Hartung, forest, contour funnel, Egger, leave-one-out, trim-and-fill, 2×2 log OR | PARITY | `office_meta.ts`, `office_meta_extra.ts` (REML matches metafor on dat.bcg) | | PASS (PR 24 @651fb12) |
| Subgroup analysis (Q-between); meta-regression | PARITY / PARTIAL | `office_meta.ts`, `office_meta_extra.ts` | one moderator, no bubble plot | PASS (PR 24 @651fb12) |
| Import from Synthesis Matrix (no invented values, X4) | PARITY | `meta_import.ts` | | PASS (PR 24 @651fb12) |
| GRIM, StatCheck, power curve, ES converter | PARITY | `office_meta.ts` | | PASS (PR 24 @651fb12) |
| Gioia matrix linked to highlights | PARITY | `office_gioia.ts` ("Link tagged highlights", "Count by paper" with Undo and a note when papers get no column) | | PASS (final r1 @e79b30c) |

## Domain 11 — Home, cross-suite unification, themes, customization
Benchmarks: Linear, Raycast, VS Code, Looseleaf, Classic Qiqqa, Freedom/Forest. Home: PRs 25 and 34; themes: PR 23 (all merged).

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Event bus, vault covers all `folio_*` keys (registry test) | PARITY | `studio_vault_core.ts`, `tests/unit/home_v2.test.ts` | | PASS (PR 25 @f6fec63) |
| Toolbar modes, pinner, shortcut presets + conflicts, named layouts, floating sidebars | PARITY | `ui_customization*.ts`, `keymap_core.ts`, `adaptive_sidebar_stage.ts` (floating sidebars); damaged overrides/layouts are dropped on load (`sanitizeKeymapOverrides`, `sanitizeNamedLayouts`) | | PASS (final r2, PR 43) |
| Theme Gallery: 198 gallery + 40 curated themes, 24 skins, AA (hc-* AAA), Looseleaf default | SURPASSED | `theme_gallery.ts`, `theme_skin.ts`, `theme_picker.ts`, `theme_skins.css` | | PASS (PR 23 @2983d03) |
| Home cards drag reorder + resize (4/6/8/12) | PARITY | `home_card_drag.ts`, `home_card_layout.ts` | | PASS (PR 25 @f6fec63) |
| Distraction Parking Lot | PARITY | `focus_productivity.ts`, `home_hub_panels.ts` | | PASS (PR 25 @f6fec63) |
| 365-day heatmap | PARITY | `year_heatmap.ts` | | PASS (PR 25 @f6fec63) |
| To-dos synced with Notion Kanban | PARITY | `home_todo_sync.ts`, `home_todo_sync_wiring.ts` | | PASS (PR 25 @f6fec63) |
| Pomodoro, soundscapes, quotes, cover-flow, next-read, Alt+N, Ctrl+K | PARITY | `focus_soundscape.ts`, `keymap_core.ts` | | PASS (PR 21 @6184a33) |

## Judge rounds

| Round | Date | Scope | Result |
|---|---|---|---|
| 0 | 2026-12-08 | Baseline inventory (4 read-only auditors) | 0/11 domains pass; blockers listed above |
| 1–10 | 2026-12-08 | Independent judge per lane PR (every category ≥ 9.5, no blockers) | PASS: D1 (PR 22, r10), D2 (PR 28, r6), D3 (PR 26, r5), D6 (PR 29), D7+D8 (PR 27), D9+D10 (PR 24), D11 Home (PR 25), D11 themes (PR 23, r4 + green CI) |
| 11–16 | 2026-12-08 | Domains 4 + 5 + X1 (PR 21) | r1–r5 FAIL (false "saved" toast; PDF/notice DOIs adopted; stale pool index; keystrokes > 1 ms; 40–70 ms index block). r6 PASS at 6184a33: A 9.5, B 9.5, C 9.5, D 9.6, E 9.6, F 9.5, G 9.6 |
| 17–19 | 2026-12-09 | PR 42 (lane C follow-up: OA PDF attach, intent suggestions) | r1 FAIL (DNS rebinding, duplicate adds, batch hid failures); r2 FAIL (ureq https panicked: no TLS provider); r3 9.3–9.6 (hand-attached PDF could be replaced; browser batch hid unsaved records); r4 PASS at da5a58a: A 9.6, B 9.5, C 9.6, D 9.5, E 9.6, F 9.5, G 9.6 |
| F1 | 2026-12-09 | Final judge on release/v2.0 @ e79b30c: gates (cargo fmt/clippy/test 196, tsc, unit 561, build, e2e 106 runs) all green | FAIL on 2 blockers: unchecked saved views in preset counts; damaged keymap overrides could disable every shortcut incl. F1. Fixed in PR 43 |
| F2 | 2026-12-09 | Final judge on PR 43 (eaadad1) over release/v2.0: tsc, unit 566, build, e2e 21/21 | PASS: A 9.5, B 9.7, C 9.5, D 9.5, E 9.7, F 9.5, G 9.6; its two should-fix notes (all-damaged shortcut list, null layout tabs) fixed in 06f9c38 |

## Work split (parallel threads, PRs into `release/v2.0`)

| Lane | Rows owned |
|---|---|
| A — Library | Domain 2 + X2 |
| B — Reader | Domain 3 (keep calibrated selection, Fit Width, 1/2/4-Up intact) |
| C — Discovery | Domains 4, 5 + X1 |
| D — Knowledge | Domains 7, 8 + X3 + seeded demo data |
| E — Office & review | Domains 9, 10 + fabricated yi/sei and canned text |
| Parity thread | Domain 1 (Clipboard Manager), Domain 6, Domain 11, persona rounds, judge, ledger merges |
