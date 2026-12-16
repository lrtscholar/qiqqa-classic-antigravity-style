# Research Brief independent review, round 2

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.0 |
| B Lane promises | 9.2 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 9.0 |
| E UX and accessibility | 9.5 |
| F Code quality and tests | 9.4 |

**Fail. Zero blockers, one major finding and one minor finding.** I reviewed the Project Brief lane at `efd4a14` against the lane ledger and round 1 report, with `58e3b46` as the baseline. Paths below start in `apps/desktop/src/`.

1. **Major. A new checked-only export can include evidence withdrawn in another window.** `research_brief.ts:353–355,404–409,295–325,337–349`, `research_brief_core.ts:101–106`. A stayed on Review while B corrected a checked, linked reading note and saved. I confirmed A’s storage showed the new text and `checked: false`. Only then did A open Export and select checked entries. It still reported “1 entry marked as checked” and included the old passage and private interpretation. In a second test B removed the linked entry while A had the linked preview open. A’s downloaded Markdown still contained the deleted material, byte-for-byte as previewed, without warning. The view computes its project once when Brief mounts. Export reuses it for every filter and action. Load the latest saved version of the same library and project when opening Export. Before copy, download or Notes, detect a changed or unavailable project and require review of a fresh preview, preserving the requested scope. Test withdrawal before opening Export and deletion after preview.

2. **Minor. Notes hides equality operators in scientific text.** `research_brief_core.ts:69–74`, `knowledge_markdown.ts:65–69,127–131`. Saving “Select when arm == 1 and visit == 2” put the exact preview in the vault. The rendered note displayed “Select when arm 1 and visit 2” and highlighted the intervening words. Brief escapes a leading equals sign but leaves paired operators in prose for the Notes highlighter. Escape equals signs in generated literal text, including source titles. Assert both the stored preview and visible sentence while retaining intentional highlighting in ordinary Notes.

## Round 1 verification

- The dirty-form guard and explicit discard worked on backdrop, Escape and close. A conflicting save retained all five fields after several prompt switches. A simulated quota error preserved the prompt mode and next step through a successful retry. Section and link saves restored focus (`research_dialogs.ts:46–86,113–129`, `research_studio.ts:174–182`).
- Editing the passage or location revoked the check. The revised entry required a fresh check before appearing in the same window’s checked-only export. Reloading a conflicted picker flagged the revision, preserved independent additions across two pages and respected deliberate removals (`research_project.ts:278–315`, `research_brief_links.ts:53–62,91–106`).
- CSL used supplementary fields and honored an explicit imprint. Imported records, legacy book fields, private metadata omissions, source labels, escaped entities and library-scoped links passed the tested cases (`research_brief.ts:311–319`, `research_brief_core.ts:185–200`, `csl_item.ts:460–471,505–513`).

**Checks run.** All 24 targeted Node tests passed across Brief, bundle archive, CSL and knowledge Markdown. I also directly checked a native CSL book with competing extras. All six existing Brief production Chrome cases passed at 1024×576 in high contrast, including the fixture’s accessibility checks. Of six additional isolated Chrome probes at 1366×768, three passed and three reproduced the two findings above. The additional probes recorded no page errors or external requests. I used disposable browser profiles and the supplied preview. I did not build, run full suites, exercise the system clipboard or test native dialogs.
