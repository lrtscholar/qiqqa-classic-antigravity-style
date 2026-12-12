# Looseleaf Expedition independent review, round 3

| Category | Score | Evidence |
| --- | ---: | --- |
| A · Correctness | 9.8 | Every tested route opened the expected view. Counts, ratios, Reader memberships and related links matched an independent calculation. |
| B · Design and behavior | 9.6 | The index, article and metadata slip share the paper treatment. Reader and Library use the same live catalog. One topic title can change across views. |
| C · Guardrails and security | 9.9 | Typed HTML escaped titles in my probes. No new dependency, remote request, storage key or external asset. |
| D · Data safety and sync | 9.8 | Navigation sends no tag writes. An explicit update superseded a preview. Late responses and overlapping updates were rejected. |
| E · UX and accessibility | 9.6 | Named controls, focus return, expansion state, visible counts, narrow stacking and increased contrast are present in source. |
| F · Code quality and tests | 9.7 | Focused tests cover ID mapping, actual rule payloads, Reader markup and stale requests. The new browser spec covers navigation and explicit updates. |

**Pass at `abc6bc3`, including `2c06646`. Zero blockers and zero majors.** B covers the Expedition ledger and shared design. The lane adds no Zotero matrix row.

## Findings

1. **Minor. A topic can have different titles across views.** Under `apps/desktop/src`, `qiqqa_expedition.ts:77–78` displays up to five comma-separated terms. `qiqqa_reader_expedition.ts:13–14` and the Brainstorm handoff at `qiqqa_expedition.ts:276` prefer the stored label. Rust joins three terms with middle dots at `crates/folio-review/src/lib.rs:290–295`. Use one shared title helper preferring the stored label, with additional terms in the detail view. The paper sets match.

## Retest and scope

- I ran the Home, Library swatch, Library overview, Explore and Reader handlers with the production refresh function and a recording desktop bridge in Node. All five opened Expedition with zero writes. The selected paper survived each paper-specific route. See `apps/desktop/src/main_tab_start.ts:107–109`, `main_tab_library.ts:145–148,221–224`, `main_tab_reader.ts:157–160` and `main_actions.ts:626–664`. This resolves the round 2 major.
- Preview sent `persistTags: false`. Explicit update sent `true` once, suppressed concurrent requests and hydrated the intended library once. Completing an earlier preview later preserved the update. Switching away and back discarded an outstanding result. Browser mode made no native call. The flag reaches `apps/desktop/src-tauri/src/cmd_ml.rs:119–137` and the conditional tag write at `crates/folio-app/src/engine_desktop_library.rs:704–736`. I traced that native path in source. No real library was modified.
- Node 22.24.0 passed all 11 tests in `qiqqa_expedition.test.ts` and `qiqqa_library_filters.test.ts`. A separate seeded probe ran the production Expedition and Reader renderers with a minimal DOM double. Across 64 reordered catalogs with removals, duplicate IDs and memberships, and unassigned papers, all 1,750 render pairs matched independently computed bar widths, membership counts, related paper IDs and the six-link Reader limit.
- I reviewed the CSS, controls and `apps/desktop/e2e/looseleaf_expedition.spec.ts:4–61` in source. Browser rendering, native execution, typecheck and builds remain integration checks.
