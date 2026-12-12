# Scholar independent review · Theme transitions 152

| Category | /10 | Assessment |
| --- | ---: | --- |
| A Correctness | 9.8 | The controls implicated by the night profile now switch foreground and background together. |
| B Parity | 9.8 | Preserves palette choice, live preview and workspace continuity per `docs/zotero/GAP_MATRIX.md:77,117`. |
| C Guardrails and security | 10.0 | No new permissions, external requests, dependencies or HTML changes. |
| D Data safety and sync | 10.0 | No changes to persistence, editor lifetimes, sync or undo. |
| E UX and accessibility | 9.8 | Removes low-contrast intermediate colors while retaining border, shadow and movement feedback. |
| F Code quality and tests | 9.7 | Focused CSS updates and two immediate contrast checks with exact palette IDs. |

**Pass.** No blockers, majors or minors remain in the reviewed diff against `55338be0`. Paths below start at `apps/desktop/`.

1. **Resolved — persistent tabs and buttons.** The transparent tab title inherits its color from the parent at `src/styles/qiqqa_classic.css:307–312`. The parent and close button no longer interpolate colors at lines 261–282 and 331–344. The generic small button and top pill keep border or movement feedback at lines 599–615 and 1957–1972. `src/styles/theme_skins.css:43–60,68–77,93–101` applies paired colors immediately to tabs and buttons, including primary actions and Unsplit. `src/styles/studio.css:387–400,1960–1977,2190,2277,2509,2868–2879` covers standard buttons, tabs, cards, tiles, ribbon controls and document rows.
2. **Resolved — injected tool styles.** `src/cpu_lab_styles.ts:173` replaces a transition on all properties with border and shadow changes. `src/knowledge_styles.ts:110`, `src/office_styles.ts:47` and `src/shelf3d_styles.ts:52,336` retain only border or transform transitions. The remaining background transitions found in the source are divider handles at `src/styles/qiqqa_classic.css:197–216,2137–2155` and `src/styles/studio.css:1457–1465`.
3. **Verified in code — dark return audit.** `e2e/guardrails.spec.ts:82–104` retains the LaTeX check, then verifies the Workbench ID, bevel skin and dark scheme before auditing the whole page again. The sampler at `e2e/fixtures.ts:69–80` still checks visible text with the same contrast thresholds. The night profile at `playwright.config.ts:12` exercises dark to light and back to dark. No extra delay or exemption was introduced.

**Verification boundary.** All 10 Node gallery tests passed after the final edits. The selected files passed `git diff --check`. Unit tests verify palette endpoints. The new browser check samples after each choice and does not record every frame. I ran no browser or build. This assessment makes no claim about the integration run.
