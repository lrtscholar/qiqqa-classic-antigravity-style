# Looseleaf Knowledge and Office independent review, round 1

**Needs a fix.** One major finding, zero blockers. Reviewed the claims in `looseleaf-suites.md` for `b6aeebf..e85a5b1ad04bd2ad4478f73967f0e41057c08713`. Each category must reach 9.5.

| Category | Score | Evidence |
| --- | ---: | --- |
| A · Correctness | 9.7 | The Knowledge and Office switches restore focus after repaint in `src/knowledge_productivity_suites.ts:475–478` and `src/academic_office_and_stats_lab.ts:186–188`. |
| B · Visual and behavioral parity | 9.6 | Notes, databases, study and Office share the desk, paper, ink, clipped pads and selected text treatment. The split view keeps manuscript and canvas backgrounds distinct. |
| C · Guardrails and security | 9.9 | `src/office_styles.ts:5` uses the CSP-compatible stylesheet helper. Slide titles and deck paths pass through the HTML template helper. No new network path or dependency. |
| D · Data safety and sync | 9.9 | The switch still awaits persistence. No change to document, card, sheet or sync formats. |
| E · UX and accessibility | 9.0 | Pressed states and keyboard access improved. Selected view text loses contrast on hover across 22 paper themes. |
| F · Code quality and tests | 9.6 | All changed suite TypeScript modules stay under 1,000 lines. New tests cover focus, paper isolation, color scales and reason spacing. The selected hover state needs coverage. |

## Findings

1. **Major · Hovering an active view can make its label hard to read.** Paths below are relative to `apps/desktop`. The selected Study and Note view buttons carry both the view attribute and primary class in `src/knowledge_anki.ts:172–173` and `src/knowledge_obsidian.ts:281–282`. In `src/styles/looseleaf_suites.css:86–104`, the primary hover selector has specificity (0,5,0), overriding the selected view background (0,4,0). Its foreground remains `--ll-highlight-ink`. This puts the normal ink on the action marker. A Node 22 calculation using `looseleafColors` and `contrastRatio` found 22 curated themes below 4.5:1, including Night Library at 1.84:1 and Charcoal Chalkboard at 1.40:1. Keep the swipe and its ink together on selected view hover, or set `color: var(--ll-action-ink)` alongside the action background. Add a dark-theme test that hovers a selected study view and checks the computed pair.

## Verification

Eight tests passed serially under Node 22.24.0 in `tests/unit/looseleaf.test.ts` and `tests/unit/prisma_svg.test.ts`. The Calc backing in `src/styles/looseleaf_suites.css:398–403` matches the solid paper used for the tint calculations. `src/office_impress.ts:475–477` retains full titles and duration, with selected styling for paper and other themes in `src/styles/looseleaf_suites.css:504–522`. PRISMA now sizes the box from the same spacing used for text in `src/office_prisma_svg.ts:73–77`.

I inspected the supplied `paper124v` Note, DB, Study, Writer, Calc, Slides and Prisma captures plus `pp126-split.png`. Calc and Slides captures predate their fixes. The hover finding comes from the CSS cascade and measured palette values. I did not launch a browser or run a production build.
