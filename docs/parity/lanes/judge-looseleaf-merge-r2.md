# Independent review of the integrated Looseleaf changes, round 2

| Category | Score | Evidence |
| --- | ---: | --- |
| A Correctness | 9.6 | Theme, density, pen and reader controls repaint the live workspace. A delayed hover can outlive the drawer. |
| B Design and behavior parity | 9.8 | The Studio, ledger, reader and split editor share paper, ink and selection cues. Page content keeps its own typography. |
| C Guardrails and security | 9.8 | Local appearance and revision helpers, literal text rendering and existing public interfaces. No new network or package surface. |
| D Data safety and sync | 9.5 | Open drafts survive remounts, conflicts and failed writes. A primary file change warrants a fresh confirmation. |
| E UX and accessibility | 9.6 | Retry recovers keyboard focus. The command palette follows deliberate motion. The sampled controls and colors passed. |
| F Code quality and tests | 9.7 | Shared repaint hooks, weak ownership of drafts and direct two-editor, storage, focus and page identity checks. |

**Pass on `967d2c8d5bbecb00fee4dcf0bf2b5cefcf1c4e2e`.** Zero blockers, zero majors, two minors. I reviewed `39f49c0` and `967d2c8` in the combined design, with the round 1 report as the baseline. Paths are relative to `apps/desktop`.

## Findings

1. **Minor. Reconfirm a replaced source.** `src/discourse_ledger.ts:379–389,470–487` restores a pending paper by document ID alone. Keep an unfinished quote, switch tools, promote another primary file under the same paper (`src/attachments_ui.ts:206–231`, `src/browser_library.ts:588–601`) and return. In my Node probe the picker still selected that document. With a changed key, explicitly pressing Link evidence committed a quote from file one as `@beta` under file two. The Word outline carried the new key. The picker shows the current key and saving needs a click, but the locator can refer to the earlier version. Store the selected source identity including file identity with the pending values. On mismatch at restore or submit, retain intent, locator and quote, clear the paper and explain why it needs confirming.
2. **Minor. A previous hover can change the theme after Escape.** `src/theme_picker.ts:243–246` schedules a preview unconditionally. `src/quick_appearance_drawer.ts:376–384` restores the saved palette and removes the drawer. I bound the live gallery handlers, triggered pointer entry, restored the saved theme and detached the cards before the timer fired. The DOM changed from Classic to Looseleaf after 260 ms. Saved settings stayed intact. Check that the card is connected and hovered in the delayed callback, and cover immediate Escape.

## Round 1 verification

1. **Pending quotation loss resolved.** `src/main_app_render.ts:54–89`, `src/main_shell_actions.ts:529` and `src/quick_appearance_drawer.ts:259–269` update appearance in place. `src/discourse_ledger.ts:142–167,203–253,365–389,518–528` separates drafts by tab, library and claim. In handler probes the four fields survived a remount, stale save and quota refusal. A different tab, library or changed claim inherited no fields. During a queued save a remounted pane waited, cleared a successful submission once and retained a failed one.
2. **Peer selector resolved.** `e2e/looseleaf_reference.spec.ts:132–171` finds the Paper combobox by role and accessible name, reaches the conflict and retries by keyboard.
3. **Retry focus resolved.** `src/discourse_ledger.ts:240–247,394–396` focuses the replacement Link evidence button while retaining the draft. `src/command_palette.ts:269–281` ignores stationary pointers and keeps selection and ARIA in agreement.

## Verification limits

I ran 129 targeted tests on Node 22, checked whitespace and exercised production handlers with DOM, storage and transaction doubles. Across 468 alternating applications of 24 Looseleaf and 234 other themes, all 21,294 color comparisons met their thresholds. The typeface and scaling held, unused theme variables cleared and detached hosts received no repaint.

I reviewed supplied Studio, Discourse, Reader and split PDF with Word screenshots. The accessibility evaluator reported zero issues across 3,448 samples from 36 supplied captures. Integration logs record 12/12 reference, 52/52 paper and 1,506/1,506 unit passes on the integration snapshots. I ran no browser, build, native application or CI job.
