# Research Studio Papers · Independent review, round 6

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.2 |
| B Lane promises | 9.4 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 8.9 |
| E Usability and accessibility | 9.4 |
| F Code quality and tests | 9.5 |

**Fail. One major finding, zero blockers.** Every category must reach 9.5. I reviewed `d7a13d1` against `58e3b46`. Source paths are relative to `apps/desktop/src/`.

1. **Major — A second tab silently omits restored papers from the next unified backup.** I exported Alpha with a saved reading note, then opened two tabs in a fresh browser profile containing only Beta. I restored Alpha’s unedited backup in the first tab. The second tab had both rows in IndexedDB and Alpha’s note in local storage. After bringing that tab forward and waiting 5.5 seconds, Papers still showed no Alpha. Ctrl+Alt+B → Export succeeded with only Beta in `library.docs`. The private suite contained Alpha’s note, but restoring that file in a third profile produced only Beta and no Alpha note. Manually reloading the exporting tab brought both papers back into its next download. I also reproduced the omission starting with an empty destination. Browser notifications were enabled throughout.

   The restore transaction finishes without notifying other tabs (`browser_library_store.ts:233–270`, `main_bundles.ts:236–255`). Regular saves announce changes on the catalog channel (`browser_library.ts:162–164,600`). The export guard compares in-memory documents against that tab’s own baseline (`browser_library.ts:61–72`). Export then packages stale rows alongside current suites (`main_bundles.ts:160–167`, `studio_vault.ts:224–235`). Restore correctly limits annotations to the IDs in the reference block (`main_bundles.ts:219–221`, `studio_vault_core.ts:231–244`).

   Publish the destination catalog change after the transaction commits. Before exporting, compare the tab’s rows with a fresh IndexedDB snapshot and refresh them or block the download if they differ. Add a two-tab restore and re-export test that verifies both records and the note in a fresh profile, including missed notifications.

## Round 5 verification

- **Library ownership passed.** A colliding ID could not replace another library’s paper or notes across two reloads. I also checked owner restore, a changed title under the same ID at confirmation, fresh catalog recreation, legacy isolation, simulated desktop ownership and rollback after a denied storage write.
- **Project membership and focus passed.** With the writer held, I tested a pending addition and a pending removal while editing evidence for a different paper. The editor kept focus and both intended results survived reload.
- **Deleted-paper recovery passed.** The exact draft remained available to review and copy. Confirmed discard released navigation protection. A later import and reload left the deleted paper absent.

## Checks and limits

All 74 targeted Node tests passed. I ran 15 passing cases serially in isolated Chrome contexts against the pinned production preview on port 45702, plus the two failing probes above. Checks included keyboard removal, failed writes, narrow comparison layouts, separate matrix captures and an EPUB highlight that retained its document, text and chapter after separate recovery and evidence reload. Desktop checks used a simulated Tauri bridge. I did not run the installed app or full suite.
