# Project Guide handoffs · Independent review, round 6

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.7 |
| B Workflow parity and guidance | 9.7 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 9.6 |
| E UX and accessibility | 9.6 |
| F Code quality and tests | 9.7 |

**Pass.** Zero blockers, majors or minors. I reviewed the Guide and Practice handoffs at Studio `f4599be`, including `2d9d71e` and the ledger `5445da8`. The Guide ledger defines the intended workflow. The Zotero matrix does not specify this project guide. Code references below are relative to `apps/desktop/src`.

## Findings from round 5

1. **Resolved. A correction before the rating click no longer hides the answer.** `research_practice.ts:80–103,125–160,191–205` verifies the displayed project without replacing the form. A rejected rating before or during the write announces the failure and focuses Review latest evidence. Select answer selects the original text. After explicit review the corrected passage has a blank answer and an earlier answer is separately readable. `research_studio.ts:276–311` and `research_project.ts:335–378,390–402` also check the saved entry and protect other ratings.
2. **Resolved. A pending flashcard cannot import a corrected passage under its previous text.** `research_practice.ts:86,128–133,161–190` freezes the displayed source, blocks overlapping actions and supplies the same freshness check to the destination. `main_research.ts:88–100`, `knowledge_productivity_suites.ts:105–109`, `knowledge_state.ts:110–128` and `knowledge_store_lock.ts:39–51` pass that check through the Knowledge writer. `knowledge_legacy_bridge.ts:188–211` preserves existing card IDs and review history. A rejected insertion leaves the deck unchanged. A new attempt can create the corrected card.

## Verification and limits

- I ran 78 serial Node 22.24.0 checks in the Guide, Practice, Studio, Brief, Knowledge writes and Knowledge legacy bridge files. All passed. Four Practice cases exercised both timing orders and the changed source and passage paths.
- I ran six additional in-memory probes against the Practice handlers and Knowledge writer. All passed. They covered removing an entry while its card waited, leaving the panel during insertion, overlapping ratings and card creation, a concurrent project title edit, disappearing project storage and preservation of a previously edited card with the same ID.
- I traced the six goal routes in `research_guide_core.ts:25–92` and `research_guide.ts:13–105`. I inspected the new two-window assertions in `e2e/research_guide_handoffs.spec.ts:256–325` and the prior write-order checks at lines 328–383. Browser checks belong to the integration pass. My tests used simulated controls and in-memory storage. I did not run Chrome, a native WebView, a screen reader, a build or the full suite.
