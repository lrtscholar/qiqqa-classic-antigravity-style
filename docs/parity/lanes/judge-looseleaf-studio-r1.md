# Research Studio and Focus on Looseleaf, independent round 1

Review of `edcb7e8` versus `b6aeebf` for the Studio and Focus appearance lane. **Hold** for two contrast issues. No blockers.

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.4 |
| B Consistency with Looseleaf paper | 9.5 |
| C Guardrails and security | 9.9 |
| D Data safety and sync | 9.9 |
| E UX and accessibility | 9.0 |
| F Code quality and coverage | 9.4 |

1. **Major. The running timer becomes hard to read in expanded Deep ocean on daylight Looseleaf.** Start Focus, choose Deep ocean in Studio and expand it. `src/styles/research_studio.css:389,399–406` keeps the timer in view and sets its inherited text to `#afc2da`. The button in `src/focus_panel.ts:611` uses `--q-surface` with `--q-text` at `src/styles/focus_panel.css:79–89`. The parent still supplies Sage and Cream’s `#f8f5ee` surface. That existing mismatch gives 1.67:1. The new hover wash from `src/styles/looseleaf_shell.css:246` paints `#fdf2ba` for 1.61:1. Bind the expanded Ocean footer’s surface, hover, link and border to the Ocean colors and test a running or paused timer both at rest and on hover. The current expanded layout test at `e2e/research_studio.spec.ts:272–309` leaves the timer idle, which hides the button.
2. **Major. Night warnings lose contrast over the new slip texture.** `src/styles/looseleaf_studio.css:26–29,154–161` uses the global error ink on a textured slip. Open the Evidence timeline for a project with an unavailable source. Its unavailable count in `src/research_timeline.ts:90,158–166` uses that ink via `src/styles/research_timeline.css:38`. In Night Library, `#f98585` on `#2d413a` measures 4.52:1 before texture and about 4.06:1 at the light grain extreme in `e2e/fixtures.ts:30–46`. Seven night palettes failed this calculation. Derive a Looseleaf warning ink with the full stationery surfaces and texture headroom. Test the count or a Practice error in dark mode.
3. **Minor. The shared dialog reset suppresses the paper grain on the guide and editor bodies.** `src/styles/inline_extracted.css:870–875` uses an ID inside `:not()` on the body class in `src/ui_modal.ts:36`. Its background shorthand overrides `src/styles/looseleaf_studio.css:255–257`. Qualify the latter with `:is(#rs-editor, #rs-guide)` and confirm the resulting background image. The form warning on Escape after editing a project title also needs the contrast fix above.

I inspected the integrated Overview, Papers, Atlas and Ideas screenshots and accessibility reports, including the later 84-sample Overview check. The paper framing, active pen marks, chart ruling and subdued decoration read consistently. The wide sidebar breakpoint, compact switches, mobile wrapping, focus styling and isolated Focus room scenery are preserved in code. The stylesheet adds no data writes or remote requests.

All four local Looseleaf unit tests passed. I independently computed contrast from the actual 24 palettes with the application’s WCAG functions. The lowest marker contrast measured 4.597:1, with card ink and accents clearing 4.5:1. The findings above use source tracing and contrast calculations. I did not launch Chromium or a native build in this review.
