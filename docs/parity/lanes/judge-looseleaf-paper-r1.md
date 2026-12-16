# Looseleaf shared workspace review, round 1

**Hold** at `865b786` against `b6aeebf`. Three major findings. No blockers. The pass threshold is 9.5 in each category.

| Category | Score | Evidence |
| --- | ---: | --- |
| A Correctness | 9.2 | A redraw can reverse a pending evidence relationship. |
| B Design and behavior parity | 9.7 | Sage linen separates working sheets, index pads and slips. Blue ink and restrained highlighting distinguish actions and selection. Compact density removes tape and clips. |
| C Guardrails and security | 9.8 | Local artwork, no new dependencies or network calls, and escaped literal quotes and identifiers in the new evidence and guide markup. |
| D Data safety and sync | 9.0 | A failed local save can clear a new quotation from the form before it is stored. |
| E UX and accessibility | 9.1 | Keyboard navigation, explicit labels and selection indicators improved. Some user-chosen colors leave section links unreadable. |
| F Code quality and tests | 9.4 | Shared styling, narrow modules and practical interaction tests. Missing regressions for the three cases below. |

## Findings

Paths are relative to `apps/desktop`.

1. **Major. A failed evidence save still clears the quote.** `src/discourse_ledger.ts:108–109,377–387`. With a storage double that throws on write, submit a paper and quotation. The storage layer reports the failure, but the ledger displays a linked quote and clears the editable input. Reopening the ledger in the same session loses the quote. The older helper discards the boolean result and the new `render(cid)` explicitly excludes this draft. Have the helper return the result. Save a proposed update before replacing the displayed claims or clearing a draft. Keep the quote recoverable, restore focus and test a successful retry. Apply the same check before clearing inputs or announcing success on other ledger writes.
2. **Major. A pending relationship can switch from Contrasts to Supports.** `src/discourse_ledger.ts:166–171,278–281`. On claim B, select Contrasts before filling anything else. Submit a paper and quote on A. B now shows Supports. The snapshot skips the second control when deciding whether a draft exists. Preserve all unsubmitted groups, or count any nondefault relationship. Extend `e2e/looseleaf_reference.spec.ts` with a relationship-only draft and verify the relationship persisted after linking.
3. **Major. Dark custom paper makes index text fail contrast.** `src/theme_appearance.ts:163–164,176–182`, `src/styles/looseleaf_settings.css:117,135–136`, `src/styles/looseleaf_reference.css:98–107,235–236`. Starting with the default custom colors, set only Paper to `#111111`. The production palette functions return white for all three inks and `#94b0a5` for the pad, a ratio of **2.33 to 1** before grain. This affects the Configuration and Manual indices and evidence pads. Use surface-specific ink or adapt derived stocks toward the paper when no single ink can pass. Keep the saved custom choices intact. Test contrasting desk and paper values in both directions.

## Verification

I ran 78 passing Node tests across Looseleaf, theme gallery, contrast, Home, start formatting and corrupt stores. I reproduced both ledger failures with production event handlers, isolated in-memory storage and DOM doubles, and measured custom colors using the production contrast functions.

I traced the shell, Home, settings, palette, guide, reader, split and tool styling, Manual and Discourse. I inspected supplied Configuration, guide, Reader, split, claims and Manual captures and the earlier integration logs. Those runs recorded 18 of 18 and 10 of 11, with one timeout reopening the ledger through the palette. I did not run a browser, build or typecheck. Separate judges cover Library, Studio, specialist suites and Expedition.
