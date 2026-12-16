# Project Guide independent review · round 1

| Category | Score / 10 |
| --- | ---: |
| A · Correctness | 8.6 |
| B · Workflow parity and guidance | 9.1 |
| C · Guardrails and security | 9.8 |
| D · Data safety and sync | 9.6 |
| E · UX and accessibility | 9.1 |
| F · Code quality and tests | 9.2 |

**Hold.** Zero blockers. A, B, E and F fall below the required 9.5. Scope covers `bbdd1fc` integrated at `d93feb0`, with base `58e3b46`. The lane ledger defines these workflows. The Zotero matrix has no dedicated Project Guide row. Paths below start in `apps/desktop/src`.

## Findings

1. **Major · Dashboard silently switches projects.** `research_dashboard.ts:194–202`, `research_studio.ts:140–142,184–187`. With Alpha showing one pending entry, a peer selected Beta. Clicking Alpha’s **Check evidence** then opened Beta’s empty Evidence page without warning in both Chrome profiles. No data changed. Apply the Guide’s project and library checks to each dashboard next step. On mismatch, explain the change, refresh Overview and restore focus. Add a two-window dashboard regression test.

2. **Major · The Guide can open an outdated editor.** `research_guide.ts:16–23,46–48`, `research_studio.ts:81,168`. A peer changed the question while Writing was open. Saving a local draft merged successfully and copied the latest timestamp onto the old in-memory question. **Refine your question** passed the timestamp check and displayed the previous question. A subsequent save correctly reported a conflict and retained both the peer’s saved question and the attempted edit. Compare the full relevant snapshot before opening and following steps. Refresh stale state while preserving pending drafts and editor conflict checks.

3. **Minor · Paper selection can open an empty search.** `research_guide.ts:37–40`, `research_papers.ts:146–149`. **Choose a paper** restored Project scope and a previous no-match query despite six library papers. Add an explicit one-time Library destination that clears filters and comparison. Keep ordinary Papers navigation unchanged.

4. **Minor · Cancelling a decision loses keyboard focus.** `research_studio.ts:204,308,323`, `research_brief.ts:483`, `ui_modal.ts:24,79`. The old trigger disappears when the section renders. Escape from the decision editor left focus on `body` in both profiles. Focus the new Edit brief button before opening the editor and assert focus after cancellation.

5. **Minor · Finishing claim assignment broadens the list.** `research_evidence.ts:163–166,236,273–279`. Assigning two remaining notes changed the filtered count from two to one to all five, enabling bulk actions on the full set. Keep the active No claim filter visible at zero, show completion and let the user choose All evidence.

6. **Minor · Repeated review steps.** `research_guide_core.ts:53–57,84–86`, `research_guide.ts:33`. With all entries checked, Draft, Decision and Discussion each offered two differently labelled steps opening the same Brief review. Combine them or focus Follow up for evidence and the brief itself for conclusions.

## Verification

All three Guide unit tests passed on Node 22. All six supplied Playwright cases passed against the fixed production snapshot in disposable Mateo and Arthur Chrome profiles. Nine additional scenarios included four repeated in Arthur. The empty-library probe used the palette after opening a new library and verified its actual library tab. All six goals offered import.

Confirmed exact uncovered-paper selection, topic and contested-claim routes, sample and missing-source warnings, escaped markup, recall counts, decision link preservation, conflict handling and one-time export previews. No external requests or page errors appeared in the completed probes. Large Deep Ocean text at 320–1,024 CSS pixels showed no horizontal Guide overflow. Buttons measured at least 32 × 30 pixels. Keyboard traversal and Guide dismissal worked. No installed WebView, screen reader, full suite or build was exercised.
