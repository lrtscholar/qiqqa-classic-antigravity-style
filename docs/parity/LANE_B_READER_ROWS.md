# Lane B (Domain 3 — Reader) row updates

Proposed Status for the Domain 3 rows of `PARITY_AUDIT_LEDGER.md`. The v2.0 lead merges these into the ledger and sets Judge. Paths are under `apps/desktop/src/`. Browser proof: `e2e/reader_v2.spec.ts` (9 tests, all persona projects). Screenshots: running the spec with `READER_PROOF_DIR=<dir>` writes 13 shots, 01–13, covering every row (copies in the project's reader-v2 folder).

| Capability | Status | Evidence | Judge |
|---|---|---|---|
| Underline / strikethrough / callout | PARITY | `qiqqa_doc_extra.ts` (PdfMarkupStyle, calloutAnchor); `qiqqa_reader_tools.ts` (`data-markup-style`, `data-box-style`); `qiqqa_reader_interactions.ts` popup; `reader_callout.ts` leader lines; EPUB in `qiqqa_reader_epub.ts`; squiggly too | PENDING |
| Equation crop | PARITY | `reader_equation.ts`, `reader_equation_core.ts` (Box/Snap → LaTeX draft from Deep OCR formula task, text layer or local OCR; KaTeX preview; Copy LaTeX / $$ / Clip to Note / Clipboard Stack) | PENDING |
| Book spread (cover offset) | PARITY | `qiqqa_reader_stage.ts` spread spacer; menu "Book Spread — Cover Page Alone" (`qiqqa_reader_menus.ts`) | PENDING |
| Auto margin crop | PARITY | `reader_crop.ts` (renders up to 8 sample pages including page 1, detects ink bounds), `reader_view_core.ts` (union/clamp, `widenCropToFit` safety net: a rendered page with ink inside the crop narrows it, so no text is hidden); clip-path on full-geometry sheets keeps the calibrated text layer; fake ×1.14 removed | PENDING |
| Hover reference portals | PARITY | `reader_portals.ts`, `reader_ref_index.ts`: dwell preview for [n], author–year, Figure/Table/Eq/Section; rendered crop; Open in Library match; Pin as Portal; keyboard: select a reference, Alt+Enter previews, Alt+Shift+Enter jumps | PENDING |
| Smart jump on in-text ref | PARITY | `reader_portals.ts` click-to-jump with flash, following the PDF's own internal link annotation first (then the text index); Backspace / Alt+Left returns to the exact scroll spot (`qiqqa_reader_keyboard.ts`) | PENDING |
| Named split presets | PARITY | `split_presets_core.ts` (key `folio_split_layouts_v1`, validated via local_store), `split_workspace.ts` save/load/delete | PENDING |
| Synced scroll | PARITY | `reader_sync_scroll.ts` (same-PDF split, keeps page offset); Split Studio "Link Pages" (`propagatePageDelta`) | PENDING |
| Lasso → copy/OCR/note | PARITY | `ink_view_actions.ts` (Copy SVG, Text OCR via local Tesseract on rasterised strokes — printed-style letters, not cursive handwriting recognition, → Note), buttons in `main_ink_view.ts` | PENDING |
| Cross-library ink search | PARITY | `ink_view_actions.ts` `searchInkAllLibraries`; "Search all libraries" in `main_ink_view.ts`, hits switch library then jump. Desktop only (the browser preview has no ink index), so no browser e2e | PENDING |
| TTS follow-along highlight | PARITY | `reader_tts.ts` (word highlight from Web Speech boundaries or Kokoro word cues, auto page turn, bar with prev/pause/next/speed/stop) | PENDING |
| Copy with provenance | PARITY | `reader_copy.ts`, `reader_clip_events.ts`: native copy, Ctrl+Shift+C and new highlights (quote + highlightColor) emit `folio:clip` (origin Reader/EPUB, contentType `cite` for references, `folio://doc/<id>?page=N`); Copy with Citation | PENDING |

## Calibrated-path changes (disclosed)

Auto Margin Crop and the book spread do touch the reader geometry. What changed (paths under `apps/desktop/src/`, line numbers at this PR's head), and how it is guarded:

- `qiqqa_reader_scale.ts:51-56, 74-84`: the fixed ×1.14 crop multiplier is gone everywhere (also from release's `effectiveColumnsForStage`/`fitColumnCount` path). Width and page fits use `widthScaleForColumns(stageW, cols, baseW / crop.w, chrome)` and `baseH / crop.h`, with `crop` from `cropScaleMultipliers` (1 when crop is off). `pdf_reader.ts` no longer takes a `columnCrop` option.
- `qiqqa_reader_stage.ts:350, 386, 458` (`applySheetCrop` at the placeholder, hydrate and rescale paths): a cropped sheet keeps its full-page width and height, so `--scale-factor` / `--total-scale-factor` on the text layer are computed exactly as before for a given scale; margins are hidden with negative margins plus `clip-path: inset(...)`, which overrides the sheet's `margin: 0 auto` while crop is on.
- `qiqqa_reader_stage.ts:296` (`syncCropFit`): in a fitted mode (per pane: `fitMode` or `secondaryFitMode`) above the minimum legible scale, the grid gets `overflow-x: clip` so the hidden right margin adds no scrollbar. Manual zoom, and fits clamped at the floor, keep normal overflow for panning.
- `qiqqa_reader_stage.ts:309-345` (`relayoutForCrop`, `guardCropAgainstPage`): after each page renders, its ink bounds are checked; if any ink falls inside the crop, the crop narrows on that side and the stage re-lays out.
- Rotation: margins are measured on the page as stored; `viewCrop`/`rotateCrop` (`reader_view_core.ts`) turn them with the view (90° clockwise: l←b, t←l, r←t, b←r) for the sheets, both fit sites and the per-page check, which stores a widened crop back un-rotated. A widened crop re-lays out both panes and keeps the reading position.
- `pdf_reader.ts` (rotated pages only): PDF.js marks a rotated text layer with `data-main-rotation` and expects viewer CSS to turn it. The reader built the layer in a staging div and dropped that attribute, so on rotated pages the selectable text lay sideways over the canvas (a bug already on release/v2.0). The attribute and the unrotated layer size now carry over (also when zoom or Fit Width resizes layers in place, `qiqqa_reader_stage.ts` rescale path), and `reader_v2.css` adds PDF.js's own rotation rules for `.pdf-text-layer`. Unrotated pages are unchanged.
- Out of scope on rotated pages (unchanged from release/v2.0): the OCR text layer (`injectOcrWordsIntoTextLayer` lays words out in the rotated viewport and does not use `data-main-rotation`), and highlight / box overlay positions. Neither is covered by these tests.
- `qiqqa_reader_stage.ts:193`: the `.pdf-spread-spacer` is an empty grid cell in 2-Up only, so page 1 sits alone on the right.

Guards in `e2e/reader_v2.spec.ts`:
- Glyph alignment: a text span's offset from the ink drawn under it (measured on the ink line's rows only) must match the crop-off offset within 2 px.
- No clipped text: every text span on page 1 lies inside the sheet's visible box.
- Fit Width: in 1-Up, 2-Up (with spacer) and 4-Up, every visible sheet lies inside the stage and the row fills the content width within 40 px.
- Panning: manual zoom in the primary pane, and a manually zoomed secondary pane, keep a horizontal scrollbar (no `crop-fit`).
- Page 2 (possibly unsampled) has no clipped spans; at 90° rotation page 1 has no clipped spans, the turned text layer covers the canvas box (±2 px) and ≥85% of its spans lie on drawn ink, before and after zoom-out and Fit Width.

`e2e/reader.spec.ts` (selection, Fit Width, 1/2/4-Up) passes unchanged. With crop off these paths behave as before (the old ×1.14 applied only when crop was on).
