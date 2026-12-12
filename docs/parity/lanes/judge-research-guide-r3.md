# Project Guide and drill-downs · Codex independent review, round 3

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.8 |
| B Workflow parity and guidance | 9.1 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 9.2 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Hold.** Zero blockers. A, B, D, E and F fall below 9.5. I compared `364e5bb` with `51ef470`. The Guide ledger defines the workflows because the Zotero matrix has no dedicated Guide row. Paths start in `apps/desktop/src/`.

## Findings

1. **Major. Saving a guided edit silently opens another project’s evidence.** `research_dialogs.ts:361,369–371`, `research_project.ts:286,311–312`, `research_studio.ts:141–144,176–178`, `research_evidence.ts:164,181,257,308–311`. In Alpha’s **No claim** list I narrowed to one source and search match, opened Edit, switched a peer to Beta, then assigned the last claim. Alpha received the correct edit. The only message was “Updated the evidence.” The list switched to Beta’s **All evidence** and the CSV I downloaded contained Beta’s unrelated entry. Saving Alpha’s decision likewise moved focus to Beta’s brief (`research_brief.ts:64–66`). Keep the original project identity through refresh. If the active project changed, identify where the edit was saved and return to a focused project choice before enabling another project’s actions. Cover both forms with two-window tests.

2. **Major. Follow-up links bypass the stale-project check.** `research_brief.ts:209–223`, `research_dashboard.ts:162–164,190–192`, `research_evidence.ts:153–158`, `research_studio.ts:141–144,185–188`. After Guide → Review → Both sides, a peer selected Beta. **Inspect claim** on Alpha opened Beta’s unfiltered evidence instead of the requested claim. **Read next → Inspect** opened Alpha’s paper under Beta. Neither warned. Apply `canFollowStep` from `research_shared.ts:21–36` before changing map state or navigating from these controls. On mismatch refresh and restore focus to a live control.

3. **Major. Entries clears a filtered export even when already selected.** `research_evidence.ts:220–227,245–257,304–311`. In **Needs checking** I selected one paper and searched to one entry. Enter on the pressed **Entries** button erased all three filters. My subsequent CSV grew from one row to four, including checked evidence. A Claim map round trip did the same. Space on **Entries** after removing the final matching source re-enabled unrelated exports. Ignore activation of the current view and retain list filters separately from the map until explicitly cleared. Assert CSV contents and disabled bulk actions after both paths. No download was automatic.

4. **Minor. Project papers opens the library or a stale search.** `research_dashboard.ts:148,162`, `research_papers.ts:53–54,148–151`. The queue’s **Project papers** showed six library papers for a three-paper project. With a previous no-match query it showed zero. Pass an explicit Project scope with fresh filters and comparison state. Preserve ordinary Papers tab memory.

5. **Minor. A filtered claim prompt links hidden papers.** `research_evidence.ts:255–263,280–287`, `research_ideas.ts:50–61,71–77`. With one unchecked paper visible, the question used a hidden checked counterexample and the saved idea linked both papers. The editor did show both titles. Use the filtered claim group for the question and links, or explicitly label the action as covering all papers in the claim.

## Verification and limits

All 30 pinned Node 22 tests and 30 supplied serial Chrome cases passed, including 18 Guide and 12 Studio runs. I ran 14 additional scenarios in each of Mateo and Arthur, 28 runs including observations. Both profiles reproduced the findings. The earlier fixes held on their original paths, including scoped edits, missing-source focus, catalog reload, local-save messaging and stale direct steps.

All six goals passed keyboard and contrast checks. Large text at 320–1,040 CSS pixels showed no horizontal Guide overflow. Button dimensions were at least 30 pixels. I verified escaped titles, empty-library routing, uncovered papers, topic intersections, contested claims, recall counts, decision links, Home tasks and export preview. No page errors or external requests appeared in the additional probes. I used disposable data and the `3b419df` preview. Only tests and documentation changed through `364e5bb`. I did not rebuild, run the full suite, test a screen reader or exercise a native WebView.
