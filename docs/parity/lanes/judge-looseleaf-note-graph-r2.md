# Notes graph review, round 2

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.7 |
| B Parity | 9.6 |
| C Guardrails and security | 9.9 |
| D Data safety and sync | 9.7 |
| E UX and accessibility | 9.6 |
| F Code quality and tests | 9.7 |

**Pass.** All four findings from round 1 are resolved in `22b5fe3` plus `f71f2ef`. No remaining blocker, major or minor finding in the reviewed changes. Paths below are relative to `apps/desktop/src/` at `f71f2ef5faa1f07277c83e254e73838be1f14513`.

1. **Resolved, Major — overlapping writes.** `knowledge_obsidian_wiring.ts:872–882,918–923,944–948` carries a pending filter or reset through the latest pin save. Turning Papers off and pinning Alpha before the first save settled produced one redraw. The paper disappeared and the detached paper handler did not open it. Reset followed immediately by a Beta pin produced one more redraw and left only Beta pinned.

2. **Resolved, Minor — view and search state.** `knowledge_obsidian_wiring.ts:879–898` retains the list choice and query on the current pane when the graph has no nodes. The second commit also restores a hidden query when Map remains selected. The Beta search returned one match after clearing an empty filter and after changing Tags on Map.

3. **Resolved, Minor — endpoint search.** `knowledge_graph_view.ts:410–422` searches the endpoint buttons independently. “links to” yielded zero results for Alpha linking to Beta. “Beta” yielded one.

4. **Resolved, Minor — current marker.** `knowledge_graph_view.ts:31,60–61` reserves the current marker for the note and announces the active tag filter separately. The regression in `../tests/unit/looseleaf_note_graph.test.ts:36–38` verified one current marker.

## Verification and limits

Node 22.24.0 passed all 38 tests across looseleaf_note_graph, knowledge_dataview_graph, research_note_sources, vite_layers and knowledge_write at the final revision. I also ran the actual graph handlers, model and persistence code against an in-memory store and simulated DOM. I reviewed the Playwright scenario at `../e2e/looseleaf_note_graph.spec.ts:55–79`. Browser execution, live assistive technology, native persistence and the packaged executable are outside this independent review.
