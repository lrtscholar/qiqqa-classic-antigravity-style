# Project Guide independent review, round 2

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.4 |
| B Workflow parity and guidance | 9.5 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 9.6 |
| E UX and accessibility | 9.2 |
| F Code quality and tests | 9.5 |

**Hold.** A and E fall below 9.5. Five minor findings, zero blockers. I reviewed `ed1ab8f` against `58e3b46`, including `b7766ba`. The Guide ledger defines parity because the Zotero matrix has no dedicated Guide row. Source paths start in `apps/desktop/src/`.

## Findings

1. **Minor. Editing a guided list drops its source and search filters.** `research_evidence.ts:143,156–171,229–241,273–278`, `research_dialogs.ts:380–382`. In **No claim**, I selected one paper and assigned its only entry. The source changed to All sources, two unrelated entries appeared and Download CSV stayed enabled. In **Needs checking**, checking the only search match cleared the query and offered another note to Save to Notes. No automatic export occurred. Preserve the source ID and query with the guided filter through an edit. If that source has no remaining matches, show zero and disable bulk actions until I change filters. Test both refinements.

2. **Minor. A peer import breaks keyboard focus return.** `browser_library.ts:431–451,479–482`, `main_research.ts:235–238`, `research_shared.ts:22–24`, `ui_modal.ts:74–79`. A peer imported a reference while the Guide was open. The catalog redrew underneath it. Selecting Question correctly blocked the stale editor but left focus on `body`. The replacement Guide button was visible and worked immediately despite the instruction to reopen Studio. Focus the current trigger after the redraw and suggest reopening the Guide when available.

3. **Minor. Review unavailable sources opens below the fold.** `research_brief.ts:225–232,427–428,484–488`, `research_studio.ts:324`. The filter and record were correct. At 1024 × 576 the filter began at y=743, below the scrolling pane’s bottom at y=547. Focus stayed on the Brief tab. Use the existing focused filter selection for this jump, scroll the first result into view and skip the subsequent navigation focus.

4. **Minor. Reopening can hide the selected goal.** `research_guide.ts:99`. With large text, an 85-character project title and a 320 × 400 window, **Prepare to discuss** received keyboard focus at y=417, below the dialog body ending at y=376. The default title also reproduced this at 320 × 320. Allow focus to scroll or call `scrollIntoView({ block: 'nearest' })`. Assert visibility as well as focus.

5. **Minor. A local save can trigger a false peer warning.** `research_studio.ts:70–84`, `research_guide.ts:15,41–42`, `research_shared.ts:26–29`. I delayed one local draft save with a Web Lock, opened the Guide, then released it. Following Review after the save safely rejected the outdated step but blamed another window. Use a neutral project-change message. Keep the snapshot comparison.

## Verification and limits

All six original reproductions passed. Stale Dashboard steps and merged drafts respected the latest project. Paper choice cleared old searches and comparisons. Cancelling a decision restored Edit brief. Both guided lists stayed empty at global completion with bulk actions disabled. Completed checks left one review per goal.

All four pinned Node 22 Guide tests and ten supplied serial Chrome cases passed. I ran 13 additional scenarios in each of Mateo and Arthur against the pinned production preview, 26 runs in total. These included observational checks that exposed the findings. I also verified empty-library routing for all six goals, uncovered papers, topics, contested claims, sample labels, escaped titles, idea capture, recall counts, decision links, export previews and recovery of conflicting drafts as separate projects. No page errors or external requests appeared in those probes. I did not rebuild, run the full suite or test a native WebView or screen reader.
