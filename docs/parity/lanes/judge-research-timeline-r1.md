# Evidence timeline · independent review, round 1

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.2 |
| B Workflow parity and insight integrity | 8.7 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 8.3 |
| E UX and accessibility | 9.1 |
| F Code quality and tests | 9.0 |

**Hold.** Zero blockers. A, B, D, E and F fall below 9.5. I compared `25e8a16` with `51ef470`. The Zotero matrix has no dedicated evidence timeline row, so I used the timeline ledger and the source-link expectations in `docs/zotero/GAP_MATRIX.md:76`. Paths below start in `apps/desktop/src/`.

## Findings

1. **Major. Equal counts have different areas.** `research_timeline.ts:44–51`, `styles/research_timeline.css:47–52,80–81,99–125`. At both 320 and 375 CSS pixels, the All roles row for 2001, 2021, 2022 and Unknown showed 1, 1, 2 and 1 sources. Measured circle diameters were 26.27, 26.27, 37.15 and 32.53 pixels. Unknown gave one source 53% more area than a dated column. The square SVG scales to its auto-sized column. Give every mark the same square viewport and sufficient cell width. Assert rendered area ratios across differently sized headers.

2. **Major. Queued Notes and flashcard writes preserve obsolete passages.** `research_timeline.ts:317–331,344–356`, `research_evidence.ts:146–149`, `main_research.ts:68–95,261–262`, `knowledge_productivity_suites.ts:100–107`. I held the Home/Knowledge lock, queued each action separately, removed the selected evidence from saved project data and released the lock. Both destinations stored the removed passage. In another run I changed an imported source’s title and year in IndexedDB while Notes waited. CSV correctly refused the changed source, but Notes saved the old title and period. Changing cells while waiting also saved the previous selection. Two clicks queued two identical notes because busy cleared before completion. Reuse `research_shared.ts:44–62`, forward its verifier through Notes and cards into the destination lock, and keep each action busy until the write settles.

3. **Major. Task and comparison dialogs outlive their evidence.** `research_timeline.ts:333–340`, `research_dialogs.ts:395–421`, `qiqqa_start_hub_state.ts:392–400`, `research_ideas.ts:73–80`, `research_project.ts:329–337`. Removing the sole selected entry before submitting still created “Review 1 entry” with its citation key. In a second tab I removed A’s only passage while the comparison editor was open. Saving linked both papers, then the refreshed chart showed an empty A and disabled Compare. Recheck the displayed project, selected entries and source versions at each commit. Preserve typed text and surface a conflict.

4. **Major. An unavailable source offers an unsavable idea.** `research_evidence.ts:107–113,143–145`, `research_ideas.ts:79–80`, `research_studio.ts:287–291`. The unavailable Method entry exposed Explore an idea. After typing, Save idea failed because its missing document ID was mandatory. Offer an explicitly unlinked idea or explain the need to restore the source before allowing entry.

5. **Minor. Visiting another timeline erases the first project’s filters.** `research_timeline.ts:36,70–73`, `research_evidence.ts:166–175`. Returning to the first timeline changed one selected monthly claim entry to all 14 entries by publication year. Store coordinates per library and project as the Entries view does. Recompute each selection against the latest evidence.

6. **Minor. The comparison question is read-only.** `research_timeline.ts:335–337`, `research_ideas.ts:60–62,73–75`. The generated question appears in a paragraph above a blank idea field. Prepopulate an editable question and save the revision while keeping both groups’ provenance.

## Verification and limits

Six Node 22 timeline tests passed. All four supplied Playwright cases passed serially in Mateo and Arthur, eight runs using in-memory fixtures and streamed CSV. Additional disposable Chrome checks covered actual BibTeX import, UTC rollover, invalid dates, exact claims, overlapping groups, a vanished claim, keyboard and focus, 320–1,440 pixel layouts, page 2 in Reader, flashcard deduplication, selected Calc rows, CSV formula escaping and delayed writes. No page errors or external requests were observed. I used the pinned production preview. I did not build, run the full suite, test native WebViews, use a screen reader or launch a separate office application.
