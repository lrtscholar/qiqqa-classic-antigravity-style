# Judge J2r10 · Z2 library model

Reviewed `56a77851f0564cb710839ba16219103f426eebcd`. Both round-9 paper cleanup findings are closed. Cleanup removes only retired IDs from the latest saved extras, memberships, and relations. An IndexedDB cleanup acknowledges only the revision it processed, leaving a later retry pending.

| Category | Score |
|---|---:|
| A Correctness | 9.2 |
| B Parity | 9.5 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 8.8 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Fail.** One blocker.

1. **Blocker · Empty trash can permanently erase live collections saved by another tab.** Browser collection Delete permanently and Empty trash derive their targets from the local in-memory model and pass the remaining collection rows and memberships to `saveLocalModel`. That function replaces the persisted model with the same stale snapshot, including its cached relations. See `apps/desktop/src/library_collections.ts:127–145` and `:404–433`. In two real Chrome tabs, A held two trashed collections while B created an unrelated live collection and restored one of A's displayed Trash entries. A's Delete permanently for the other entry erased B's new collection and put B's restored collection back in Trash. A second run using Empty trash erased both B's live collections. Apply each collection mutation to the latest saved model, validate permanent deletion targets against that model's current Trash state, and publish the resulting state in the current tab after a successful save. The collection restore handler also needs to validate the current persisted target before editing it. Add a two-tab test that proves both live collections survive the two permanent-delete commands.

**Verification.** All 60 focused Node 22 tests passed, covering the new collection membership and relation regression, local storage, interchange, and frontend guardrails. I independently reproduced both collection outcomes in isolated Chrome on the production build and checked the persisted collection rows before and after. The integration run passed all four targeted Chrome cases on Mateo and Arthur, covering cross-tab paper cleanup, stale saves and restores, cleanup revision recovery, and keyboard activation of full-text results. The round-10 diff passed the whitespace check.
