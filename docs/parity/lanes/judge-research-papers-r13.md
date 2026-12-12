# Research Studio Papers and Reader · Independent review, round 13

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.1 |
| B Parity and lane promises | 9.2 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 9.2 |
| E Usability and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Fail. One major finding and no blockers.** Every score must reach 9.5. I reviewed `c4c8fd6` against `51ef470`, focusing on the four round 12 failures. All four passed their original scenarios. TypeScript paths start at `apps/desktop/src/`.

1. **Major — The replacement Markdown export drops confirmed vault annotations and defeats the recovery advice.** In simulated desktop Reader I opened a PDF with a saved page-one annotation from another device. I unchecked Abstract and left the tag filter empty. The first Markdown file contained “Exclude this.” and “Synced peer note”. I opened the same paper from the report and underlined “First result.”. After the vault confirmed that insert, regenerating the report showed “Highlights (1)” and exported only the new underline. A separate vault-only quote ended at character 120 with “The study found no ”. The export dropped “significant difference at twelve months.” and the page number.

   I also simulated a committed insert with a missing receipt. After reload the Reader told me to check the library report. The detail response contained the saved annotation, yet the report and Markdown contained no highlights. The draft correctly stayed out of Papers Capture. There was no way to verify the vault save through the suggested report.

   The old Markdown path queried saved annotations (`crates/folio-app/src/engine_research.rs:404–418`). The new path exports the viewer’s text snapshot (`main_workspace.ts:421–433`). That snapshot receives native rows as shortened margin text (`main_doc_detail.ts:46–56`). Any local highlight, including an unconfirmed draft, suppresses all those rows (`qiqqa_annotation_report.ts:292–307,336–343`). The recovery message points straight back to this report (`qiqqa_reader_layout.ts:31–37`). The marks remained in the simulated vault.

   Fetch full native details for the selected documents before filtering. Check library and file identity, merge confirmed annotations by native ID and retain full quotes, comments and locations. Count and export the resulting filtered rows once. Keep unconfirmed drafts separate and provide a reliable way to inspect the saved rows without inserting another copy. Test mixed local and synced marks, a long quote and a missing receipt.

## Round 12 verification

- **Export and count.** Markdown and Word honored paper, tag and abstract choices. Cancel issued only the save dialog call. A subsequent Save wrote the filtered content. A confirmed underline alongside a rejected page counted once and exported only the confirmed passage (`main_actions.ts:363–385`, `qiqqa_annotation_report.ts:439–442,482–490`).
- **EPUB.** Chapter three kept the second occurrence of “same phrase” and both fragments of a cross-paragraph selection after navigation. Restyling and deletion from the second fragment preserved the neighboring mark (`epub_reader.ts:114–158`, `qiqqa_reader_epub.ts:53–109`).
- **Rejected insert.** After reload Papers blocked Capture on page two. Retry sent only that page, kept the first native ID and restored Capture (`main_reader_annotations.ts:26–65`, `research_papers_detail.ts:95–104`).

**Checks.** Six targeted Mateo Chrome tests and 52 focused Node 22 tests passed. Four additional Reader probes examined the actual Markdown passed to the simulated file writer. I used a disposable profile, synthetic documents, blocked external requests and the pinned production bundle on loopback port 45799. The scoped whitespace check passed. Rust review was static. No installed app, rebuild, full suite or system clipboard access.
