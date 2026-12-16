# Looseleaf Publisher independent review, round 2

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.9 |
| B Parity with the Publisher brief | 9.2 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 8.8 |
| E UX and accessibility | 9.3 |
| F Code quality and tests | 9.4 |

**Below the 9.5 per-category pass bar.** Reviewed `726a1dc9` and `ec76e3b2225daaa4600a5f990d958269d5fa17b7` over round 1 at `18640b47`. The original base is `ec59af0`. No new Zotero matrix rows were claimed. Frontend paths below are relative to `apps/desktop/src/`.

1. **Major — Picked citations can change owners before compile or save.** `main_publish_view.ts:498–514,180–194,236–253` checks the paper ID when inserting a citation. The draft retains just the textual key. I picked `@Paper:1` for p1, replaced the record with p3 under the same key, then compiled. Both an initial compile and a recompile silently accepted the new binding. After a fresh catalog array and a redraw, all four browser formats also downloaded without warning. Preserve picker-originated key/ID bindings per library through redraws. Recheck them before compilation or export, surface a changed source, and allow explicit reselection. Keep a recovery path for saving the draft.

2. **Major — The Typst reference list can miss real citations and allow stale PDFs.** `main_publish_view.ts:66–85,186–188` uses Markdown protection from `writing_citations.ts:233–234,414–423`. In the miniature DOM, compile `See @Other.` followed by a line containing four spaces and `Study @Paper:1.` Change p1’s title in place and export. The old PDF is written. A second line of `"Study @Paper:1."` reproduces the same bug. Without `@Other`, neither draft receives a bibliography. Also, `/* Outer /* inner */ #bibliography("old.bib") */` suppresses a genuine bibliography. Use Typst-aware scanning for both bibliography detection and freshness checks, including nested comments, raw literals, indentation and quotation marks.

3. **Minor — Dotted citation groups are still rewritten incorrectly.** `main_publish_view.ts:103–116` handles a lone dotted key. Actual Word XML and Pandoc downloads changed `[@foo.bar; @Other]` to `[[@foo.bar]; [@Other]]`. LaTeX emitted `[\cite{foo.bar}; \cite{Other}]`. Preserve or consume the bracket group as one unit, including dotted keys.

4. **Minor — Word’s selected mode remains unclear.** `main_publish_view.ts:17,284–286,384–391,417–419` offers four style names but passes only a numeric flag for existing DOCX files. Display the effective numeric or author–date mode beside Format DOCX.

5. **Minor — Dialog errors appear identical to cancellation.** `bridge.ts:478–495,509–524` swallows picker errors. `main_publish_view.ts:225,252,273,278` silently returns. Keep cancellations quiet and report failed dialogs.

**Retest evidence.** All 19 focused Node 22.24.0 tests passed. Separate in-memory probes confirmed that the Word dialog race, source key rename, tag/abstract invalidation, ordinary comment and raw-example handling, single dotted keys, LaTeX percent escaping and Nature style are fixed. I reviewed native ID validation, XML insertion before final section properties, and their new tests in source. The shared XML dependency already exists in the workspace. The first round’s positive Looseleaf, accessibility, local-first and image-isolation checks still apply. I ran no builds, Rust tests, browser, PDF compiler or Office application. The repository stayed clean.
