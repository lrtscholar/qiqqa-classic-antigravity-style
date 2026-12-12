# Independent follow-up on Ask and Link in the Windows development preview

| Category | /10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.5 | All three original cases are resolved. Two narrower syntax cases remain. |
| B Workflow parity | 9.6 | Both Link directions, the graph and Reader agree for the original ambiguous titles. Ask preserves indexed locations. |
| C Guardrails and security | 9.8 | Request ownership and library checks survive rapid edits. No dependency, external call or permission change. |
| D Data safety and sync | 9.5 | Supported TeX forms are preserved byte for byte. Some forms outside the shared grammar remain editable. |
| E UX and accessibility | 9.6 | A late reply no longer redraws over typing. A few Markdown labels can display an internal marker. |
| F Code quality and tests | 9.7 | Tests assert the stored body, exact rendered destination, graph edge and focus after a delayed reply. The longest edited source has 966 lines. |

**Pass for the three requested corrections at `c31a4e79606a0e06ef28736ba9234ebcab8b25e3` against `37a591b`.** No blockers or majors remain in the reviewed cases. Two adjacent limitations predate this patch. This review covers the Windows development preview only. No release decision. Paths start at `apps/desktop/src/`.

## Remaining findings

1. **Minor — Link can still edit a multi-key command outside the shared TeX grammar.** I reproduced this with `\citep*{Alpha, Beta}`, `\citep {Alpha, Beta}` and `\footcite{Alpha,Beta}`. With Alpha as an alias, the first key becomes an editable match. `writing_markers.ts:5–8` recognizes a narrower set of commands, and `knowledge_mentions.ts:31–41,153–169` additionally hides single-key brace groups only. In Notes, conservatively mask comma-separated key groups for these forms, preserving offsets. Test a subsequent ordinary Alpha and verify the call remains unchanged.

2. **Minor — Inline Markdown can break a generated title target or label.** With alias `research design`, the titles `Measuring $R^2$ in trials`, `A &amp; B` and `A ((Table1)) reference` produced the correct graph edge but a Create link in the note preview. Reversing these examples into labels displayed an internal `FKS_0_` marker. `knowledge_mentions.ts:50–57` accepts these strings. `knowledge_markdown.ts:64–97,116–125` replaces the math, entity or block before resolving the wiki target. Fall back to the verified note ID for affected titles and skip unsafe labels until they round-trip. Keep ordinary ampersands eligible.

## Corrected findings

3. **Major, resolved — Supported TeX citations.** `knowledge_mentions.ts:31–41,74–82,104–111,153–169` masks complete recognized calls before Markdown consumes escapes. `writing_ranges.ts:258–265` preserves line endings and offsets. My incoming and outgoing checks rejected citation-only matches and direct edits to `\cite{Alpha}`, grouped keys, optional locators, multiline calls and bracketed citations. Only a following prose occurrence changed, including after a supplementary Unicode character. See `../tests/unit/research_note_sources.test.ts:147–165`.

4. **Minor, resolved — Ask reply during typing.** `qiqqa_library.ts:581–585` signals edits before composition handling or the filter delay. `main_tab_library.ts:102–110` revokes the matching answer immediately. `main_doc_detail.ts:164–185,191–203` rejects stale success and failure paths. Ten isolated scenarios covered a changed value, composition, clearing, reverting, a failed request, a foreign input event, unchanged input, library switch, closing and a newer request. Only the two valid replies redrew and retained page 2. `../e2e/looseleaf_search.spec.ts:165–196` also checks focus after the delayed refresh.

5. **Minor, resolved — Ambiguous titles.** `knowledge_mentions.ts:48–58,81–82,110–111` verifies title identity or uses a unique stable ID. My probes confirmed that duplicate titles, `Protocols #2`, pipes, closing brackets and leading at-signs opened only the intended note in preview and graph. Both directions produced identical links. `Research & Design` retained its readable title. See `../tests/unit/research_note_sources.test.ts:167–188`.

I reviewed source and test code and ran focused Node 22 checks in memory. The Ask check used the actual extracted event and request handlers with a deferred desktop reply and simulated UI callbacks. I ran no browser, build or broad suite.
