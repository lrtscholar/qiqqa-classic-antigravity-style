# Notes graph review, round 1

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.1 |
| B Parity | 9.6 |
| C Guardrails and security | 9.9 |
| D Data safety and sync | 9.7 |
| E UX and accessibility | 9.2 |
| F Code quality and tests | 9.5 |

**Revise.** A and E fall below the 9.5 minimum. Source paths below are relative to `apps/desktop/src/` at `b78608f4a5a35d1bb883bfddd8fa06e9d28e089f`.

1. **Major — A pin can suppress a pending filter or reset redraw.** `knowledge_obsidian_wiring.ts:870–875,897–909,931–935` and `knowledge_state.ts:161–163,181–184`. I turned Papers off, then sent Shift+Right to a note before the first save settled. The actual graph handlers with an in-memory DOM and store saved both changes, issued zero redraws and still opened a paper from the stale map. The earlier save returns false when superseded, and the pin handler ignores the latest save result. Retain the pending redraw through the last successful graph write, or disable map actions while applying a filter or reset. Test both sequences with the writer held open.

2. **Minor — Filtering to zero nodes discards the chosen list and search.** `knowledge_graph_view.ts:93–132` and `knowledge_obsidian_wiring.ts:873–885`. In a vault where Alpha links to Beta and both are linked, search for Beta in Link list. Enable Unlinked notes only and then clear it. The empty render removes both controls, so the next refresh reads neither value and restores Map. A filter change on Map also loses an existing hidden list query. Keep the mode and query on the graph owner across redraws, scoped to the current library. Test the empty round trip.

3. **Minor — Find matches relationship verbs.** `knowledge_graph_view.ts:119–124,409–415`. Searching for “paper” matches “Alpha uses paper One · @key1” even though neither title nor citekey contains the term. The same problem affects “links” and “tag”. Test the text of each endpoint button separately and exclude the verb span.

4. **Minor — Two symbols announce themselves as current.** `knowledge_graph_view.ts:25–31` and `knowledge_graph_model.ts:43,102`. Rendering Alpha with the active tag filter Field sets `aria-current="true"` on both `note:Alpha` and `tag:field` in the same Connections group. Reserve current for the active note and describe the filtered tag separately. Assert a single current note after returning from a tag filter.

## Scope and verification

I reviewed the Notes relation graph described in `docs/zotero/research_plugins.md:344–346,707` and `docs/parity/lanes/looseleaf-note-graph.md`. The Z2 Library editor in `docs/zotero/GAP_MATRIX.md:39` is separate. The map and directional list use existing identities and storage, with escaped titles, guarded navigation, keyboard controls and explicit paper and tag limits. No new dependency, external request, sync operation or evidence of note loss appeared in the change.

Node 22.24.0 passed 38 tests across looseleaf_note_graph, knowledge_dataview_graph, research_note_sources, vite_layers and knowledge_write. Additional in-memory probes checked rendering and overlapping writes. I inspected the Playwright coverage without running it. Browser layout, live assistive technology, native persistence and the packaged executable remain unverified by this review.
