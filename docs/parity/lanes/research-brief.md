# Project brief and decision review

Branch `codex/research-brief`, integrated in `codex/research-studio`. Independent review required before sign-off.

A researcher can now turn a collection of readings into one reviewable argument. In **Research Studio → Brief** choose **Edit brief** and switch between a research question and a management decision. Only the prompts change. The same five responses stay available. The decision prompts ask about stakeholders, alternatives, rationale, uncertainty and what to test next. The research prompts connect scope, competing explanations, interpretation, limitations and next steps. The user supplies every conclusion.

The design draws on [CEBMa’s guidelines for critically appraised topics](https://cebma.org/assets/Uploads/CEBMa-CAT-Guidelines-vs-2-v2.0.pdf#page=5) for the decision context and [Oregon’s guide to synthesizing literature](https://researchguides.uoregon.edu/litreview/synthesize) for comparing accounts across sources. Folio does not apply a quality grade to evidence or weight studies by their number of mentions.

| Experience | Implementation | Evidence |
|---|---|---|
| Fill in sections, switch prompts, send a next step to Home | `research_brief.ts`, `research_project.ts` | Existing projects open without migration. Scoped saves retain unrelated edits. |
| Link entries to individual sections, including opposing views | `research_brief_links.ts`, `research_project.ts` | Search, paging, selected-only view, source labels, edit entry, warning for deleted links. A new link fails if another window revised the passage. |
| Audit the project and open a follow-up | `research_brief_core.ts`, `research_brief.ts`, `research_map.ts`, `research_evidence.ts` | Filter unchecked entries, available papers without evidence, missing sources, unassigned notes, claims citing a single source and claims with conflicting roles. Follow a claim into its map. |
| Prepare a portable brief or save it to the local vault | `research_brief_core.ts`, `bundle_archive.ts`, `research_brief.ts` | The preview is the exact Markdown or CSL-JSON used for copy and download. Save to Notes uses Markdown. Included sections, evidence detail, references, local links and article URLs are explicit choices. |
| Reach the brief from the workspace, overview or command palette | `research_studio.ts`, `research_dashboard.ts`, `main_palette.ts`, `styles/research_brief.css`, `boot.ts`, `vite.config.ts` | Uses existing shell, CSP-safe templates, responsive controls and studio navigation. |

## Reading the indicators

- Paper coverage counts available project records with one or more entries. Independent sources, checked entries, recall ratings and word counts have different units. The checks and recall ratings are the researcher's own judgments. Statements of disagreement reflect manually assigned roles. Multiple entries can refer to the same paper.
- Linked entries follow the saved evidence by identity. A revised entry can change the next export. A previously exported note or file is a snapshot. A missing source is labeled, and a deleted entry can be unlinked.
- A brief always includes its title, research question when present and written sections. The default adds claims, roles and source locations. Verbatim passages, interpretations, drafts, ideas, recall totals, private navigation links and article URL fields are optional. Review manually entered content and bibliographic fields before sharing. A CSL-JSON sidecar uses the same source labels and skips sample or missing records. No style files are included.
- The brief stays inside the existing library and project data. No network calls, new dependencies, models or external accounts are required.

## Checks

- `tests/unit/research_brief.test.ts` covers the projection, stale and missing links, evidence scopes, record identity, literal Markdown, omission of private fields, validity and sample records.
- `e2e/research_brief.spec.ts` exercises both prompt sets, creation of a Home task, claim navigation, an imported record, downloaded file contents, the Notes handoff and concurrent edits. The shared fixture checks accessibility and page errors. These are browser tests. Native save dialogs are outside their scope.

## Round 1 changes

- Protect dirty responses and link selections on backdrop, close and Escape. A labeled discard control dismisses edits deliberately. Restore the originating section control after a save. Layout previews remain cancelable.
- A revised source, passage or location clears the source check. A fresh confirmation applies only to the revised entry. Conflicted link choices can load the latest project, show changed passages and keep unrelated selections.
- Bibliographies use the same record and supplementary library fields as the library editor. An explicit book imprint takes precedence over the older extra field. Omit private fields. Render escaped scientific prose and source labels exactly once in Notes.
- The production build, 156 targeted Node checks and 32 production Chrome cases passed. Browser coverage includes the complete two-window recovery, editing a checked note, selected export, Notes rendering and supported focus return in Mateo and Arthur. See `judge-research-brief-r1.md` for the issues that prompted this revision.

## Round 2 changes

- Export starts with the active saved project, even if the Review pane predates another window's edits. A relevant change clears the preview, blocks every output action, and offers the latest review. A second check under the project lock protects delayed storage events, pending preview changes and detached windows. No other project is silently substituted.
- Repeated equality operators in passages and titles survive copying to Notes, including linked titles. An isolated equality sign in statistics remains readable in plain Markdown.
- The production build, 173 targeted Node tests and 16 Chromium cases passed in the novice and low-vision profiles. Added cases cover withdrawal of a check before opening Export, removal during preview, and all three outputs with a suppressed storage event. See `judge-research-brief-r2.md`.

## Round 3 repairs

- Project reads now distinguish a new inbox from an unavailable, malformed or removed saved project. A failed read blocks saving or exporting fallback content and preserves the original bytes. A valid peer edit is still picked up when opening Export.
- Export verifies linked metadata at preview time and immediately before a copy, download or handoff to Notes. Browser checks reread just those rows in a read-only IndexedDB transaction. Changes, deletions and restores invalidate the preview even when a suspended tab missed notifications. Review latest version reloads the browser sources.
- Changed `research_project.ts`, `research_brief*.ts`, `browser_library*.ts`, `main_research.ts` and `research_shared.ts`. In `research_brief.spec.ts` the new disposable-storage probes cover denied reads, a removed inbox, source edits and a permanent deletion, all with notification delivery disabled where relevant.
- Production build, 164 targeted Node 22 checks and 20 Chrome cases (Mateo and Arthur) passed. Desktop checks compare the active in-memory catalog. Reading an independent external modification to a live native SQLite database was not exercised. Independent round 4 pending.
