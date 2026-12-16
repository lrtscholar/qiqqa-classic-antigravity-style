# Looseleaf Studio and shared dialogs — independent review 3

Reviewed `abc6bc3`, including `cd74b57`. **Hold** with zero blockers, one major and two minors. The pass mark is 9.5 in every category. Paths below are relative to `apps/desktop/`.

| Category | Score |
| --- | ---: |
| A Correctness | 9.6 |
| B Parity with the shared paper design | 9.4 |
| C Guardrails and security | 9.9 |
| D Data safety and sync | 9.8 |
| E UX and accessibility | 9.1 |
| F Code quality and tests | 9.6 |

## Findings

1. **Major — Deep ocean can make the picker and recovery headings unreadable on gallery skins.** `src/research_shared.ts:185–198` applies the Studio palette to the title bar. `src/styles/research_studio.css:19–20,65–77` sets the text to Ocean ink. `src/styles/theme_skins.css:242–244` forces the shell header background to remain in place. For `g-st-cream`, text #f0f6ff against #e6cfb8 yields 1.38∶1. Using the app’s resolved palette and skin tokens, 154 of 218 skinned gallery themes fall below 4.5∶1 with Ocean. The 24 Looseleaf themes have no active skin and escape this collision. Set `--sk-head-bg: var(--rs-surface)` on the scoped Studio title bar. Cover a light gallery skin with Deep ocean and both new dialogs in the browser.
2. **Minor — Large type skips the two new headings.** `src/styles/research_guide.css:131–144` applies Studio heading and close-button sizing only to guide and editor. The picker and recovery inherit the 14px heading size at 1× in `src/styles/looseleaf_overlays.css:73–76` even though the large setting supplies 16px in `src/styles/research_studio.css:79–83`. Include `#rs-clip-picker` and `#rs-draft-recovery` in the title bar, close-button and narrow-width rules.
3. **Minor — A nested dialog can lose its return target when the parent redraws.** In an isolated shared-modal harness, open a child, rerender the parent so it replaces the opener, then close the child. `src/ui_modal.ts:84–89` focuses the detached opener, leaving the document body active. The parent then declines Tab at `src/ui_modal.ts:18–19`. The regular Studio paths tested retain their opener. If restore leaves the body active, focus an enabled control or Close in the newly exposed parent. Keep any focus set by the close callback.

## Verification

- Ran both `looseleaf.test.ts` and `a11y_contrast.test.ts` with Node 22. All 11 tests passed. Independently checked 1,056 ink and textured stock combinations across all 24 Looseleaf palettes. Minimum contrast was 4.55∶1, with warning ink at least 4.70∶1. Deep ocean expanded timer text measured 16.05∶1 at rest and 10.81∶1 on hover by token calculation.
- All 41 targeted assertions passed in a lightweight DOM harness using the real modal and theme functions. Checks included disabled, hidden and inert controls, Close fallback, two-way tab wrapping, Escape, child keyboard ownership, connected opener restoration, focused control replacement, and Ocean and large-type attributes on both body and title bar. Finding 3 came from an additional combined-case probe.
- `src/styles/looseleaf_studio.css:251–264` applies paper grain to all four dialogs above the extracted background rules. The stale PDF guard and recovery checks remain in place. No new storage, sync, network or dependency path was introduced.
- Reviewed the integration runner’s 18 passing day/night checks from before the focus repair. Browser verification of the revised dialogs remains with the integration runner.
