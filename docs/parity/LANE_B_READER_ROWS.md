# Lane B (Domain 3 — Reader) row updates

Proposed Status for the Domain 3 rows of `PARITY_AUDIT_LEDGER.md`. The v2.0 lead merges these into the ledger and sets Judge. Paths are under `apps/desktop/src/`. Browser proof: `e2e/reader_v2.spec.ts` (6 tests, all persona projects).

| Capability | Status | Evidence | Judge |
|---|---|---|---|
| Underline / strikethrough / callout | PARITY | `qiqqa_doc_extra.ts` (PdfMarkupStyle, calloutAnchor); `qiqqa_reader_tools.ts` (`data-markup-style`, `data-box-style`); `qiqqa_reader_interactions.ts` popup; `reader_callout.ts` leader lines; EPUB in `qiqqa_reader_epub.ts`; squiggly too | PENDING |
| Equation crop | PARITY | `reader_equation.ts`, `reader_equation_core.ts` (Box/Snap → LaTeX draft from Deep OCR formula task, text layer or local OCR; KaTeX preview; Copy LaTeX / $$ / Clip to Note / Clipboard Stack) | PENDING |
| Book spread (cover offset) | PARITY | `qiqqa_reader_stage.ts` spread spacer; menu "Book Spread — Cover Page Alone" (`qiqqa_reader_menus.ts`) | PENDING |
| Auto margin crop | PARITY | `reader_crop.ts` (renders up to 8 sample pages, detects ink bounds), `reader_view_core.ts` (union/clamp); clip-path on full-geometry sheets keeps the calibrated text layer; fake ×1.14 removed | PENDING |
| Hover reference portals | SURPASSED | `reader_portals.ts`, `reader_ref_index.ts`: dwell preview for [n], author–year, Figure/Table/Eq/Section; rendered crop; Open in Library match; Pin as Portal | PENDING |
| Smart jump on in-text ref | PARITY | `reader_portals.ts` click-to-jump with flash; Backspace / Alt+Left returns to the exact scroll spot (`qiqqa_reader_keyboard.ts`) | PENDING |
| Named split presets | PARITY | `split_presets_core.ts` (key `folio_split_layouts_v1`, validated via local_store), `split_workspace.ts` save/load/delete | PENDING |
| Synced scroll | PARITY | `reader_sync_scroll.ts` (same-PDF split, keeps page offset); Split Studio "Link Pages" (`propagatePageDelta`) | PENDING |
| Lasso → copy/OCR/note | PARITY | `ink_view_actions.ts` (Copy SVG, Recognise Text via OCR on rasterised strokes, → Note), buttons in `main_ink_view.ts` | PENDING |
| Cross-library ink search | PARITY | `ink_view_actions.ts` `searchInkAllLibraries`; "Search all libraries" in `main_ink_view.ts`, hits switch library then jump | PENDING |
| TTS follow-along highlight | PARITY | `reader_tts.ts` (word highlight from Web Speech boundaries or Kokoro word cues, auto page turn, bar with prev/pause/next/speed/stop) | PENDING |
| Copy with provenance | PARITY | `reader_copy.ts`, `reader_clip_events.ts`: native copy and Ctrl+Shift+C emit `folio:clip` (origin Reader/EPUB, `folio://doc/<id>?page=N`); Copy with Citation | PENDING |

Guardrails checked: calibrated selection (`--scale-factor`/`--total-scale-factor`, `.endOfContent`), Fit Width ResizeObserver and 1/2/4-Up are untouched; `e2e/reader.spec.ts` passes.
