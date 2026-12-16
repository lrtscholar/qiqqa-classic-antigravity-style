# Research Studio Papers · Independent review, round 8

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.8 |
| B Lane promises | 9.0 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 9.0 |
| E Usability and accessibility | 9.1 |
| F Code quality and tests | 9.4 |

**Fail. Four major findings, one minor finding and zero blockers.** Each category must reach 9.5. I reviewed `152ff59` against `58e3b46`. Paths are relative to `apps/desktop/src/`. Later changes are outside this verdict.

1. **Major — Papers links a saved quotation to the wrong PDF.** I underlined “Original paper A” in Reader, promoted a different PDF and reloaded. Papers → Annotations still offered **Open p. 1** for the original text. It opened “Replaced paper B” with the old underline drawn directly across those words.

   The exchange saves the old bytes and metadata (`attachments_core.ts:395–412`). Papers identifies a highlight by paper and page (`research_papers_core.ts:196–209`, `research_papers_detail.ts:93`). Reader draws every mark on that page (`qiqqa_reader_highlights.ts:21–35`). Give each file a durable identity that follows it through exchanges. Keep its marks with it. Open the referenced attachment or clearly flag an unavailable source. Never silently overlay another file’s marks.

2. **Major — A valid page-three link repeatedly opens page one.** I promoted a three-page PDF, scrolled to page three and underlined its unique text. The saved highlight had page 3. Papers → Annotations → **Open p. 3** displayed 1/3 at scroll position zero, both with Reader already visited and after reload.

   Promotion saves a count of one (`browser_library_store.ts:365–367`). Reader clamps the request against that count (`qiqqa_reader.ts:138–140`). PDF.js corrects the displayed total later, but the viewport receives the clamped page (`qiqqa_reader_loader.ts:67–75,111`). Keep the requested location until the actual count arrives. Cache the observed total per file without turning a passive read into a catalog edit.

3. **Major — A peer’s PDF swap commits an unrelated unfinished comment.** In A I typed in Beta’s Personal review comments and selected characters 4–9. B opened Alpha’s attachment menu. A still had focus and the saved comment was blank. When B promoted Alpha’s supplement, A’s focus moved to the document body, its selection reset to 0–0 and the unfinished comment reached local storage.

   The attachment notification redraws the workspace outside the active-editor guard (`browser_library.ts:201,408–427,443`). Removing the inspector submits the draft (`qiqqa_doc_metadata_panel.ts:500–509`). Defer this redraw too, or update just the attachment list. Test selection and saved content before and after intentional blur.

4. **Major — Missed notifications leave old search results on the new PDF.** With broadcasts and storage events disabled, A searched for “Original”, then went to Papers. B promoted the supplement. A reopened Reader. The text layer showed “Replaced paper B” but the drawer still reported one match in “Original paper A”, even after pressing Enter.

   Reopening drops cached bytes (`main_shell_actions.ts:353–355`). The reload reads bytes alone (`browser_library_store.ts:581–586,601–610`), so the revision check misses the change and Enter cycles stale results (`qiqqa_reader.ts:81–88`, `qiqqa_reader_search.ts:253–258`). Read committed bytes and revision together and invalidate results before displaying them.

5. **Minor — Primary filenames drift across swaps and restore.** A saved custom rename reverted to `original.pdf` after promoting the supplement and then the original. In a separate run, restoring a pre-swap backup labeled the supplement with the original’s custom name. Both byte arrays survived. The archive prefers the import name (`attachments_core.ts:401`), while restored paper details override the current filename (`studio_vault_core.ts:325–335`, `attachments_core.ts:463–467`). Bind the effective name to its file and preserve it across exchanges and restore.

## Verification and limits

The three round 7 reproductions passed. Cold exchanges preserved both files after reload and in-place restore. A notified warm Reader showed the replacement text. A peer saved two consecutive edits to a restored note, exported and reloaded successfully, including without notifications or Web Locks. The restored details now participate in writer coordination (`studio_vault_core.ts:192–216,240–257`, `local_revision_lock.ts:99–188`).

All 127 targeted Node tests and 46 checked-in Chrome cases passed. Coverage included write failures, competing swaps, membership, keyboard removal, narrow comparison, matrix captures, catalog isolation, deletion recovery, 501 records and cold EPUB retry. Of eight extra browser probes, six reproduced the findings above. An unrelated title edit survived reload, and a focused note survived a peer restore, conflict review, another edit and reload. I ran serially in disposable Mateo contexts against production preview 45716. Desktop checks used a simulated bridge. I did not run an installed executable or the full suite.
