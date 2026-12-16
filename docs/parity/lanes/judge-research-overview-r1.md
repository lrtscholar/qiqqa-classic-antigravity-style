# Research Studio overview judge, round 1

Reviewed `fcdc48f` against `51ef470` on Windows. Scope covers entry from Home, navigation, project controls, layout, charts, reading queue, tasks and tool handoffs. The Zotero matrix names no equivalent dashboard, so parity is judged against the integration ledger and desktop navigation conventions.

**Fail.** One blocker. Each category must reach 9.5 with zero blockers.

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.4 |
| B Parity | 9.2 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 7.8 |
| E UX and accessibility | 9.1 |
| F Code quality and tests | 9.1 |

## Findings

Paths start at `apps/desktop/src`.

1. **Blocker. Archive silently discards unsaved project details.** In Overview create a project, choose Edit project, change its title, question and word target from 1500 to 3100. Click Archive project. Despite “Keep all project work in the archive,” the editor closes without a warning. Restore and open from the other project. All three values revert, including the question. `research_dialogs.ts:169–180` runs the archive/restore action through `commit`, which clears the dirty flag before closing at lines 118–120. `research_project.ts:285–298` only changes archive status and selection. Preserve the form and require a successful save or explicit discard before either action. Exercise both dirty paths alongside the clean case in `../e2e/research_studio.spec.ts:43–51`.

2. **Major. A finished task still changes reading priorities.** With the six sample records and an empty project, add the task `Recheck retention @ahrens2022smart`. Mark it done. Home tasks reads “1 of 1 complete” and “All tasks complete” beside a first-ranked *How to Take Smart Notes* labeled “Linked to active To-Do.” Reselect Overview and it drops out of the four. `research_dashboard.ts:124–146,191–192` updates only tasks after changes and sync. The queue retains the 28-point bonus from `reading_queue.ts:24–27`. Recalculate the queue when open links change, including on reopen and sync, and test both order and reason text.

3. **Minor. Card visibility has no live preview.** With Overview visible, clear Show the library chart and Show Home tasks in Customize. The preview preserves both cards. `research_dialogs.ts:204–216,239–266` reads both flags but changes only color, navigation, type, compact spacing and arrangement before Apply. Toggle card visibility during preview, support previewing previously hidden cards, and cover Cancel and Apply in the layout test.

4. **Minor. Keyboard order conflicts with Library first.** In a narrow window with Library first, Tab from Brief skips the top reading queue to Edit project. `research_dashboard.ts:174–187` places the project first in the DOM, while `styles/research_dashboard.css:15–19,127–135` moves whole panels with CSS order. Render the cards in the selected order, preserving state and focus across preference changes. Add a keyboard traversal test at narrow and desktop widths.

5. **Minor. Keyboard shortcuts leave focus on the document.** From Classic Home, use Ctrl+K and choose Library atlas, Project draft or Research Studio. Each destination opens, but the active element becomes `BODY`. Focus session correctly focuses its goal. `research_studio.ts:491–514` launches with focus disabled by default. Pass an explicit focus request for user-initiated launches from `main_research.ts:230–264` and focus the active section or its heading without overriding form, guide or Focus session targets.

## Verification and limits

Used the production snapshot on loopback in disposable, muted Chrome with clipboard access replaced and outside requests blocked. No page errors or external requests observed. At 1366 × 768 Classic Home exposed Research Studio on its toolbar. Enter on 2022 showed two matching papers. Adding one made the project chart show one. In Library scope, Skimmed returned one. Inspect, Topic map, Quick capture, Find anything, Full library, F1 and Escape worked. Startup, Deep ocean, sidebar, large type, compact spacing and Library first persisted on reload. At 390 × 765 the sidebar became two rows of tabs. Six selected Atlas and Studio tests passed, including all twenty dimension pairs over 10,000 papers.

Visual evidence is local to this Windows run under `%TEMP%\folio-judge-overview-fcdc48f-*.png` (home, overview, dirty, restored, task, atlas, preview, large, narrow, tab). Traced other tool dispatch at `main_research.ts:44–62`. Did not exercise every destination, an installed WebView, native sync or a screen reader.
