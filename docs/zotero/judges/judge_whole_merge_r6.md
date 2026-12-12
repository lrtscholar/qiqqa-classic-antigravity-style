# Whole-merge review · Round 6

Reviewed PR 50 at `0c080c0` against `release/v2.0` at `a65c043`.

| Category | Score |
|---|---:|
| A Correctness | 9.3 |
| B Parity | 9.5 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 9.2 |
| E UX and accessibility | 9.5 |
| F Code quality and tests | 9.6 |

**Verdict · Further fixes required.** One major finding and zero blockers.

**Major · A tag-only save can overwrite newer bibliography data or retry a failed edit.** At `apps/desktop/src/main_shell_actions.ts:198–212`, a successful metadata update always triggers a full bibliographic write. In one probe, the metadata response returned a newer synced title and abstract. The next command wrote the stale values and reported success. In a second probe, a title write failed, then an unrelated tag edit retried and committed the failed title. Isolate tag and rating writes from bibliography changes, preserve unrelated native values during mixed edits, and keep failed bibliography drafts out of subsequent saves.

The original pending-title catalog race is addressed. The review also checked full-catalog scoping, pinned raw capture, safe legacy citation resolution, and Writer reference deduplication. All 75 focused Node 22 tests passed. The full hosted matrix runs separately.
