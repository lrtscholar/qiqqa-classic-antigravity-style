# Lane B (Domain 3 — Reader) row updates

Proposed Status for the Domain 3 rows of `PARITY_AUDIT_LEDGER.md`. The v2.0 lead merges these into the ledger and sets Judge. Paths are under `apps/desktop/src/`. Browser proof: `e2e/reader_v2.spec.ts` (8 tests, all persona projects). Screenshots per row: set `READER_PROOF_DIR` when running the spec (copies in the project's reader-v2 folder).

| Capability | Status | Evidence | Judge |
|---|---|---|---|
| Underline / strikethrough / callout | PARITY | `qiqqa_doc_extra.ts` (PdfMarkupStyle, calloutAnchor); `qiqqa_reader_tools.ts` (`data-markup-style`, `data-box-style`); `qiqqa_reader_interactions.ts` popup; `reader_callout.ts` leader lines; EPUB in `qiqqa_reader_epub.ts`; squiggly too | PENDING |
| Equation crop | PARITY | `reader_equation.ts`, `reader_equation_core.ts` (Box/Snap → LaTeX draft from Deep OCR formula task, text layer or local OCR; KaTeX preview; Copy LaTeX / $$ / Clip to Note / Clipboard Stack) | PENDING |
| Book spread (cover offset) | PARITY | `qiqqa_reader_stage.ts` spread spacer; menu "Book Spread — Cover Page Alone" (`qiqqa_reader_menus.ts`) | PENDING |
| Auto margin crop | PARITY | `reader_crop.ts` (renders up to 8 sample pages, detects ink bounds), `reader_view_core.ts` (union/clamp); clip-path on full-geometry sheets keeps the calibrated text layer; fake ×1.14 removed | PENDING |
| Hover reference portals | PARITY | `reader_portals.ts`, `reader_ref_index.ts`: dwell preview for [n], author–year, Figure/Table/Eq/Section; rendered crop; Open in Library match; Pin as Portal; keyboard: select a reference, Alt+Enter previews, Alt+Shift+Enter jumps | PENDING |
| Smart jump on in-text ref | PARITY | `reader_portals.ts` click-to-jump with flash, following the PDF's own internal link annotation first (then the text index); Backspace / Alt+Left returns to the exact scroll spot (`qiqqa_reader_keyboard.ts`) | PENDING |
| Named split presets | PARITY | `split_presets_core.ts` (key `folio_split_layouts_v1`, validated via local_store), `split_workspace.ts` save/load/delete | PENDING |
| Synced scroll | PARITY | `reader_sync_scroll.ts` (same-PDF split, keeps page offset); Split Studio "Link Pages" (`propagatePageDelta`) | PENDING |
| Lasso → copy/OCR/note | PARITY | `ink_view_actions.ts` (Copy SVG, Text OCR via local Tesseract on rasterised strokes — printed-style letters, not cursive handwriting recognition, → Note), buttons in `main_ink_view.ts` | PENDING |
| Cross-library ink search | PARITY | `ink_view_actions.ts` `searchInkAllLibraries`; "Search all libraries" in `main_ink_view.ts`, hits switch library then jump. Desktop only (the browser preview has no ink index), so no browser e2e | PENDING |
| TTS follow-along highlight | PARITY | `reader_tts.ts` (word highlight from Web Speech boundaries or Kokoro word cues, auto page turn, bar with prev/pause/next/speed/stop) | PENDING |
| Copy with provenance | PARITY | `reader_copy.ts`, `reader_clip_events.ts`: native copy, Ctrl+Shift+C and new highlights (quote + highlightColor) emit `folio:clip` (origin Reader/EPUB, contentType `cite` for references, `folio://doc/<id>?page=N`); Copy with Citation | PENDING |

## Calibrated-path changes (disclosed)

Auto Margin Crop and the book spread do touch the reader geometry. What changed, and how it is guarded:

- `pdf_reader.ts:174` and `qiqqa_reader_scale.ts:47-58`: the fixed ×1.14 column-crop multiplier is gone. Fit Width / Fit Page now divide by the visible (cropped) fraction from `cropScaleMultipliers`, so the page is scaled up by exactly the margins hidden.
- `qiqqa_reader_stage.ts` (`applySheetCrop` at the placeholder, hydrate and rescale paths): a cropped sheet keeps its full-page width and height, so `--scale-factor` / `--total-scale-factor` on the text layer are computed exactly as before for that scale; margins are hidden with negative margins plus `clip-path: inset(...)`, which overrides the sheet's `margin: 0 auto` while crop is on. The grid gets `overflow-x: clip` in fitted modes so the hidden right margin cannot add a horizontal scrollbar (manual zoom keeps normal overflow for panning).
- `qiqqa_reader_stage.ts:190-194`: the `.pdf-spread-spacer` is an empty grid cell in 2-Up only, so page 1 sits alone on the right.

Guards: `e2e/reader_v2.spec.ts` "auto margin crop keeps the text layer on the glyphs…" compares a text span's box with the ink actually drawn on the canvas under it (vertical centre within 35% of the line height, left edge within half a line height) with crop on, and checks that the visible cropped row spans the stage width without horizontal scroll in 1-Up, 2-Up (with the spacer) and 4-Up. `e2e/reader.spec.ts` (selection, Fit Width, 1/2/4-Up) passes unchanged. With crop off these paths behave exactly as before (the old ×1.14 only applied when crop was on).
