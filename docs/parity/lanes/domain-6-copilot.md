# Domain 6 — Local semantic search & offline copilot (lane G)

Replacement rows for the Domain 6 table in `docs/parity/PARITY_AUDIT_LEDGER.md` (kept here so this
PR does not collide with the ledger file on the parity branch; the parity thread copies them in).
Paths are relative to `apps/desktop/src/`. Judge stays `PENDING` until the independent judge pass.

Benchmarks: Elicit, Consensus, NotebookLM, SciSpace, Perplexity Academic, Khoj, AnythingLLM.

| Capability | Status | Evidence | Gap | Judge |
|---|---|---|---|---|
| Matryoshka 128–768d | PARITY | Built-in vectors labelled "built-in hashed · N numbers (no neural model)" in the header, search status and score tooltips (`cpu_semantic_llm_lab.ts`, `cpu_lab_ui_search.ts`, `cpu_lab_embed.ts` comments). With "Search with the embedding model" on, query **and every passage** are embedded by the user's local model (`cpu_lab_live_embed.ts`: batched `/api/embed` or `/embeddings`, session cache, model task prompts for EmbeddingGemma/Nomic/mxbai/Qwen3); vectors are cut to 128–768 only for Matryoshka-trained models, otherwise used at full length and labelled so. Any missing passage vector falls back to hashed for all (`cpu_lab_search.ts` `denseSource`). Fixed: the old code compared a model query vector with hashed passage vectors. Default embedding tag `embeddinggemma2` (not a real tag) migrated to `nomic-embed-text` (Apache-2.0). | — | PENDING |
| BM25F + RRF + MMR | PARITY | `cpu_lab_search.ts` (unchanged); with model vectors, keyword-less passages stay only if among the top-K by meaning | | PENDING |
| Ollama/llama.cpp streaming | PARITY | `cpu_lab_model.ts` `generateLocalCpuLlmText(…, {onToken, signal})`: Ollama NDJSON and OpenAI-compatible SSE, 60 s idle timeout, Stop keeps the partial answer; `cpu_lab_stream_ui.ts` live panel (aria-live) used by Q&A, fact-check, draft critique and related-work polish | | PENDING |
| Grounded Q&A jump + span highlight | PARITY | `reader_evidence.ts` (pure `locateEvidenceSpan`: exact / approximate / partial, whole words, hyphen and ligature folding; never marks fewer than 4 matching words); `qiqqa_reader_search.ts` paints `.pdf-evidence-rect`, scrolls to it once, and says when the sentence is not on the page or the page has no text layer. Wired from search hits, Q&A citations, fact-check cards, gap findings, brief slots and matrix source buttons (`main_workspace.ts` `onOpenDocAtEvidence`). | | PENDING |
| Tri-stance fact-checker | PARITY | `cpu_lab_copilot.ts`: `confidencePct` (58–98 % floors) replaced by `claimTermPct` = measured share of the claim's key words in the quote, plus the cue word that set the stance; draft sentence no longer says "Consistent with established findings"; "Ask local model" streams a per-passage SUPPORTS/CONTRADICTS/QUALIFIES/UNRELATED judgement | heuristic stance without a model (labelled) | PENDING |
| Gap/RQ radar, Reviewer #2, related-work, glossary, missing refs | PARITY | `cpu_lab_*` | heuristic, labelled | PENDING |
| 7-slot brief push (matrix/Obsidian/Notion/clipboard) | PARITY | Matrix and notes/vault as before; Notion: `knowledge_brief_notion.ts` upserts one row per paper in a "Paper Briefs" database (paper relation, year, status, tags; slots in the page body; re-send replaces only the brief section). Clipboard Stack: `cpu_lab_clip.ts` dispatches `folio:clip` ({text, contentType, sourceDocId, citekey, page, origin:'CPU AI Lab'}) per slot, per search hit and per Q&A quote; falls back to the system clipboard, and says so, when no listener calls `preventDefault()` | Clipboard Stack listener must call `e.preventDefault()` on accepted clips | PENDING |
| Prompt templates | PARITY | `cpu_lab_prompts.ts`: 6 built-in templates (designs, findings, mechanism, limitations, disagreements, samples) + user templates (save / overwrite by name / delete, sanitised on load); template instructions join the always-on cite-every-sentence rule | | PENDING |
| Custom extraction columns auto-fill | PARITY | `synthesis_matrix.ts` + `matrix_column_fill.ts`: inline "Add extraction column" (name + question, no `window.prompt`); each paper filled with its best-matching sentence from abstract, highlights, boxes, OCR text and notes, with a `p. N` button that opens the page and marks that sentence; empty when nothing matches. "Ask local model" per column answers unchecked cells and keeps an answer only with a quote found in the paper (else marked unverified) | | PENDING |

## Judge round 1 (FAIL) — fixes

- `folio:clip` detail now carries `authors`, `year` and `createdAt` (ISO) besides text, contentType, sourceDocId, citekey, page and origin. Content types are the Clipboard Stack's own (`clip_stack_core.ts` `ClipContentType`: `text | quote | citation | equation | table | image`), so `citation` stays; a `cite` value would be mapped to `quote` by `onClipEvent`.
- Embedding cache key = provider + endpoint + model tag + the model the server reports (llama.cpp ignores the model field); cache and the shown model results are cleared whenever these change or "Search with the embedding model" is switched off (`cpu_lab_wire_chrome.ts`).
- Catalog labels say what the tools are: cue-word stance sort (heuristic), negation/contrast cue check (not entailment), draft sentence template, hashed-vector sub-theme grouping.
- Also: matrix model answers need a 6+-word quote sharing a word with the answer; unverified model answers are tagged in exports; Q&A model citations are checked against the exact passages the model was given; a stream stops when its panel is re-rendered away; partial evidence marks need two content words; the Reader's ✕ clears evidence marks and says so; model servers must be http on 127.0.0.1/localhost ports 11434 or 8080 (the CSP's ports; LM Studio users set port 8080), checked before any request.
- `reader_evidence.ts` sits in the vite `shell-core` layer (leaf, no imports); `matrix_column_fill`, `cpu_lab_model`, `cpu_lab_state`, `cpu_lab_prompts` sit in `shell-services` with the synthesis matrix.

## Judge round 2 (FAIL) — fixes

- Matrix model fill: each answer reloads matrix state and writes only its own cell (`writeMatrixCell`), skips cells the user checked meanwhile, stops if the column is removed, has a Stop button (AbortController passed to the model), fills the papers shown, keeps a sentence-backed value when the model's quote is not in the paper, and reports progress in a `role=status` region.
- Live embeddings: the cache key uses the model each `/embeddings` reply names (query embedded first); a model change mid-search clears the cache and fails the search with a plain message.
- Labels: no "Matryoshka-style" wording for hashed vectors (lab header, Library tooltip); the EmbeddingGemma prefix tooltip is gone for hashed search; gap-finder and related-work catalog entries say "(heuristic)".
- Also: model-fill quotes must match on word boundaries; `matchPct` doc matches its computation; clips the Clipboard Stack refuses go to the system clipboard; the stream word count updates at most twice a second.
- Tests: `tests/unit/cpu_lab_round2.test.ts` (cache keyed on the reported model, mid-search switch, one-cell writes, partial clip accept).

## Judge round 3 (FAIL) — fixes

- Matrix model fill survives re-renders: it aborts only when the matrix pane leaves the page (checked every second, which cancels the running request), re-finds the column button and `#sm-fill-status` at each step, and always re-renders at the end so the button returns to "Ask local model". The unverified-answer branch reads the current cell from storage.
- Live embeddings: every request embeds a fixed probe text; round 4 replaced the exact hash with a reference probe vector: a batch is the same model when its probe has cosine ≥ 0.999 with the reference (GPU batch noise passes, a swapped model does not), and the cache key holds vector length + reference id. A probe that does not match mid-search fails the search and clears the cache. Unit test covers ±1e-4 noise over 70 passages (3 batches). The stale `discoveredModels[0]` fallback is gone.
- Labels: Reviewer #2 "Rel NN%" is now "Similarity 0.NN" (plain hashed word-vector cosine, no added constants) with a tooltip; catalog entries for betweenness, citation roles and Boolean search strings describe what they do; hashed related-work clustering no longer uses the EmbeddingGemma prefix.
- Matrix markup now uses html``/setHtml (raw innerHTML baseline lowered).
- Tests: probe fingerprint and same-name model swap (unit); e2e fill test with a slow stub model: re-render during fill, second fill refused, Stop.

## Remaining gaps vs benchmarks (not claimed)

- scite: no citation-statement corpus (supporting/contrasting citations from other papers); our stance is cue words in your own library, or your local model's judgement.
- ZotAI / Aria (Zotero AI add-ons): no chat over the whole PDF full text beyond indexed passages (abstract, highlights, OCR, chapters).
- Obsidian Smart Connections: no persistent on-disk embedding index; model vectors are cached for the session only.

Tests: `tests/unit/cpu_lab_parity.test.ts` (9), `tests/unit/cpu_lab_stream.test.ts` (5: split SSE chunks, NDJSON, Stop, idle timeout, loopback-only), `tests/unit/reader_evidence_matrix_fill.test.ts` (5),
`e2e/copilot.spec.ts` (5 tests × 10 personas, WCAG audit on every screen, stubbed Ollama on 127.0.0.1:11434).
