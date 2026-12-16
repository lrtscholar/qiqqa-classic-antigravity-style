# Research Studio Papers · Independent review, round 5

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.8 |
| B Lane promises | 9.1 |
| C Guardrails and security | 9.2 |
| D Data safety and sync | 8.2 |
| E Usability and accessibility | 9.2 |
| F Code quality and tests | 9.4 |

**Fail. One blocker and two major findings.** Each category must reach 9.5 with zero blockers. I reviewed `6705851` against `58e3b46`. Paths are relative to `apps/desktop/src/`. Later working changes are outside this verdict.

1. **Blocker — Restoring a named library’s unified backup can overwrite a different library’s paper.** In default library A I imported Alpha and saved “First library only A” as its reading note. I saved a bundle as separate browser library B. It contained a different title and note under Alpha’s ID plus `outsider-b`. Using Ctrl+Alt+B in B, I exported a unified backup. I returned to A and restored the unedited download. After the automatic reload and a second reload, A’s IndexedDB contained `outsider-b` and B’s title under Alpha’s ID. Papers → Annotations displayed B’s title with A’s reading note.

   The export identifies B (`main_suite_openers.ts:111–119`). Restore replaces suite data and queues the references under one global key (`studio_vault.ts:373–389,404–409`). Startup ignores the library ID, appends the rows and retains existing notes (`main.ts:206`, `main_bundles.ts:159–177`). The restored row wins the ID collision and autosaves over A (`browser_library_store.ts:121–125`, `browser_library.ts:104–111`). Validate the destination before changing suites. Route the pending records and annotations exclusively to the identified catalog or isolate them in a new one. Test two libraries with colliding IDs through a second reload.

2. **Major — Saving evidence silently undoes a successful membership change.** Hold the `folio-research-projects` Web Lock, add `doc-asreview` in Papers, then open New note for `doc-fsrs` and type. Release the lock. I verified saved membership contained `doc-asreview`. Its background button also took focus out of the dialog. Click Save evidence. After reload only `doc-fsrs` remained in the project.

   The form captures the old project when it opens and later builds a replacement membership list from it (`research_dialogs.ts:252,325`, `research_project.ts:253–257`). The earlier write has advanced the base used to check that list (`research_studio.ts:156–166`). Compute the patch from the same current project used for the write, or wait for membership changes before opening the editor. Restrict focus restoration to the initiating pane while it still owns focus (`research_papers.ts:312–317`). Test both pending additions and removals.

3. **Major — A permanent deletion hides an unsaved comment before the reader can copy it.** Type in Personal review comments in A. Keep focus there while B moves the same paper to Trash and deletes it permanently. Press Tab in A. The warning said to copy the edits, yet the inspector switched to another paper and no textarea held the draft. Reload protection remained active even after importing another paper. The deleted record stayed deleted.

   The store keeps the draft in memory (`doc_extra_store.ts:259–268,302–305`). The browser redraw removes its editor, and only desktop close exposes the recovery dialog (`browser_library.ts:84–87,199–242,355–374,415–418`). Offer browser users a reachable copy and confirmed discard action for drafts whose source disappeared. Test that recovery releases navigation protection and never recreates the deleted record.

## Verification

All 56 targeted Node tests passed across Papers, browser library tabs, document extras, research map and research studio. I ran all 25 cases from the Papers, research editor, research library and browser library tabs specs directly and serially in disposable Chrome contexts against the production preview on port 45699. All passed. Three additional probes reproduced the findings above.

All four round 4 reproductions passed. I also verified competing comments and Keep both, delayed and failed writes, a queued save after source removal, tag retention, separate matrix captures, keyboard removal, comparison, isolated bundle preview, chapter labels, cold EPUB retry and recovery of 501 records. Desktop probes used a simulated Tauri bridge. I did not run an installed executable or the full suite.
