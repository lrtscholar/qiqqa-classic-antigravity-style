# Research Studio project guide

Branch `codex/research-guide` into `codex/research-studio`. Implementation under review.

| Area | Status and files |
| --- | --- |
| Entry and wayfinding | `main_palette.ts` and `main_research.ts` open the same guide as the Studio toolbar. The classic Home and F1 shortcuts keep their behavior. The guide remembers the last goal only for the current project in this window. |
| Six goals | `research_guide_core.ts` and `research_guide.ts` use real reading, evidence, recall, writing and brief counts. No completion grade, auto-import, autoplay, remote request or required step order. An empty library offers import. Missing sources and sample papers are identified. |
| Direct actions | `research_studio.ts`, `research_dashboard.ts`, `research_shared.ts`, `research_evidence.ts` and `research_brief.ts` lead to individual papers, topic intersections, the claim map, exact lists of unchecked or unassigned entries, decisions, exports and more. A stale step cannot silently switch projects. Decision prompts are a preview until saved. |
| Readability | `research_dialogs.ts`, `styles/research_guide.css` and `styles/research_studio.css` match dialog headers to the Studio palette. Labels, tab order and focus return use the existing modal. Each step has a button and a text description. Goal selection is exposed with `aria-pressed`. |

## Design research

The [GOV.UK task list](https://design-system.service.gov.uk/components/task-list/) informed the free choice of order and visible progress beside an action. The [CEBMa checklist for applying evidence](https://cebma.org/assets/Uploads/Checklist-APPLY.pdf#page=1) informed connections between context, alternative choices and the decision brief. These are design references. No external code, fonts or form contents are included.

## Local checks

- Production TypeScript and Vite build. 29 Node tests covering guide routes, project and brief behavior, and dependency layers.
- Six production Chromium cases in `e2e/research_guide.spec.ts` across Mateo and Arthur. Keyboard opening, changing goals, Escape and focus return, cancelling a decision and previewing export leave saved state alone. The dashboard replaces a remembered map with pending checks and keeps the filter after verification. A second window cannot redirect an old step to its new project.
- Checked the guide in isolation at 375, 512, 760 and 1,040 CSS pixels with large text and Deep Ocean. No horizontal overflow. On narrow screens the numbered list scrolls inside the dialog.
- The guide's counts reflect a saved project. No scientific judgment or quality assessment is inferred from those counts.

## Round 1 fixes

- The Guide checks displayed project content against the saved project before opening and before acting. Dashboard shortcuts perform the same check. A peer edit or switch brings the user back to the latest view with a message and keyboard focus. An independently saved draft stays in place.
- Choose a paper opens an unfiltered library for that visit. Returning to Papers through the ordinary tab still restores filters. Escape from the decision editor returns to Edit brief.
- A completed No claim or Needs checking list stays empty, with bulk actions disabled and a route to All evidence. The Guide offers one brief review per goal after checks are complete.
- Updated `research_shared.ts`, `research_guide*.ts`, `research_dashboard.ts`, `research_studio.ts`, `research_papers.ts`, `research_brief.ts` and `research_evidence.ts`. Added unit and browser regression cases. The production build and 31 targeted unit checks passed. The five Guide cases ran under all ten Chrome personas, all 50 passed. A second independent review is pending.

## Round 2 fixes

- Kept the source and search term along with the role or review filter after editing evidence. Completing an assignment never substitutes another paper for an export. An empty result disables all three bulk actions and offers Clear all filters.
- Restored focus to the current Guide trigger after a catalog reload. Reopening a goal and jumping to unavailable sources now scroll the focused control into view. Pending local saves give a neutral project change message.
- Updated `research_evidence.ts`, `research_guide.ts`, `research_brief.ts`, `research_studio.ts` and `research_shared.ts`. Extended `research_guide.spec.ts` for the five cases and made `research_studio.spec.ts` select All evidence explicitly before requesting a CSV of a newly assigned note.
- Node 22 production build, 30 selected unit checks and 30 Guide and Studio cases across Arthur and Mateo passed. This pass used Chrome with disposable storage. The [round 3 review](judge-research-guide-r3.md) found five further issues.

## Round 3 fixes

| Finding | Resolution |
| --- | --- |
| 1. A peer switches projects during an edit | Done. Evidence and brief saves still update the project that opened the form. Studio names the saved project, keeps the peer’s selection and focuses a project chooser before showing any other project’s tools. Opening a project is an explicit action. A stale choice cannot restore a project archived elsewhere. |
| 2. Follow-up links | Done. Studio checks the displayed project before choosing a claim, inspecting a paper or opening an editor. Review and export use the same project identity, including during catalog redraws. A change within the same project refreshes the view and returns focus to a live control. The original overview shortcuts keep their focus behavior. |
| 3. Entries and exports | Done. The Entries view keeps each project’s filter, source, query and page size in this window. Activating the current view has no effect. Returning from Claim map, Timeline, another project or an edit preserves the selection. A removed source stays visible with zero results. Notes, Calc and CSV remain disabled with no matches. Studio checks the selection and sources again before delivery, including inside the Notes write lock. |
| 4. Project papers | Done. The reading queue opens a fresh Project scope without a previous search, comparison or sort. Browse papers opens the library. Ordinary Papers tab visits restore the last view. |
| 5. Filtered questions | Done. Each Entries prompt and its paper links use the same filtered claim group. Pagination indicates when a prompt includes further matching entries. The Claim map labels the scope of its whole-claim actions. |

Commit `8d3473a` updates `research_studio.ts`, `research_project.ts`, `research_shared.ts`, `research_dialogs.ts`, `styles/research_studio.css` and the Guide, Dashboard, Papers, Evidence, Map, Brief, Atlas, Charts, Topics, Ideas and Practice handlers. Timeline keeps its own selection. No new persisted keys, dependencies, network requests, library mutations or changes to PDF ownership.

### Verification and limits

- Windows, Node 22.24.0, TypeScript and production Vite build passed. The core bundle measured 496,032 bytes. All 55 shipped npm packages passed the license check.
- `tests/unit/research_studio.test.ts` adds checks for inactive-project edits, unchanged timestamps, intersecting filters and delayed transfers. The 76 targeted Node checks passed, including HTML and layer checks.
- The final serial Node run passed all 1,245 unit tests. An earlier repeat missed three Journal Radar timing thresholds. All five timing checks passed in isolation and on the final run without changes to Journal Radar.
- `e2e/research_guide_handoffs.spec.ts` adds 16 workflows. All 32 serial Chrome runs across Mateo and Arthur passed. These exercise two-window edits and navigation, a peer import and archive, a delayed Notes write, actual CSV and Notes contents, a 360-pixel-wide chooser, keyboard focus, contrast and escaped project titles.
- All 96 existing Chrome runs for Guide, Studio, Brief, Timeline, Editor, Papers, Catalog, Topics and Writing passed. The targeted total was 128 passes across the two profiles.
- Checks used disposable browser storage and a loopback preview. This pass did not include the full end-to-end suite, a native WebView, a screen reader or an independent re-review.

## Round 4 fixes

Commit `01d89b1` addresses both findings from the [round 4 review](judge-research-guide-r4.md).

| Finding | Resolution |
| --- | --- |
| 1. A checked passage reached Notes after a peer withdrew its check | Done. In `research_brief.ts`, Save to Notes checks the same preview selection, project and source versions inside the vault writer. Closing or changing the preview cancels the old insert. A pending delivery remains busy until it settles. Copy and file downloads check that same preview immediately before handing off the content. |
| 2. An old answer marked a corrected passage recalled | Done. In `research_practice.ts` and `research_project.ts`, the project writer checks the source and the exact passage the user rated. If a correction wins, the old answer stays visible for copying and the session does not advance. Reviewing the corrected passage starts with a blank answer. If the rating wins, the stale editor keeps its changes for review. A fresh correction removes the old rating and preserves other passages’ ratings. |

All 38 serial Node 22 tests in `research_studio.test.ts`, `research_brief.test.ts` and `research_guide.test.ts` passed. Three new cases cover delayed delivery, missing or altered passages and both write orders. Four new scenarios in `e2e/research_guide_handoffs.spec.ts` exercise a withdrawn check, a replacement preview and the two orders of a queued correction and rating. The integration run owns browser and build verification. This lane did not rerun those checks or the full unit suite.

## Round 5 fixes

The [round 5 review](judge-research-guide-r5.md) confirmed the round 4 repairs and identified two further Practice conflicts. Commit `2d9d71e` addresses both in `research_practice.ts`.

| Finding | Resolution |
| --- | --- |
| 1. A correction before the rating click hid the typed answer | Done. Practice checks the displayed project without leaving the revealed answer. A conflict before or during a save keeps the answer visible, announces the failure and focuses Review latest evidence. Select answer lets the learner copy the text. After review, a revised passage starts with a blank field. The earlier answer remains available separately in a read-only disclosure until the learner starts another attempt or closes the window. |
| 2. A queued card could capture obsolete evidence | Done. Make flashcard checks the frozen source and displayed project again at insertion through the existing Knowledge writer. A failed check leaves the deck unchanged and offers the same recovery controls. Practice ignores duplicate clicks during the pending action. A retry uses the revised passage and preserves existing card history. |

All 78 serial Node 22 tests passed across Practice, Studio, Brief, Guide, Knowledge writes and the Knowledge legacy bridge. The four new tests in `tests/unit/research_practice.test.ts` use the actual Practice handlers, synthetic markup controls, in-memory storage and the Knowledge card writer. They cover a correction before rating, a queued rating, a queued card correction and a changed source. Two new cases in `e2e/research_guide_handoffs.spec.ts` cover keyboard recovery and a delayed card write across two windows. This lane did not run Chrome, a build or the full suite in round 5.
