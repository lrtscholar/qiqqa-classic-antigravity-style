# Research Studio integration review, round 2

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.7 |
| B Workflow parity and lane promises | 9.6 |
| C Guardrails and security | 9.8 |
| D Data safety and sync | 9.7 |
| E Usability and accessibility | 9.5 |
| F Code quality and tests | 9.7 |

**Pass at `7c5df65` against `27f2509`. Zero open blockers, majors or minors in scope.** I applied the shared brief and judge rubric to the integrated Writing, Brief and Guide changes in `6c74369` and `7c5df65`. Paths below start at `apps/desktop/src`.

## Findings and resolutions

1. **Major, resolved. Literal evidence became a different paper’s citation.** Inserting a clip from A containing `{example}` used to cite B during InCite reformat. `research_writing_core.ts:253–336` now records exact spans as it constructs each excerpt and plan. `research_writing.ts:514–534,568–581,663–683` carries those spans through preview, padding and insertion. `office_clip_target.ts:37–55` shifts them with the Writer append. I verified A retained its ID and page, B stayed absent and an independently typed `{typed}` still worked. Reformatting a second time made no changes.

2. **Minor, resolved. Repeated at-signs hid a genuine reference.** A final `x@@example` could be read as a command followed by its argument. `writing_ranges.ts:277–282` escapes both signs and both braces on standalone Markdown paths. `writing_citations.ts:250–255,363–367` handles literal escapes once. Copy, download and recovery share the conversion in `research_writing.ts:646,650` and `research_recovery.ts:75`. I confirmed real markers stayed active alongside literal examples, unknown placeholders, email addresses and links.

3. **Minor, resolved. A restored draft with a foreign binding silently cited a local namesake.** `research_brief.ts:273,467` and `research_guide.ts:43` supply the active library to `research_brief_core.ts:31–37`. With identical keys and document IDs in different libraries, Writing and Brief agreed on “Source changed”. The export omitted the foreign reference and local link. Matching ownership still worked.

4. **Minor, found and resolved during this pass. Quotes spanning two copied passages suppressed the first citation in portable Markdown.** At `6c74369`, a clip beginning with `“Opening {example}` and another ending with `Closing (@example)”` reproduced the omission. I found 42 failures across 176 boundary cases and 14 failures in 56 preview and DOCX checks. `writing_ranges.ts:283–295` protects those delimiters, `writing_citations.ts:363–367` renders punctuation once, including inside URLs, and `word_transfer.ts:84–130` keeps the restored punctuation literal while adjusting subsequent offsets. All these checks passed on the reviewed head.

## Independent verification

- Node 22.24.0 passed 299 tests in 21 targeted files, run serially. No tests failed or were skipped. The focused diff check passed. All changed source TypeScript files are under 1,000 lines. No new dependency, network call, sync operation or storage key appeared.
- All 1,788 independently generated cases passed. I ran 1,200 syntax combinations, 176 delimiter combinations, 80 insertion placements, 40 save and reload transfers, 12 library checks, 56 preview and DOCX comparisons, 112 Quick Word ownership checks and 112 entity and URL cases. These used disposable memory storage and synthetic inputs. I inspected exported DOCX XML and ran the actual citation planner and reformatter.
- This review covered the changed handoffs. It did not run a browser, native app, system clipboard, external Word processor, build, full CI or visual audit.
