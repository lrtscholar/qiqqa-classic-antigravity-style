# Looseleaf Knowledge and Office independent review, round 2

**Pass.** Zero blockers, zero major findings and one minor keyboard issue. Scope is the visual lane in `looseleaf-suites.md` through `5d25745cc10e7929a3a04adf9f93fff640fc85ef`, including `64147c4`. Paths are relative to `apps/desktop`.

| Category | Score | Evidence |
| --- | ---: | --- |
| A · Correctness | 9.7 | The selected view retains its marker and foreground on hover. The Calc backing matches the color scale tests in `src/styles/looseleaf_suites.css:401–406`. |
| B · Visual and behavioral parity | 9.6 | Notes, databases, decks and Office share a desk and paper toolbar. Pad, ruled draft and preview surfaces stay distinct. Slides preserve the active title and duration in `src/office_impress.ts:475–477`. |
| C · Guardrails and security | 9.9 | `src/office_styles.ts:5` mounts with the CSP-compatible helper. Both suite headers use safe HTML. No new dependency, remote request or storage key. |
| D · Data safety and sync | 9.8 | Knowledge still awaits persistence before repainting in `src/knowledge_productivity_suites.ts:471–478`. Presentation changes leave document, deck, sheet and sync formats intact. |
| E · UX and accessibility | 9.5 | Primary suite switches restore focus. The hover defect has cleared across all 24 palettes. Inner switches have one focus gap below. |
| F · Code quality and tests | 9.6 | The hover regression checks computed foreground and background before running the audit in `e2e/looseleaf_suites.spec.ts:26–36`. All 12 changed suite and Brainstorm TypeScript files stay below 1,000 lines. |

## Findings

1. **Minor · Inner view buttons lose keyboard focus after activation.** `src/knowledge_anki_study.ts:111–116` and `src/knowledge_notion_wiring.ts:59–64` call the full redraw in `src/knowledge_productivity_suites.ts:415–422,513–515`. It replaces the focused button. The focus restoration at lines 476–478 covers the top-level suite switch only. Before a successful redraw, remember whether the initiating button still owns focus. If it does, focus the replacement pressed view button within the current suite unless the destination already focused a field. Cover Enter on Browse and Kanban in the existing keyboard test. This predates the visual lane.

## Verification

I ran eight tests in `tests/unit/looseleaf.test.ts` and `tests/unit/prisma_svg.test.ts` serially on Node 22.24.0. All passed. A separate PostCSS and palette probe verified all seven view selectors. At `src/styles/looseleaf_suites.css:86–108`, the selected hover rule has specificity (0,6,0), above primary hover (0,5,0). It keeps the swipe with its ink. Across 24 palettes including eight dark ones, selected ink on the highlight measured at least **7.48:1** and action ink on the action color at least **4.60:1**. The old pairing would fail 22 palettes.

I inspected the supplied Anki, Calc and Slides captures. The integration log `int130apw.log` records passing suite checks for Samira and Mateo, plus two separate Classic Library failures. I did not launch a browser, run a build or verify the full CI matrix.
