# Independent review 4 of Looseleaf in Research Studio and shared dialogs

**Pass on `87ecbe1`.** Every category clears 9.5. Zero blockers, majors or minors remain. I reviewed `0e7e1aa`, including `ffb8a02` and `c09d6cd`, then independently checked the custom color repairs in `c31bf90` and `87ecbe1`. Paths are relative to `apps/desktop/`.

| Category | Score / 10 | Evidence |
| --- | ---: | --- |
| A Correctness | 9.8 | Replaced controls and nested dialogs restore usable focus. Both title and body follow the chosen Studio appearance. |
| B Parity with the shared paper design | 9.7 | The guide, editor, clip picker and recovery share paper, grain, title sizing and narrow layout. Ocean retains its own stock. |
| C Guardrails and security | 9.9 | The fixes use existing CSS, local settings and dialog helpers. They add no dependency, network route or untrusted markup. |
| D Data safety and sync | 9.8 | Derived colors preserve stored choices. The stale PDF check and explicit draft discard with an identity check remain in place. |
| E UX and accessibility | 9.7 | All sampled contrast pairs pass. Large type, keyboard cycling and child dialog ownership held in focused checks. |
| F Code quality and tests | 9.6 | Small, shared changes with direct regression tests for computed colors, focus and custom palettes. |

## Findings resolved

1. **Major, gallery headings.** In `src/styles/theme_skins.css:242–245`, the skin supplies an overriding background. The old pairing reproduced 154 failing Deep ocean headings among 218 skinned themes. `src/styles/research_guide.css:131–143` now sets the title's skin variable from the Studio surface. The minimum gallery heading contrast is 13.82∶1. The picker regression in `e2e/looseleaf.spec.ts:153–177` checks the two computed colors.
2. **Major, custom contrast.** With the default custom desk and Paper set to `#111111`, the active Spruce goal in `src/styles/research_guide.css:38–42` measured 1.66∶1 on the first pin and 3.91∶1 after the shell repair. `src/theme_appearance.ts:163–203` now checks all four ink choices against the working surfaces. `src/styles/looseleaf_studio.css:40–48` uses those inks and the checked hover wash. The same goal now measures 13.88∶1. `tests/unit/looseleaf.test.ts:61–82` covers conflicting desk and sheet colors.
3. **Minor, large type.** `src/research_shared.ts:185–198` applies the selected type size to both sides of the dialog. All four titles use the 16px large-type floor in `src/styles/research_studio.css:79–83` through the shared rules in `src/styles/research_guide.css:126–148`.
4. **Minor, detached opener.** `src/ui_modal.ts:43–44,85–103` remembers the parent and selects a usable control or Close if a redraw removed the original trigger. A close callback that establishes focus keeps it.

## Independent verification

I ran 35 passing Node 22 tests across Looseleaf, contrast, Research Studio and Project guide. A lightweight DOM harness exercised the actual modal and theme functions with 110 passing assertions, including disabled, invisible and inert controls, two-way Tab wrapping, redraws, Escape, close veto and nested restoration.

I parsed the CSS and evaluated the production palette functions against 258 built-in themes and five accents. All 15,480 checks passed, including selected goals, title bars, body ink and textured paper. All 10,500 additional checks across 100 custom desk and paper combinations and five accents passed. The lowest sampled custom text contrast was 4.82∶1. These are computed checks. The integration runner owns browser, build and native verification.
