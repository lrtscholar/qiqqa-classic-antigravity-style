# Independent review of Notes source links

| Category | Score / 10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.8 | Preview, paper associations, Graph and the API resolver agreed after reload. |
| B Workflow parity | 9.7 | A passage retains its meaning and article across the project and writing routes. Explicitly authored links still work. |
| C Guardrails and security | 9.8 | Local code only, existing HTML escaping, qualified document identities and no new dependency or network path. |
| D Data safety and sync | 9.7 | The saved citation survives a key change. Ambiguous and foreign IDs fail closed. Link suggestions leave the tested quoted examples intact. |
| E UX and accessibility | 9.6 | The intended paper is reachable in Preview. A source linked to the active note takes priority over unrelated rows in the graph. |
| F Code quality and tests | 9.8 | Shared record conversion, literal text handling and paper resolution. Saved-note regressions cover both follow-up cases. |

**Pass at `1b9f17def004ab7d57bd48c62b5731c98a31b724` against `ec59af0`.** Both previous major findings are resolved. Zero open blockers, majors or minors in the requested source handoffs. I reviewed `0fd808d` and repeated the checks after `3d8d24d`, `cc5d84a` and `1b9f17d`. Paths below start at `apps/desktop/src`.

## Findings and resolutions

1. **Major, resolved. Evidence and Ideas changed a quote and linked the wrong article.** I saved page 2 of A with `a * b * c, where x == y and p == q. See [[@Beta]].` The reopened Evidence note retained every operator and bracket. Only A appeared in the paper index, Graph and API. The Ideas prompt also retained the example. `literature_source.ts:7–16`, `research_evidence.ts:38–52,278–283`, `research_timeline.ts:345–356` and `research_ideas.ts:93–101` escape material separately from the generated source link in `research_shared.ts:174–178`. The linked Brief resolved A and the same Brief with links off resolved no paper. `note_sources.ts:50–61,111–124,136–171` recognizes qualified links and rejects conflicting ownership.

2. **Major, resolved. Writing’s captured example became Graph’s only paper.** I repeated the passage insertion using `research_writing_core.ts:216–246,270–290` and bound the fresh citation to A and its PDF. The reloaded note retained the correct page and its only paper edge was A. Graph and backlinks use the same paper resolver through `note_sources.ts:86–107`, `knowledge_graph_model.ts:48–88` and `knowledge_obsidian.ts:130–157`. Reassigning A’s old citation key to B did not move the edge.

3. **Minor, resolved after the first repair.** At `0fd808d`, the Link suggestion could still edit the escaped example in Ideas or Brief. Masking a leading passage with spaces also hid the author’s genuine links later on that line. At `3d8d24d`, `knowledge_mentions.ts:19–24,125–142`, `writing_ranges.ts:256–265` and `note_sources.ts:102–106,162–169` protect the example and retain character positions. I verified an appended author mention was still editable. Same-line wiki links reached their note and paper. Indented and fenced examples stayed inactive.

4. **Minor, resolved during follow-up.** Earlier Writing previews interpreted triple brackets and decoded literal entity names. `cc5d84a` corrected those but escaped ordinary single-bracket clip text, failing `../tests/unit/research_writing_origins.test.ts:74,132`. At `1b9f17d`, `literature_source.ts:20–24,33–44` protects delimiter runs while preserving literal `[@Alpha]` in storage. Both earlier tests and the new nested case passed together.

## Verification and limits

Node 22.24.0 passed 93 tests in nine focused files with no skips. All 516 independent in-memory cases passed on the final revision. These covered 420 passage and output combinations, 35 catalog ownership checks, 24 Brief settings, five mention edits, eight placements of authored links and 24 Clipboard Stack transfers. I checked the generated Ideas prompt with its normal whitespace normalization. The diff whitespace check passed. The longest changed TypeScript file was 983 lines.

The supplied `nt139pw.log` recorded four passing Chrome cases in novice and low-vision profiles for the initial repair. I did not rerun the browser, native shell, live HTTP server, full suite or CI. I exercised the API resolver directly. Existing ambiguous snapshots remain unchanged. This verdict excludes the separate graph interface work and other panes.
