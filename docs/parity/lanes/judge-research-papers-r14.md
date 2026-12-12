# Research Studio Papers and Reader · Independent review, round 14

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.1 |
| B Parity and lane promises | 9.2 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 9.0 |
| E Usability and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Fail. Two major findings, one minor and zero blockers.** Every category must reach 9.5. I reviewed `36f7245` against `51ef470`. TypeScript paths start at `apps/desktop/src/`.

1. **Major. A fresh report exports an annotation removed by a peer.** I underlined “Original paper A” in Reader, received `mark-0`, and confirmed the report showed two current highlights. After reload I simulated a synced deletion by omitting only `mark-0` from the live native response. The response retained the peer annotation and a previous-file row. I regenerated the report from Library. Markdown and Word still included the removed passage. JSON exported IDs `mark-0` and `peer`. No error appeared. This exposed deleted material in exports without writing it back to the vault.

   `crates/folio-app/src/engine_desktop_docs.rs:468–478` reads live rows. `crates/folio-store/src/annotations.rs:122–141` excludes deleted rows entirely. The peer replay test demonstrates this result at `crates/folio-app/src/tests_attachments.rs:602–633`. Yet `reader_annotation_changes.ts:136–148` reinserts an acknowledged local mark when its ID is absent. `apps/desktop/tests/unit/reader_annot_core.test.ts:121–133` supplies an explicit tombstone that this query never returns.

   Distinguish a successful live native read from local-only mode. Exclude missing acknowledged IDs from current exports. Preserve local comments separately for recovery. Test an absent ID after reload across the viewer, Word, Markdown and JSON, then restore it and verify one row.

2. **Major. Papers misses saved peer evidence and offers Capture on the stale highlight.** On a cold open, Papers → Annotations said “No notes or highlights saved for this paper.” The same PDF’s Library report showed the full synced peer passage and comment. After opening Reader and adding an underline, Papers listed only the underline. After the deletion in finding 1, Capture still saved that removed underline as new Evidence, labeled “Highlight · p. 1” and “Needs checking”.

   `main_research.ts:254` and `research_papers.ts:216–220` pass only local extras. `research_papers_core.ts:203–230` enumerates those marks and `research_papers_detail.ts:95–104,186` decides availability and emptiness from them. Read live annotations for displayed native papers, check library and file identity, and combine them by ID with local details without changing Reader overlays. Keep drafts visible but ineligible. Surface read errors and revalidate before Capture. Test a peer-only quote, its separate comment, a deletion and a retry.

3. **Minor. Select All silently omits untagged passages.** I used one untagged paper with one tagged and one untagged current vault highlight. With no tag selected, Markdown contained both comments and passages. Select All removed the untagged pair. The dialog promises a complete report for either choice (`qiqqa_annotation_report.ts:93,174–178`). The filters treat all selected tags as a restriction (`204–225,305–320`). Normalize an all-selected set to the unrestricted state for both document and annotation filtering, or explicitly label the action as tagged-only. Test untagged evidence alongside tagged evidence.

## Verified

Round 13’s original failure passed. Cold and mixed reports preserved the complete long quote, comment and page. A missing insert receipt remained unclaimed while the saved library row appeared once. Failed and mismatched reads stopped export (`main_doc_detail.ts:133–154`). Cold PDF and EPUB invalid locators, EPUB retry and chapter correction passed. A separate cold report probe retained the EPUB CFI and opened chapter 3 at spine index 2 (`reader_annotation_changes.ts:107–111`, `main_workspace.ts:421–432`).

I ran six targeted Chrome cases, four additional probes and 49 passing Node 22 unit tests. Scoped whitespace checks passed. Chrome used isolated storage, synthetic files, simulated desktop commands, intercepted exports, muted audio and the loopback production snapshot on port 45816. External requests and system clipboard access were blocked. Rust review was static. No installed app, build or full suite ran.
