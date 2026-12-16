# Project Writing independent review, round 7

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.2 |
| B Lane promises | 8.8 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 7.2 |
| E UX and accessibility | 9.0 |
| F Code quality and tests | 9.2 |

**Fail. Eight blockers and one major finding.** Every category must reach 9.5 with zero blockers. I compared `9d5cb04` against `58e3b46`, including `b8f7acc`. Paths start at `apps/desktop/src/`. In the key-reuse probes I changed Ye’s `ye2022stochastic` to `Changed2025` and assigned the former key to van de Schoot.

1. **Blocker. Rapid key reuse silently changes the cited paper.** `research_bus.ts:169–184,197–208`, `research_renames.ts:23–33`. Two inspector changes in 223 ms fell inside one 350 ms interval. Sync logged both for Library only. Studio, Writer, Notes and Quick Word kept Ye’s former key. Writer DOCX cited van de Schoot. Waiting for each sync preserved Ye in all four. Track committed changes by document ID and apply verified replacements together. Flag unresolved ownership before formatting.

2. **Blocker. A stale confirmation sends the wrong citation.** `main_research.ts:100–108,135–144`, `office_clip_target.ts:25–34`. I opened Append to Writer, completed both renames separately in another tab, then confirmed. The saved draft had the new key. Writer accepted the old one and the other tab exported van de Schoot. Recheck the source revision and citation identities alongside the destination under the write lock. Require fresh confirmation after a change.

3. **Blocker. Reject restores a reassigned citation.** `office_writer_track.ts:109–142,224–235`, `research_bus_core.ts:330–344`. I deleted Ye’s citation with tracking on, completed both renames, then rejected the deletion. DOCX cited van de Schoot. Retain the document IDs of deleted authored citations and verify them on restoration. Preserve literal spans.

4. **Blocker. Editing a literature note breaks its header link.** `knowledge_clip_targets.ts:78–83`, `literature_source.ts:55–60,79–92`, `note_sources.ts:66–73`. I prepended a personal summary to a single-paper Obsidian clip before renaming. The attribution still opened Ye. The header and its outgoing PDF action opened van de Schoot. Bind generated headers to library and document IDs even when a refresh needs review.

5. **Blocker. A draft page link opens a different PDF.** `research_writing_core.ts:238–244,265–274`, `research_writing.ts:82–89,641–650`. Reader → Evidence retained PDF A’s ID. Inserting the item produced only `[@test] (p. 1)`. Notes lacked a link even before promotion. After promoting PDF B and reloading, Evidence correctly warned but Preview opened B. Persist the locator’s file ID through insertion and handoff. Validate it before navigation.

6. **Blocker. Moving a section erases a reference.** `office_writer_binder.ts:57–66,142–146`, `office_writer.ts:621–625,664–671`, `writing_ranges.ts:181–205`. Moving Findings above Methods extended one Reader clip across both sections. DOCX lost the authored Ye reference and Quick Word treated Methods as a paragraph. Move exact section slices with their ranges and rebase pending edits.

7. **Blocker. Replacement prose inherits a deleted quotation’s source.** `writing_ranges.ts:94–104,188–204`, `research_writing.ts:450–453,625–628`. Selecting a whole plain clip from van de Schoot and inserting a new sentence citing Ye attributed the sentence to van de Schoot, page 2, in Studio and Notes. Preview suppressed Ye. Remove fully replaced captures and preserve only surviving fragments.

8. **Blocker. Writer reinterprets imported measurements.** `office_docx.ts:201–215,315–336`, `office_writer.ts:340–360`. I exported a captured passage, imported that DOCX back into Writer and exported again. The imported copy lost the leading `>` from `> 0.5 mg/kg` and converted a literal example key into a Ye reference. Treat imported text as literal by default and offer explicit citation matching.

9. **Major. Word comments attach to the first matching phrase.** `office_writer.ts:50–53,858–864`, `office_docx.ts:232–253`. I selected the second “repeat” in Results. Word XML anchored the comment to Methods. Store and rebase the selected range. Report ambiguity if it no longer matches.

**Verification.** All 217 focused Node 22.24.0 tests and 52 serial production Chrome cases passed, including round 6 browser regressions. Of ten independent Chrome probes, one control passed and nine exposed the findings above. I inspected saved records, unzipped DOCX XML and two synthetic PDFs on port 45718 using disposable Mateo profiles. I reviewed native citation handling in code only. No native runtime, full suite, other personas or build.
