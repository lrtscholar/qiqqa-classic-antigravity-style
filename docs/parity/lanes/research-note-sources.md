# Research notes and source links

## Covered paths

| Entry | Behavior | Files in apps/desktop/src |
| --- | --- | --- |
| Evidence, timeline and idea snapshots | Preserve equations, examples, brackets and link-like text literally. Only generated links may navigate to a selected paper. | research_evidence.ts, research_ideas.ts, research_shared.ts, research_timeline.ts, research_brief_core.ts, literature_source.ts |
| Brief with local links | A linked snapshot records its visible paper associations through its qualified Folio links. Private links remain opt-in. | note_sources.ts, knowledge_legacy_bridge.ts |
| Vault, backlinks, graph and local read API | Resolve the stored library and document ID, ignore captured examples, deduplicate edges and prioritize papers linked to the active note within the 24-paper graph budget. | knowledge_graph_model.ts, knowledge_obsidian.ts, knowledge_dataview.ts, knowledge_block_refs.ts, knowledge_mentions.ts, note_sources.ts |

## Verification

[Independent findings at ec59af0](judge-integration-ec59af0.md) cover the literal text and graph failures. Reproduce with a direct quote from one source that contains multiplication, equality and a wiki example naming a different paper. Save selected evidence to Notes, reopen Preview, follow the page, and compare the graph with the library's linked notes. Repeat for an idea, a brief with and without local links and a draft with protected excerpts. Renaming the source must preserve its identity. Switching libraries or duplicating an ID must not associate a different paper.

The five focused cases in `tests/unit/research_note_sources.test.ts` passed locally, along with 279 related knowledge, writing, project and layer tests before the final mention-offset change. `e2e/research_writing.spec.ts` exercises reload and the saved quotation in Chrome. Existing Markdown snapshots are left untouched. Review older notes against the original article if they already contain ambiguous links.
