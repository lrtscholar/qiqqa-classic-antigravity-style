# Project Writing independent review, round 1

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 7.8 |
| B Lane promises | 8.2 |
| C Guardrails and security | 8.0 |
| D Data safety and sync | 6.5 |
| E UX and accessibility | 9.0 |
| F Code quality and tests | 8.4 |

**Fail. Two blockers.** Reviewed the integrated on-disk Writing lane and its destinations. Paths below start in `apps/desktop/src/`. All 13 Writing unit tests passed on Node 26.13.1. Additional in-memory checks reproduced findings 1, 2 and 4. Stale and quota-failed project writes retained the saved draft. A failed Notes write rolled back and a successful one produced a link that parsed to the original document ID and page. No build or browser interaction was performed.

1. **Blocker. A rename edits unrelated libraries and original quotations.** `research_bus.ts:67,179–181`, `studio_vault_core.ts:62,100–112`, `research_bus_core.ts:216–223,252–262`. The default rename rule runs on the entire serialized projects store. A single rename in a validated two-library fixture made eight edits across both libraries, including captured highlight text, inline code and escaped mentions. Exclude the projects store from generic substitution. Restrict automatic edits to recognized draft citations in the owning library with an unambiguous source identity. Leave other text and evidence untouched. Add a two-library regression test.

2. **Blocker. A clean draft can cite the wrong paper in Writer.** `research_writing.ts:505–510`, `office_writer_core.ts:308–321,340–343,403–406,426–434`. With SourceA and SourceB, Writing accepted `[@SourceA] [@sourceb]` but IEEE Writer rendered `[1] [1]`. The cluster `[@SourceA,@SourceB]` yielded one bibliography entry. Writer also turned part of an email address and an escaped mention inside a captured quotation into numbered citations, and counted a fenced example. Share a token parser across validation, bibliography and rendering. Resolve and number by canonical document identity, preserve literal spans and test these drafts end to end.

3. **Major. Writer mixes imported metadata into trusted markup.** `office_writer_core.ts:276–283,332–339,449`, `office_writer.ts:345`. Author names and title fallbacks enter the inline citation after escaping the source line. Writer then treats the result as trusted HTML. Escape each metadata value before interpolation and test punctuation and markup-like titles in the destination preview.

4. **Major. Append changes both manuscripts.** `main_research.ts:125`, `office_clip_target.ts:8–12`. Appending stripped the previous ending’s spaces and blank lines, four leading spaces on the incoming code line, and a trailing Markdown hard break. Keep both strings verbatim and add only the missing separator. Test exact saved content.

5. **Major. Pending recovery ends with the window.** `research_studio.ts:26–46,55–62`, `studio_vault.ts:178–188`. Failed or conflicting edits live in a module map. The unload flush covers successful storage writes only. Prompt before closing or reloading while drafts are pending, including after switching projects. Offer download and recovery before leaving.

6. **Major. Undo lacks a fallback.** `research_writing.ts:392–402`, `research_studio.ts:135–137,154`. When native insertion fails, replacement uses `setRangeText` and saves immediately without recording a reversible edit. Navigation also rebuilds the editor. Keep a per-project reversible snapshot for programmatic edits and test forced fallback, repair and plan insertion.

7. **Minor. Reference cards hide sample status.** `research_writing.ts:185–203`, `sample_library.ts:8–18`. The citation chooser gives bundled examples the same presentation as user papers. Mark sample references visibly and in accessible button names, including during key repair.
