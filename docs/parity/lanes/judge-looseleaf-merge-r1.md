# Independent review of the integrated Looseleaf changes, round 1

| Category | Score | Evidence |
| --- | ---: | --- |
| A Correctness | 9.4 | The visible pane determines paper commands. Changing the paper pattern discards a pending evidence form. |
| B Design and behavior parity | 9.8 | The same materials, selection marks and text scale carry across research, the catalog, reference tools and split views. The optional Library remains independent. |
| C Guardrails and security | 9.8 | The paper art is local. The change adds no external dependency. Storage, clipboard, desktop call and HTML boundaries passed focused checks. |
| D Data safety and sync | 9.2 | The Ledger and Vault coordinate writes. The protection for unsaved quotes ends at the pane boundary. |
| E UX and accessibility | 9.5 | Clear hierarchy, readable inks, visible selection and compact controls. Keyboard focus can be lost after a stale save. |
| F Code quality and tests | 9.4 | The shared rules and theme cleanup are well covered. A selector in the two-window test times out before testing a save. |

**Hold at `27f250917e34eeff380bf3275fc39b27bad343df`.** Zero blockers, one major and two minors. Scope is `b6aeebf..27f2509` on the combined Research Studio branch. Paths below are relative to `apps/desktop`.

## Findings

1. **Major. Changing paper can erase an unfinished quotation.** Choose a source, select Contrasts, enter a location and quotation in Discourse, then select Graph in Themes. The drawer at `src/quick_appearance_drawer.ts:259–265,290–293` calls `src/main_shell_actions.ts:529–534`. The application replaces the root and mounts a fresh ledger at `src/main_app_render.ts:66,157` and `src/main_workspace.ts:503–507`. The map in `src/discourse_ledger.ts:229–238,345–349` can only see fields inside the current container. In a Node probe using the real drawer and ledger handlers with a replacement-pane callback, the graph setting applied. The next pane contained no paper, Supports, no location and no quote. Storage still held the original claim without the pending passage. Repaint the theme without rebuilding active editors, or retain pending values across mounts in this window keyed by library and claim identity. Never attach a draft to a replaced claim or source. Clear it after a verified save or an explicit discard. Cover theme changes and a split-pane redraw with a pending quotation.
2. **Minor. The peer test cannot find its paper selector.** `e2e/looseleaf_reference.spec.ts:103` uses an exact label query. The integration timeout occurred before either save while the accessibility snapshot showed both Paper comboboxes. Use the exact role and accessible name query already at line 41. The integration runner’s corrected test passed once on Mateo.
3. **Minor. Conflict refresh drops keyboard focus.** `src/discourse_ledger.ts:198–206,353–355` restores focus before replacing the old button. Retain the target claim ID separately from the ID whose draft should be cleared. Focus the replacement Link evidence button and test Enter to retry. The paper branch has follow-up edits for findings 2 and 3.

## Checks and limits

- I ran 148 targeted tests in 19 files on Node 22.24.0. All passed. I also checked the diff for whitespace errors.
- I applied 468 alternating themes to a document double, covering 24 Looseleaf and 234 other palettes. All 11,700 contrast checks passed. No stale paper or skin variables remained, and the chosen typeface persisted. PostCSS parsed 823 rules across 11 registered sheets. Every paper variable had a definition and the only image URLs resolved to the local grain, tape and binder.
- I reviewed supplied screenshots of the Library, Reader, Studio, Themes, Notes, Clipboard Stack, Expedition, manual, Discourse and split PDF with Word. Replaying the accessibility evaluator against 36 supplied captures produced zero reported issues across 3,448 inspected instances. I verified shared topic naming and inner Knowledge view focus in source.
- The integration logs record 1,503 unit passes, 55 permissive packages and 10 of 11 initial browser passes. I ran no browser, build, native process or GitHub job. Release approval remains separate.
