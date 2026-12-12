# Looseleaf in Research Studio and Focus, independent round 2

**Hold.** One major keyboard issue, one minor consistency issue and zero blockers. All three round 1 findings are fixed in `3ac04021eb9ac5dbfe7b8879cec996384f8f0500`. The review covers the Studio and Focus appearance changes against `b6aeebf` and the shared modal behavior used by Studio. Paths below are relative to `apps/desktop`.

| Category | Score / 10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.6 | The running timer, editor warning and chart surfaces use their intended color pairs. |
| B Consistency with Looseleaf | 9.5 | Eight project areas share the paper materials and compact treatment. A secondary picker still loses Studio preferences. |
| C Guardrails and security | 9.9 | Local paper assets, scoped CSS and theme properties. No added network, dependencies or untrusted HTML in the styling changes. |
| D Data safety and sync | 9.8 | The appearance changes do not modify project or timer data. The unsaved draft warning still requires an explicit choice. |
| E UX and accessibility | 9.2 | Contrast passes. Focus can remain in the workspace underneath a visible modal. |
| F Code quality and tests | 9.4 | Good coverage of contrast and active timers. Add a regression for a disabled first control and a removed focused element. |

## Findings

1. **Major. Keyboard focus can stay behind a Studio dialog.** In Evidence, open Add from Clipboard Stack when the first clip belongs to a replaced PDF of a paper still in the library. `src/research_evidence.ts:67–81,264–265` correctly disables that choice. `src/ui_modal.ts:89–90` selects it regardless. A disabled button cannot receive focus, so the opener remains active. The new Tab handler at `src/ui_modal.ts:10–20` immediately returns for focus outside the dialog. A second path occurs when Keep changes in `src/research_recovery.ts:66–69` replaces its own focused button and `src/ui_modal.ts:77–79` does not restore focus. Select the first visible, enabled body control or Close on entry. After a repaint that removed the focused element, choose a usable control while respecting any active child dialog. Test both paths, Tab and Shift+Tab, and restoration to the original trigger.
2. **Minor. The clip picker drops the large type setting and uses a different title treatment.** `src/research_evidence.ts:73–77` sets only the body's accent. At large Studio text size with Deep ocean on a light theme, the picker misses the larger scale and its title retains the light shell palette. Use `themeStudioModal` from `src/research_shared.ts:184–197` as the editor and guide already do. In `src/styles/looseleaf_studio.css:251–264`, extend the paper selectors to the picker and the draft recovery body so the shared reset cannot erase their grain.

## Verification

I ran 11 focused Node 22.24.0 tests in `looseleaf.test.ts` and `a11y_contrast.test.ts`. All passed. Independent calculations using the application's palette and contrast functions passed all 2,692 sampled combinations for 24 palettes and the Ocean timer. The weakest warning against textured paper measured 6.48:1. The action marker floor was 4.60:1. The expanded Ocean timer measured 16.05:1 at rest and 10.81:1 on hover. The updated dialog selectors at `src/styles/looseleaf_studio.css:255–264` outweigh the reset at `src/styles/inline_extracted.css:870–875` for both the editor and guide.

I reproduced the disabled first button with the actual modal and PDF identity functions in Node using a minimal DOM stand-in. A matching PDF received focus, while a stale PDF left focus outside and Shift+Tab unhandled. I inspected the integration team's Deep ocean, timer hover and Split Studio captures and both personas' eight successful `looseleaf.spec.ts` results in `int130apw.log`. The run's two unrelated Classic batch notification failures are outside this lane. I did not launch a browser, build the app or run native WebView tests.
