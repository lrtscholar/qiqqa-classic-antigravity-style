# PR 55 independent integration review

| Category | Score / 10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.1 | Two reproducible paths connect material to the wrong paper. |
| B Workflow parity | 9.2 | The paper, annotation and writing tools work together until the Notes handoff. |
| C Guardrails and security | 9.8 | No added package manifests. The local license log clears 55 shipped packages. No new external service in these paths. |
| D Data safety and sync | 9.3 | The original text survives. Derived notes misrepresent its meaning and source. Saved project conflicts were rejected. |
| E UX and accessibility | 9.6 | Consistent day and night treatments, visible selections, keyboard recovery and live theme updates. |
| F Code quality and tests | 9.5 | Strong focused coverage. The missing cases compare the saved note, rendered text, library index and graph together. |

**Hold at `ec59af0124db6d76594e91f3d1e90a203d1a4688` against `release/v2.0` at `51ef470`.** Two major findings, zero blockers. The shared rubric requires 9.5 in every category. Paths below start at `apps/desktop/src`.

1. **Major. Evidence and Ideas change the meaning of quoted text in Notes and associate the note with another paper.** In a two-paper library I saved page 2 of A as a checked direct quote containing `a * b * c, where x == y and p == q. See [[@Beta]].` After reloading the note, Preview replaced multiplication with emphasis, equality with highlighting and the example with a live link to B. The generated page link still pointed to A. The library’s resolver and `notesLinkedTo` returned the note only for B. A simple quote containing no example returned no paper. I also reproduced this with the Ideas “Save to Notes” handler and a generated question based on the passage. Brief with local links preserved the text, but its explicit A link was absent from the paper index.

   `research_evidence.ts:37–51,277–282,371–372` puts raw passages into Markdown, including Timeline exports. `research_ideas.ts:22–26,92–100,143–145` does the same for the starting question. `knowledge_markdown.ts:95–138,315–317` interprets that text. `note_sources.ts:87–95,102–136` excludes the actual Markdown links while accepting the example. This affects `main_library_model.ts:53–61` and `local_api_core.ts:79–81`. Reuse the literal encoding in `research_brief_core.ts:68–80` for copied material. Retain the identities of only the included, verified source links, scoped to the library. Check plain quotes, formulas, literal example links, changed primary PDFs and the Brief links-off option.

2. **Major. Graph disagrees with a correctly protected Writing note.** I inserted the same quote using `research_writing_core.ts:270–290`, bound the fresh citation, ran `draftForNotes` at lines 216–246 and reloaded the saved note. Preview showed the literal quote and A’s page 2 link with its correct PDF identifier. The library index returned only A. Graph with @Papers enabled showed exactly one edge, to B. Both papers were within the displayed set. `knowledge_graph_model.ts:65–89` reads raw wiki syntax and ignores the note’s captured spans and bindings. Backlinks at `knowledge_obsidian.ts:133–150` also scan raw bodies. Mask captured examples in both places, derive paper edges from the shared identity-aware resolver and test that genuine authored links still work. The older graph also scanned wiki text. This PR adds the protected draft transfer and metadata that the modified graph fails to honor.

## Other checks

- The pending gallery hover now checks attachment, hover and visibility at `theme_picker.ts:239–272`. `main_app_render.ts:62–89` repaints without replacing editors. `discourse_ledger.ts:116–124,230–235,406–427` rechecks the selected file and preserves pending fields. The supplied day and night contact sheets cover 38 views per scheme. The 11 focused browser cases passed in the supplied log.
- I did not reproduce the reported stale Brief or Practice write. Delaying the Notes receiver until after a correction invalidated the preview and wrote no note. Both Practice edit orders rejected the stale writer. A subsequent deliberate correction cleared the prior rating. See `research_brief.ts:252–265,417–454`, `research_practice.ts:128–159,191–204` and `research_project.ts:335–378,390–402`. Existing notes are snapshots. I did not test cross-process storage propagation.
- Node 22.24.0 passed 35 targeted tests across Looseleaf, Brief, Practice and Writing origins. I used disposable memory stores and synthetic controls for the independent probes. Whitespace and changed TypeScript file lengths passed. Supplied logs show 1,509 unit passes and four disjoint shards listing 7,000 cases. Listing does not establish CI success. I ran no browser, native application, build or full suite.
