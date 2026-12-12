# Papers evidence integrity · Independent review, round 15

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.6 |
| B Parity and lane promises | 9.5 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 9.7 |
| E Usability and accessibility | 9.5 |
| F Code quality and tests | 9.6 |

**Pass. All three round 14 findings are resolved. Two minor findings remain, with zero majors and zero blockers.** I reviewed `69059fc` against `51ef470`. Frontend paths below start at `apps/desktop/src/`.

1. **Minor. Papers misrepresents two kinds of classic Qiqqa annotations.** I supplied a current-file region with a page and coordinates but no quote or body. Markdown showed “Highlight · Page 1”. Papers said “No notes or highlights saved for this paper.” Adding a standalone rectangle note let me capture its exact text and page, but Evidence recorded “Highlight comment”. These are real import formats (`crates/folio-import-qiqqa/src/library_import.rs:261–282,301–319`). The report retains the kind (`reader_annotation_changes.ts:134–139`). Papers drops empty strings and assumes every body is a highlight comment (`research_papers_core.ts:220–239`, `research_papers_detail.ts:192–194`). Preserve the native note kind and display a page link with a “No saved text” label for a region without text. Keep Capture unavailable on that region. Test both importer shapes through the viewer and Papers.

2. **Minor. The native annotation pager loses keyboard focus.** With 14 saved passages I focused Next annotations and pressed Enter. Rows 7–12 appeared, but focus moved to the document body. Tab returned to Open reader. Advancing to the last page also lost focus. The pager lookup runs while only the loading message exists, and the completed render restores section buttons alone (`research_papers.ts:223–248,445–449`, `research_papers_detail.ts:179–189`). Restore the requested enabled pager button after the current read finishes, falling back to Previous on the last page. Test this with a delayed read and respect any intervening focus change.

## Verification

- After a reload with the acknowledged ID absent from live rows, the fresh viewer, Markdown, Word and JSON omitted the deleted underline. Local recovery data survived. Restoring the ID brought back one copy (`main_doc_detail.ts:109–156`, `reader_annotation_changes.ts:123–164`).
- Cold Papers recovered from a refused read, separated the peer passage and comment, and saved the comment with the correct document, page and PDF identity. Deletion before Capture prevented editing. Deletion before Save preserved the interpretation and wrote no evidence. An independent probe changing only the version also blocked Capture (`research_papers_core.ts:200–205`, `research_papers.ts:252–276`, `research_dialogs.ts:397–405`).
- Select All and no filter each retained both tagged and untagged passages and comments. The mixed report still restricted results for a subset of tags (`qiqqa_annotation_report.ts:204–228,308–323`).

All seven pinned `e2e/native_annotation_report.spec.ts` cases passed. I ran three additional Chrome probes and 52 passing Node 22 tests across `reader_annot_core`, `research_papers` and `research_papers_files`. Scoped whitespace checks passed. Chrome used disposable storage on the production snapshot at loopback port 45825, simulated IPC, synthetic PDFs and intercepted exports. External requests and system clipboard access were blocked. Rust review was static. No installed app, build or full suite ran.
