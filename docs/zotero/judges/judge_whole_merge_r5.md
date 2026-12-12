# Whole-merge review · Round 5

Reviewed PR 50 at `2e9b91b` against `release/v2.0` at `a65c043`.

| Category | Score |
|---|---:|
| A Correctness | 9.2 |
| B Parity | 9.4 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 9.3 |
| E UX and accessibility | 9.4 |
| F Code quality and tests | 9.5 |

**Verdict · Further fixes required.** Two majors, one minor, zero blockers.

1. **Major · A late catalog read can replace a newer edit with stale metadata.** `main_native.ts:104–128` reconciles added and removed records, while `mapCatalog` carries forward only reader caches. The review reproduced a title and modification time reverting when a delayed native response arrived after a local edit. A subsequent tag or rating update can persist the reverted bibliography because `main_shell_actions.ts:191–209` also writes bibliographic fields. Track changes made after the catalog request began and reconcile or refetch affected records before adopting the response.
2. **Major · Quick Copy can emit a key that Folio’s manuscript scan cannot resolve.** For a native record with no stored citekey, `bridge.ts:555` gives Quick Copy a 12-character ID prefix. The complete export snapshot at `auto_export.ts:58` preserves the absent key, so manuscript scan and Cite As You Write use the full ID. The review reproduced the prefix being exported and then marked missing. Use one canonical key for future output and recognize an unambiguous legacy prefix during manuscript lookup.
3. **Minor · Catalog completion can clear a tag being typed.** `main_native.ts:83–101` redraws the workspace and preserves only quick-search input. The inline tag form at `zotero_layout_ui.ts:525` saves on submit at `:574–581`. Defer the redraw while an editor has focus, or restore its draft and focus.

All 40 focused Node 22 tests passed. The review traced the full-catalog path through both Library layouts, the local API, and the duplicate audit. GitHub and platform matrix verification runs separately.
