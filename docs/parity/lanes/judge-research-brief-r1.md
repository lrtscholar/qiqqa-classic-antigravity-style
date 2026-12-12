# Research Brief independent review, round 1

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.5 |
| B Lane promises | 9.0 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 8.0 |
| E UX and accessibility | 8.7 |
| F Code quality and tests | 9.1 |

**Fail. One blocker, three major findings and two minor findings.** I compared `4fcae91` with `58e3b46` against the Research Brief ledger. Paths below start in `apps/desktop/src/`.

1. **Blocker. One stray click discards unsaved responses.** `research_brief.ts:31–63`, `research_dialogs.ts:36–49,100–105`, `ui_modal.ts:43–47,74–89`. After replacing the context with “Unsaved draft”, I clicked the backdrop once. The editor closed without warning. Reopening restored only “Review”. The dirty flag guards window unload, while modal dismissal checks only whether a save is in progress. Protect dirty brief and link forms on backdrop, Escape and close. Offer an explicit discard action or restore a recoverable copy scoped to the project.

2. **Major. Replacement evidence inherits verification.** `research_dialogs.ts:284–285,315–325`, `research_project.ts:303–312`, `research_brief_core.ts:101–103,123–125`. I opened a linked, checked reading note from Brief and replaced its entire passage. The checked box stayed selected. Saving put “Totally different evidence” in the checked-only export as verified. Clear the old check when source material or location changes and let the researcher explicitly recheck the revision before saving. Test both the indicator and the export.

3. **Major. The conflict recovery instruction reopens stale evidence.** `research_brief_links.ts:37–51,117–123`, `research_brief.ts:383–384`, `research_studio.ts:139–147,174`. A second tab edited the passage I selected. The first tab correctly rejected Save links and retained my selection. Following its advice to reopen the picker showed “Evidence text 0” again, although storage held “Corrected in another tab”. The picker reuses the mounted project. Offer a reload action that rereads that project, shows changed passages and requires fresh confirmation. Extend the two-tab test through successful recovery.

4. **Major. The CSL sidecar misclassifies records with separate bibliographic fields.** `research_brief.ts:311–314`, `research_brief_core.ts:184–196`, `csl_item.ts:460–471,509–513`. In a direct comparison, a record without stored CSL resolved as a book with volume, issue, pages and publisher when given its library extras. Brief emitted an article-journal missing all four fields. Pass the existing `options.getExtra(doc)` into `itemOf` before the portable field filter. Cover both legacy books and native CSL in tests, keeping comments private.

5. **Minor. Notes shows encoding artifacts in scientific prose.** `research_brief_core.ts:68–74`, `knowledge_markdown.ts:54–61,113–115`. The vault stored the exact preview, but Notes displayed `A &amp; B (p &lt; 0.05) \#1` for `A & B (p < 0.05) #1`. Render the generated Markdown escapes and entities once as literal text. Test visible prose alongside the saved bytes and scoped links.

6. **Minor. Save loses keyboard position.** `research_brief.ts:60–63`, `research_brief_links.ts:123`, `research_studio.ts:174,195,305–308`. After saving an edit to the last section, focus landed on the document body and Tab returned to the project selector. Restore focus to the corresponding control after the new section mounts.

**Verification.** Ten targeted unit checks passed across Brief, bundle citations and provenance. Isolated production Chrome probes covered decision prompts, Home tasks, claim navigation, missing and sample records, link paging, deleted links, scoped Notes navigation and unrelated concurrent saves. Markdown and CSL-JSON downloads matched their previews for an imported book. Accessibility audits returned no reported violations in the tested views at 1366, 1024 and 385 pixels. No page errors or external requests occurred. I did not build, test native dialogs or run full suites.
