# Looseleaf paper across Folio Studio

Visual baseline for the desktop and browser editions after `b6aeebf`. The work lives on `codex/research-paper` and is integrated on `codex/research-studio`.

## Design decisions

I used Kevin Ngo’s [Paper](https://kevintngo.github.io/looseleaf/#/foundations/paper), [Color](https://kevintngo.github.io/looseleaf/#/foundations/color), [Density](https://kevintngo.github.io/looseleaf/#/foundations/density), [dashboard](https://kevintngo.github.io/looseleaf/#/blocks/dashboard-01) and [notes](https://kevintngo.github.io/looseleaf/#/blocks/notes-app) examples as visual references. The implementation uses local styles, original artwork, existing type choices and existing icons. No new dependency or external request.

- The default Sage and Cream desk shows woven sage between the sheets. A main sheet carries the task, a pale yellow pad carries the index or supporting material and a small slip carries a separate selection or prompt. Use paper shadows to show position, and keep dense controls flat.
- Warm ink is the default for reading, with a blue pen for links, a marker swipe for the current choice, and a stronger marker for primary actions. Selected and hovered states retain an explicit text color. Use a name and a focus or selection indicator alongside color.
- In Themes, choose a Looseleaf palette, then set the paper pattern, pen weight and hand-cut corners. Compact density removes the clips and tape. Contrast and print settings remove decorative textures. Classic Qiqqa Blue and the optional three-pane Library remain independent choices.
- Keep source pages, images, authored colors, slides, ink, citation formatting and plotted data intact. Give the surrounding controls the same paper treatment. A document should still look like the original when opened beside the Library.

## Coverage and files

Paths below are relative to `apps/desktop`. The style modules are in `src/styles`.

| Area | Implementation | What to check |
| --- | --- | --- |
| Shared foundations | `looseleaf_paper.css`, `paper/`, `src/theme_appearance.ts`, `src/theme_gallery.ts` | Check all curated palettes and a custom palette. Switch to Classic and back. Reload after changing density and pen. |
| Shell and Home | `looseleaf_shell.css`, `src/qiqqa_dock_layout.ts`, `src/qiqqa_start.ts`, `src/qiqqa_start_hub_cards.ts` | Keep F1 and keyboard access to open tabs, navigation and menus, including a narrow window. |
| Appearance, dialogs and search | `looseleaf_settings.css`, `looseleaf_overlays.css`, `src/quick_appearance_drawer.ts`, `src/qiqqa_configuration.ts`, `src/command_palette.ts`, `src/ui_modal.ts` | Shift+F1, reopen a collapsed setting, navigate by keyboard, verify a modal with disabled controls and return focus after a redraw. |
| Feature guide | `feature_guide.css`, `src/feature_atlas.ts`, `src/main_feature_atlas.ts`, `vite.config.ts` | Search by goal, switch sections, clear a filter, and open the requested tool. |
| Library, Reader and Stack | `looseleaf_library.css`, `looseleaf_reading.css`, `src/main_paper_selection.ts` | Check visible records, multi-selection, reading controls, citation previews and clip destinations. See [Library](looseleaf-library.md) and [Clipboard](clipboard-office.md). |
| Research Studio, Focus, Word | `looseleaf_studio.css`, `src/research_evidence.ts`, `src/research_recovery.ts` | Check timer in an expanded studio, night warnings, large type in a picker, draft recovery and mixed layouts. See [Studio](looseleaf-studio.md). |
| Notes, databases, learning, Office | `looseleaf_suites.css`, `src/knowledge_styles.ts`, `src/office_styles.ts` | Keep content distinct from the desk. Hover the selected Study view in a dark palette. See [suites](looseleaf-suites.md). |
| Tools and split views | `looseleaf_tools.css`, `src/split_workspace.ts`, `src/shelf3d_and_galaxy.ts`, `src/qiqqa_brainstorm.ts` | Check Journal Radar, Discovery, Submission Desk, copilot, Review, Ink, publishing, Shelf, Galaxy and split workspaces. |
| Expedition | `looseleaf_expedition.css`, `src/qiqqa_expedition_core.ts`, `src/qiqqa_reader_expedition.ts` | Follow theme membership into papers by ID. Opening the tab must never persist tags. Refresh and Apply and refresh explicitly run the desktop engine. The engine processes up to 1,000 papers. See [Expedition](looseleaf-expedition.md). |
| Manual and Discourse | `looseleaf_reference.css`, `src/synthetic_pdf.ts`, `src/discourse_ledger.ts` | Filter the manual and recover an empty result. In Discourse, choose the paper, relationship and locator before linking a literal quote. Check a second unfinished quote and reopen a saved reference. |

## Verification record

- On `3ac0402`, TypeScript, the production frontend, 55 shipped package licenses, and 1,494 serial Node tests passed locally. Eighteen production Chrome cases passed across Mateo and Samira, including theme persistence, keyboard navigation, the manual and evidence ledger, Classic batch editing and a linter lookup in the optional Library.
- The previous integrated Chrome run on `de9674d` passed all fourteen Library cases in the optional layout. The Classic test hit a transient success notification which a subsequent synchronization notice replaced. The new assertion verifies the affected row, stage and tags, plus an unchanged second paper.
- A local Windows x64 test of the first paper build opened Research Studio from Home. Selecting the 2022 bar showed both matching sample papers and the filter control. It used a dedicated test profile. Browser tests use separate local data and simulated native responses.
- Later changes include `2c06646` for read-only Expedition navigation, `cd74b57` for initial and restored dialog focus, and `8191ede` for the paper actually visible to commands. These changes need their own results. The [suites review](judge-looseleaf-suites-r2.md) passed. Keep the overall review open until every lane and the integrated head have been checked.

Run `npm run build`, then `npx playwright test e2e/looseleaf.spec.ts e2e/looseleaf_suites.spec.ts e2e/looseleaf_reference.spec.ts e2e/looseleaf_expedition.spec.ts --project=mateo-novice`. For keyboard, dark and enlarged layouts include Samira and Arthur. The longer ten-persona suite runs on GitHub CI. Results above apply to their listed revisions only.

## Final interaction checks

[Second review](judge-looseleaf-merge-r2.md) passed at `967d2c8`. It identified two additional interactions to check.

- In Themes, hover a card and press Escape before the preview starts. Returning to the workspace must leave the saved paper visible. A filtered or detached card cannot start a delayed preview.
- In Discourse, start a second quote, then promote a different PDF in Library. The quote, relationship and location must survive, with the paper waiting for confirmation. New links record the PDF's identity. Until that file is primary again, the old passage is unlinked in Discourse and literal in Word. Existing links without file information keep their document-level behavior.
- These changes cover `theme_picker.ts`, `discourse_ledger.ts` and `main_workspace.ts`. Regression cases live in `looseleaf.spec.ts`, `browser_primary.spec.ts` and `research_writing_origins.test.ts`. The production build and 51 focused Node tests passed locally.
