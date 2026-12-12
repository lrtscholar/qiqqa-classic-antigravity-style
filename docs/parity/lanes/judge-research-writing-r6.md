# Project Writing independent review, round 6

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.4 |
| B Lane promises | 8.9 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 7.6 |
| E UX and accessibility | 9.1 |
| F Code quality and tests | 9.2 |

**Fail. Six blockers and two major findings.** I compared `efd4a14` with `58e3b46`, including `1d1f20f`. All seven round 5 reproductions passed. The following failures affect other routes through the same workflows, including existing export code. TypeScript paths start at `apps/desktop/src/`.

1. **Blocker. A single-paper excerpt links to the wrong paper after key reuse.** `knowledge_clip_targets.ts:50–88`, `literature_source.ts:48–49,62–74`, `note_sources.ts:60–65`. I sent one `doc-fsrs` clip to Obsidian, renamed the paper to `Changed2025`, then assigned its former key to `doc-asreview`. The note header still targeted the original. The generated link under the quotation and its outgoing PDF button targeted the second paper. Bind each generated attribution to its library and document ID even when appending to existing literature notes.

2. **Blocker. Project draft loses quotation boundaries.** `main_clip_stack.ts:88–108`, `research_writing.ts:343–346,436–445,596–600`, `main_research.ts:140–142`. I inserted a Reader clip from `doc-asreview` with Ctrl+Shift+V and Plain joined, then chose Send to Writer. Renaming a different paper changed the literal example `[@ye2022stochastic]` inside the passage to `[@Changed2025]`. Validate clip ownership and persist the captured ranges through project edits, undo, Notes and Writer transfers.

3. **Blocker. Rejecting a deletion restores text without its source protection.** `office_writer_track.ts:103–122,194–198`, `office_writer.ts:774–776`, `writing_ranges.ts:167–175`. I sent the same clip straight to Writer, deleted it including the preceding paragraph break with tracking on, then rejected the deletion. The text returned, but `captured` was absent. Renaming the paper rewrote the quotation. Store the removed ranges relative to each tracked deletion and restore them with its text.

4. **Blocker. Markdown parsing changes measured values.** `writing_citations.ts:103–108,123–125`, `office_writer_core.ts:505–506`, `office_docx.ts:204–213`, `word_transfer.ts:16–25,52–58`. A Plain joined passage beginning `> 0.5 mg/kg` became `0.5 mg/kg` in preview, Writer DOCX and Quick Word. Preview and DOCX also removed both multiplication signs from `a * b * c`. Distinguish generated formatting from source characters before parsing block and inline Markdown.

5. **Blocker. Native Quick Word export rewrites protected examples.** `office_word_pane.ts:114,313–319`, `crates/folio-office/src/lib.rs:309–330`, `crates/folio-app/src/engine_desktop_office.rs:181–220`, `crates/folio-publish/src/lib.rs:369–377`. Formatting defaults on. Rust drops the captured ranges, scans even quotations and tables, then replaces every matching token in document XML. Format verified occurrences before serialization. Test literal and authored occurrences of the same key together. This finding is from code inspection.

6. **Blocker. IEEE numbers disagree with the references.** `word_citations.ts:9–23`, `office_word_pane.ts:269–275`, `main_tab_incite_expedition.ts:49–64`, `main_publish_view.ts:24–34`. InCite reformatted Ahrens, Ye, Ahrens placeholders as [3], [1], [3]. Quick Word’s numeric preview listed [1] Ahrens and [2] Ye. Add Bibliography appended all six library papers. Use one ordered list of cited document IDs for formatting, preview, bibliography and export.

7. **Major. Writer’s clipboard picker loses inserts.** `office_writer.ts:685–690,707–712`, `main_clip_stack.ts:88–109`. The Structured Abstract showed the pasted text and reported success. Switching to preview and back erased it. Ordinary typed input saved. The body detached on blur and offered a manual paste. Save the abstract on input, preserve captured ranges and keep the target mounted while the picker is open.

8. **Major. Reject cannot restore a whole paragraph without its separator.** `writing_changes.ts:14–29,38–47`. Deleting only the final paragraph’s text and immediately rejecting produced “Location changed.” Both contexts were empty. Include adjacent line breaks and neighboring text when anchoring deletions.

**Verification.** All 221 focused Node 22.24.0 tests and seven production Chrome cases in `writing_provenance.spec.ts` passed. I also ran independent probes on port 45714 with disposable profiles, Reader events and an in-memory clipboard, inspected unzipped Writer DOCX, and verified a two-paper note suppressed links in a second catalog with a matching key. No native runtime, build, full suite or other personas.
