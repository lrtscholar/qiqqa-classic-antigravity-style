# Scholar independent review · Theme transitions

| Category | /10 | Assessment |
| --- | ---: | --- |
| A Correctness | 9.8 | The Novice button switches its text and fill together in both directions. |
| B Parity | 9.8 | Retains theme selection and live preview per `docs/zotero/GAP_MATRIX.md:77,117`. |
| C Guardrails and security | 10.0 | Three CSS declarations. No dependency, network or permission changes. |
| D Data safety and sync | 10.0 | Leaves settings persistence and editor state untouched. |
| E UX and accessibility | 9.8 | The Novice and Unsplit controls retain paired text and fill colors. |
| F Code quality and tests | 9.6 | Small, scoped overrides. The immediate contrast audit remains intact. |

**Pass for the reviewed rules.** Zero blockers, majors or minors remain. Reviewed the two CSS files against `55338be0`. Paths below start at `apps/desktop/`.

1. **Resolved during review — Unsplit on exit from a skin.** `src/qiqqa_dock_layout.ts:193` gives this button both `dtl-top-pill` and `dtl-unsplit-pill`. The general rule at `src/styles/qiqqa_classic.css:1976` animates background for 110 ms. The added override at lines 2898–2904 now restricts that control to border and transform transitions on exit from the gallery, avoiding the same contrast issue in split view.

**Why the fix works.** The persistent button at `src/main_app_render.ts:41,62–66` originally combined the old Looseleaf orange (#df6b3c) with new white text for 3.33:1. The selected LaTeX red (#990000) and white yield 8.92:1. See `src/theme_palettes.ts:280`, `src/theme_gallery.ts:195` and `src/theme_skin.ts:54–62`. The new `src/styles/theme_skins.css:92–99` overrides line 76 to animate only transform and shadow. On return to Classic or Looseleaf, `src/styles/qiqqa_classic.css:624–630` limits line 616 to the border.

**Verification.** Node 22.24.0 passed all 10 tests in `tests/unit/theme_gallery.test.ts`, including primary fills at lines 61–78. The audit at `e2e/guardrails.spec.ts:82–94` and the contrast threshold at `e2e/fixtures.ts:75–80` are unchanged. Ratios above are calculated from the source colors. The integration lead reports the original Gallery guardrail passed on elena-veteran and arthur-low-vision. I verified the reverse Unsplit rule by reading the final CSS cascade and reran the 10 unit tests. I did not run a browser or build.
