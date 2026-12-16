# Research Studio integration

This lane is in development on `codex/research-studio` against `release/v2.0`. It includes the reviewed catalog and citation work from PR 50. Keep the PR in draft until all independent reviews and CI pass.

## What to try

For vocabulary, procedures, cross-field comparisons and a project notebook, open [Across disciplines](research-discovery.md).

Open Home with F1, choose **Research Studio**, and create a project with the plus button. Classic Home stays the default. Ctrl+K can open the studio, atlas, draft or focus session directly. Customize controls the start page, dashboard arrangement, accent and visible cards.

| Workflow | Where the implementation lives | Status |
| --- | --- | --- |
| Project switching, editing, archiving, cross-window write checks and unsaved draft recovery | `research_project.ts`, `research_store_lock.ts`, `research_recovery.ts`, `research_studio.ts` | Integrated, under review |
| Expand the workspace, switch between sidebar and top navigation, choose text size, card order, compact spacing or one of five color schemes | `research_studio.ts`, `research_dialogs.ts`, `styles/research*.css` | Live preview, Cancel restores previous settings |
| Start with a tag, title word, author or project claim. Select a related label, inspect the shared papers and carry selected sources to a new idea | `research_topics_core.ts`, `research_topics.ts`, `research_atlas.ts`, `styles/research_topics.css` | Accessible diagram, table and Calc export, under review |
| Overview, next reading, task list, shortcuts and charts | `research_dashboard.ts`, `research_charts.ts`, `main_research.ts` | Integrated, under review |
| Filter a publication year or stage and drill into catalog or project records | `research_atlas*.ts`, `research_flow.ts` | Integrated, under review |
| Compare passages by claim, classify supporting or challenging evidence, keep reading notes separate, use a linked source in a flashcard | `research_shared.ts`, `research_dialogs.ts`, `research_evidence.ts`, `research_map*.ts` | Integrated, under review |
| Generate questions from saved material, set up a test, make a Home task or add the idea to a draft | `research_ideas.ts` | Integrated, under review |
| Recall before revealing evidence, self-rate, retry missed items | `research_practice.ts`, `research_recall.ts` | Integrated, under review |
| Browser library isolation, archive preview, complete desktop catalogs and first-open chapter jumps | `browser_catalog.ts`, `browser_library*.ts`, `bundle_*.ts`, `main_bundles.ts`, `main_tab_reader.ts` | Integrated, under review |
| Timer, original local Web Audio music and weekly time chart | [Focus](research-focus.md) | See lane review |
| Search, inspect and compare papers | [Papers](research-papers.md) | See lane review |
| Plan, draft, revise and send to Notes or Writer | [Writing](research-writing.md) | See lane review |

## Design sources

The implementation is clean-room TypeScript, CSS and inline SVG. No chart service, telemetry, new dependency, model download or externally hosted asset is required.

- A selected paper can lead to other local reading. [ResearchRabbit's seed-paper workflow](https://learn.researchrabbit.ai/en/articles/18423285-how-to-start-a-search-in-researchrabbit-adding-seeds) informed this path.
- Keep an extract distinct from a researcher's interpretation, allow checking the original and retain a source link. See [Elicit's review workflow](https://support.elicit.com/en/articles/14759154-systematic-reviews-in-elicit) and [Zotero's reader behavior](https://www.zotero.org/support/pdf_reader).
- [Campbell guidance on evidence maps](https://onlinelibrary.wiley.com/doi/10.1002/cl2.1125) informed the inspectable grid. Each cell here relates passages to one paper and a user-defined claim. [Cochrane's guidance on synthesis and visual reporting](https://training.cochrane.org/handbook/current/chapter-12) motivates surfacing the table and avoiding a voting score. The map is a personal organizing aid. Formal synthesis belongs in Review Lab.
- The [VOSviewer manual](https://www.vosviewer.com/documentation/Manual_VOSviewer_1.6.6.pdf#page=26) distinguishes co-occurrence from citation links. The [ResearchRabbit map guide](https://learn.researchrabbit.ai/en/articles/17309356-how-to-read-the-citation-map-in-researchrabbit) and [Litmaps visualization guide](https://docs.litmaps.com/en/articles/9181490-use-and-edit-litmaps-visualization) informed navigation. This local design indexes only the selected collection, with one count per distinct paper, an optional minimum, and overlap as the shared count divided by the union. A position has no statistical meaning. The link table and keyboard controls give access to the same papers. Names are labels and have no identity guarantee.
- The idea prompts ask about assumptions, boundary conditions, competing explanations and tests. See [Alvesson and Sandberg on problematization](https://journals.aom.org/doi/10.5465/amr.2009.0188). Writing supports [reverse outlining](https://writing.wisc.edu/handbook/processandstructure/reverseoutlines/). Practice asks for an answer before showing the source, informed by [retrieval practice research](https://journals.sagepub.com/doi/10.1111/j.1467-9280.2006.01693.x).

## Verification and scope

- The pure tests cover project conflicts and validation, storage failures, safe citation changes, formula-safe exports, practice ordering, archive isolation, a sparse 10,000-claim map and counts over 20 ordered dimension pairs for 10,000 records. See `tests/unit/research_{studio,atlas,map}.test.ts`.
- Browser checks exercise an actual project from initial setup to a saved draft, claim map and retrieval, conflicting windows, quota failures and two-library edits. See `e2e/research_{studio,catalog,library,papers,writing}.spec.ts`, `e2e/browser_library_tabs.spec.ts` and `e2e/focus.spec.ts`. The native catalog, EPUB and bundle fixtures simulate the Tauri bridge. They do not verify an installed WebView.
- A saved source check and each recall rating are researcher judgments. Counts derive from the visible library or project. Sample documents remain identified. Shared bundles omit local PDF bytes, passwords and unrelated document details. The browser can import reference details and text annotations in a separate catalog. The desktop preview is read-only and can export matching CSL-JSON.
- Save conflicts retain the pending draft in that window and offer a download or a separate project. Losing the process before recovery may lose pending edits. This is local protection, not a distributed text merge.

## Windows and recovery checks, 2026-12-12

- A hidden Windows WebView2 test with a disposable profile and a generated two-page PDF hung in the synchronous window command. The [Tauri builder guidance](https://docs.rs/tauri/latest/tauri/webview/struct.WebviewWindowBuilder.html#method.new) describes that Windows condition. Both commands now run asynchronously. With the Studio frontend at `1396f65` and the window changes in `f6c0519`, the isolated desktop shell ingested the file and opened both a portal and a workspace pane at page two. Verified text, canvas, previous/next controls, zoom and dark mode. Three negative portal checks refused a stale file, another library and a page past the end. No external resources or script errors were observed. This test used a temporary build with hidden windows and an ephemeral connector port, separate from the signed installer path.
- The restore controls share a busy state. Tests delay the desktop read, try Escape, verify Cancel stays disabled and check that a refused read restores keyboard focus. Silent storage failures keep clipboard retries, a capture pause and an unsaved Markdown draft. Verified in Chrome with Mateo and Arthur. The first multiline retry assertion used ordinary prose, which normalizes line breaks by design. The regression now exercises the whitespace-preserving equation path.
- Rust formatting, Clippy, all 466 workspace tests and the license gate passed on Windows. The Studio frontend passed 1,332 serial unit tests before the additional write-verification tests, then 46 targeted storage tests. The full persona matrix and independent reviews remain required.
