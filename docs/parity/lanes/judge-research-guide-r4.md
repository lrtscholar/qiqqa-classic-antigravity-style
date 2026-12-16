# Project Guide and drill-downs · Independent review, round 4

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.3 |
| B Workflow parity and guidance | 9.6 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 9.3 |
| E UX and accessibility | 9.6 |
| F Code quality and tests | 9.5 |

**Hold.** Zero blockers. A and D fall below 9.5. All five round 3 repairs held. Two other guided actions accepted superseded evidence while waiting for a write lock. Both reproduced in Arthur and Mateo. I compared `f2376be` with `51ef470` against the Guide ledger because the Zotero matrix has no Guide row. Source paths start in `apps/desktop/src/`.

## Findings

1. **Major. A withdrawn source check survives in a new vault note.** `research_guide.ts:28–31`, `research_brief.ts:323–337,399–415,427–429`, `main_research.ts:69–82`, `knowledge_productivity_suites.ts:100–102`. In Make a decision → Prepare a copy, I chose checked entries, held `folio-home-knowledge-writes` and selected Save to Notes. Once the write queued, a second window unchecked the source and saved. The preview cleared and asked me to review the latest version. Releasing the lock still created a note containing the withdrawn passage marked checked. The brief checks validity before calling Notes, then omits the verifier at insertion. Pass the preview generation, project and source checks through the existing Notes verification callback. Keep delivery busy until insertion resolves. Test a withdrawal while queued and assert the vault stays unchanged. This was a local copy with no external disclosure.

2. **Major. An old answer marks a revised passage recalled.** `research_practice.ts:108–127`, `research_studio.ts:285–292`, `research_project.ts:335–341,373–384`, `research_brief_core.ts:45–51`. In Prepare to discuss → Recall without looking, I answered and revealed an unpracticed entry. With `folio-research-projects` held, I queued a peer’s correction of the same passage, then rated the original Recalled. On release the correction persisted alongside the old answer. Studio reported every passage recalled. The initial check precedes the lock and the reviews array was empty before and after the correction. Compare the rated entry with its displayed version inside the project write, reject a changed or removed entry and retain the answer for review. Test both write orders.

## Verification and limits

All 41 selected Node 22 tests and all 25 supplied Guide and handoff cases in Arthur passed. The 3 GiB memory gate prevented the supplied Mateo rerun. I ran four additional probes per profile, eight runs total. All six goals passed keyboard and contrast checks with large text and Deep Ocean. Minimum button size was 32 CSS pixels. No horizontal Guide overflow appeared at five widths from 320 to 1,024 pixels. Inspect selected the uncovered paper. A 28-entry probe verified the prompt across pagination, retained list size and exact unassigned jump. No page errors or external requests appeared in the probes.

The two-window chooser protected both forms and follow-ups (`research_studio.ts:186–242,253–269`, `research_brief.ts:209–223`). Entries retained scoped CSV and Notes output across view changes, disabled bulk actions after removal and linked only matching papers (`research_evidence.ts:173–193,269–276,309–339,362–374`). Project papers reset stale filters (`research_dashboard.ts:217–224`, `research_papers.ts:150–153`).

I used the supplied production preview, one Chrome worker, disposable storage and simulated clipboard. I did not rebuild, run full suites, exercise a native WebView or use a screen reader.
