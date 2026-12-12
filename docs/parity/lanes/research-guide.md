# Research Studio project guide

Branch `codex/research-guide` into `codex/research-studio`. Implementation under review.

| Area | Status and files |
| --- | --- |
| Entry and wayfinding | `main_palette.ts` and `main_research.ts` open the same guide as the Studio toolbar. The classic Home and F1 shortcuts keep their behavior. The guide remembers the last goal only for the current project in this window. |
| Six goals | `research_guide_core.ts` and `research_guide.ts` use real reading, evidence, recall, writing and brief counts. No completion grade, auto-import, autoplay, remote request or required step order. An empty library offers import. Missing sources and sample papers are identified. |
| Direct actions | `research_studio.ts`, `research_dashboard.ts`, `research_shared.ts`, `research_evidence.ts` and `research_brief.ts` lead to individual papers, topic intersections, the claim map, exact lists of unchecked or unassigned entries, decisions, exports and more. A stale step cannot silently switch projects. Decision prompts are a preview until saved. |
| Readability | `research_dialogs.ts`, `styles/research_guide.css` and `styles/research_studio.css` match dialog headers to the Studio palette. Labels, tab order and focus return use the existing modal. Each step has a button and a text description. Goal selection is exposed with `aria-pressed`. |

## Design research

The [GOV.UK task list](https://design-system.service.gov.uk/components/task-list/) informed the free choice of order and visible progress beside an action. The [CEBMa checklist for applying evidence](https://cebma.org/assets/Uploads/Checklist-APPLY.pdf#page=1) informed connections between context, alternative choices and the decision brief. These are design references. No external code, fonts or form contents are included.

## Local checks

- Production TypeScript and Vite build. 29 Node tests covering guide routes, project and brief behavior, and dependency layers.
- Six production Chromium cases in `e2e/research_guide.spec.ts` across Mateo and Arthur. Keyboard opening, changing goals, Escape and focus return, cancelling a decision and previewing export leave saved state alone. The dashboard replaces a remembered map with pending checks and keeps the filter after verification. A second window cannot redirect an old step to its new project.
- Checked the guide in isolation at 375, 512, 760 and 1,040 CSS pixels with large text and Deep Ocean. No horizontal overflow. On narrow screens the numbered list scrolls inside the dialog.
- The guide's counts reflect a saved project. No scientific judgment or quality assessment is inferred from those counts.
