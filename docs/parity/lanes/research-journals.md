# Responsive Journal Radar

Branch `codex/research-journals`, for integration in `codex/research-studio`. Independent review pending.

| Work | Behavior | Files under `apps/desktop` |
|---|---|---|
| Search during startup and sync | The first scan and completed index both match word prefixes. A search for *risk* can find *risk-taking* and *risks*. It excludes *brisk*. A DOI fragment containing punctuation can match inside a token even when the previous letter-only prefix did not match. | `src/journal_pool_index.ts`, `src/journal_pool_filter.ts`, `tests/unit/journal_pool.test.ts` |
| Background indexing | Split an article's abstract once, retain its sorted vocabulary and bounded relevance counts on its immutable article object via a weak cache, and rebuild positions when papers change order. Author, venue and identifier matches carry no title weight. Aim for 2–5 ms between yields. | `src/journal_pool_index.ts`, `tests/unit/journal_pool.test.ts` |
| Alerts while typing | Reuse the normalized read, dismissed, starred and watched lists. Compare snapshots of individual strings to detect replacements and in-place edits without serializing those lists on every keystroke. Saved definitions, visit boundary, pool and library facts still invalidate counts. | `src/journal_preset_counts.ts`, `src/journal_pool_filter.ts`, `tests/unit/journal_preset_counts.test.ts` |

No service, dependency, stored preference, automatic sync, new network request or change to the timing thresholds. The current relevance order can still change when the full index adds ranking information. The list of matching papers for a search term should remain stable. The in-memory index is still bounded by the current downloaded pool. A single unusually large record or system scheduling pause can stretch a slice.

Node 22 passed the production build and all 46 `journal*.test.ts` checks. These include the unchanged timing test on 1,200 articles before and after sync and regressions for same-length substitutions, token boundaries, retained positions and metadata relevance. The measured 95th-percentile slice on this Windows machine was 3.4 ms in a narrower run and 8.1 ms under the heavier concurrent run. This is a development observation, not a performance guarantee. Six production Chrome cases passed in `e2e/journal_radar.spec.ts` across Mateo, Marcus and Arthur with external requests intercepted.
