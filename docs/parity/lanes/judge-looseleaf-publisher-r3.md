# Looseleaf Publisher independent review, round 3

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.5 |
| B Parity with the Publisher brief | 9.6 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 9.6 |
| E UX and accessibility | 9.5 |
| F Code quality and tests | 9.6 |

**Pass for desktop preview.** Reviewed `9b57f15cedc58bee94926e211c633ee4b8444d0d` over round 2 at `ec76e3b2`, original base `ec59af0`. No new Zotero matrix rows are claimed. There are no open blockers or major findings from the requested review. Frontend paths below are relative to `apps/desktop/src/`.

1. **Minor — Replacing a sentence can trigger a false warning for a dotted key.** With `@foo.bar` inserted through the picker, I replaced `Study @foo.bar.` with `Look Study @foo.bar. More.` in one edit. The unchanged paper was flagged as `@foo` and compilation stopped. `main_publish_view.ts:103–111,514–529` uses Writer’s binding relocation, which can shorten the key at `writing_ranges.ts:941–946` because `writing_markers.ts:37` excludes periods. Preserve the full original marker when relocating a unique exact match, with a regression test for a single replacement spanning both sides of a dotted key. Separate prepend and append edits work. I verified that deleting the marker and reselecting the paper restores the exact text, compilation and PDF export.

**Retest results.** All 25 focused tests passed with Node 22.24.0, covering Publisher, desktop commands, inline styles and Vite layers. Independent in-memory probes verified the following.

- Reassigning a paper key after insertion blocks initial compilation, recompilation and all four file exports. Reselecting the paper restores export. A separate library can still use the same key. Returning to the first library restores its own binding.
- Source and Word dialogs reject in-place changes. Quoted and indented references receive a bibliography and changes to their metadata retire the old PDF. Nested block comments no longer suppress an active bibliography.
- Unzipped Word XML and Pandoc preserve `[@foo.bar; @Other]`. LaTeX produces `\cite{foo.bar,Other}`, escapes a percent sign in a heading and honors Nature. Word’s effective citation mode is visible.
- Simulated save-dialog failures were reported for source, PDF and formatted DOCX paths. Cancellation remained quiet. The bridge now distinguishes native errors from cancellation at `bridge.ts:478–498,511–529`.

**Verification limits.** I used the miniature DOM, real DOCX packager and simulated native calls. Browser layout, keyboard interaction, native compilation, Rust tests and opening files in Word remain with integration. Shared Looseleaf styles, visible labels, status announcements, desktop gating and image isolation remain intact in source. Drafts stay in memory per library and manually typed keys resolve against the current catalog. No repository changes.


## Final verification at `af66097a87ed80a5c9369dd4215e36f5492751f3`

**Pass. The round 3 minor is resolved.** The final scores supersede those above.

| Category | Final score / 10 |
| --- | ---: |
| A Correctness | 9.7 |
| B Parity with the Publisher brief | 9.7 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 9.7 |
| E UX and accessibility | 9.6 |
| F Code quality and tests | 9.7 |

The correction at `main_publish_view.ts:109–119` checks the full dotted key against the prior paper ID. I repeated the original sentence edit and a dock redraw. Both retained `@foo.bar`, compiled and allowed PDF export through the simulated bridge. A subsequent ID change stopped recompilation and named the full key in the warning. All four targeted citation tests passed, including changed suffixes and deletion of one repeated marker.

The picker inserts a citation binding without quoted source text. `captured: []` at `main_publish_view.ts:593` satisfies `SourceTransfer` in `writing_ranges.ts:56` and leaves the ID binding intact. This follow-up was limited to those changes. The native and browser verification limits above still apply.
