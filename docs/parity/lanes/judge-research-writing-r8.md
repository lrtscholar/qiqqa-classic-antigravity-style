# Project Writing independent review, round 8

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.4 |
| B Lane promises | 8.9 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 7.3 |
| E UX and accessibility | 9.0 |
| F Code quality and tests | 9.1 |

**Fail. Six blockers, three major findings and one minor finding.** All six categories must reach 9.5 with zero blockers. I compared `721737cd236874ed820aad0950d452d4e7b7faa4` against `51ef470`. Paths start at `apps/desktop/src/`. Below, `K` stands for Ye’s `ye2022stochastic`. The Reader fixture supplied van de Schoot’s page-two clip `> 0.5 mg/kg and a * b * c. Literal [@K].`

1. **Blocker. One blank line changes the cited paper.** `office_writer.ts:442–446,672–674`, `knowledge_obsidian_center.ts:313`, `knowledge_obsidian_wiring.ts:418–424`. Start a draft with Enter, paste the clip and send to an empty Writer. The saved text retained the leading newline, but the textarea dropped it. Appending “ X” erased the capture. DOCX dropped the measurement’s greater-than sign and cited Ye, including DOI `10.1145/3534678.3539081`. In a draft sent to Notes with the same leading newline, appending prose also let a later key rename rewrite a captured example. Assign each field’s exact saved value after creating the textarea, before tracking edits.

2. **Blocker. Clipboard Stack can overwrite the draft without Undo.** `main_clip_stack.ts:110–115`, `research_writing.ts:467–488,503–536`. Select all in a saved Studio draft, press Ctrl+Shift+V, choose Plain joined and press Enter. Ctrl+Z did nothing. Undo was hidden and reload kept only the replacement. Ctrl+Z also failed in Notes and in Writer with tracking off. Route picker edits through the undoable insertion path, recording the selected text, source ranges and caret.

3. **Blocker. Undo restores a quotation as original prose.** `writing_ranges.ts:115–126,423–431`, `research_writing.ts:473–475`. Replace the clip with 100 individual keystrokes, then use Ctrl+Z to restore the original. The draft matched exactly, but Preview linked Ye and the saved capture was gone. In a 121,375-character draft, replacing the final clip with “New result” and undoing ten times reproduced this. The capped history evicts originals even during undo. Keep source metadata in step with undo and redo, and require review when restoration cannot be verified.

4. **Blocker. Quick Word transfers a deleted attribution to new writing.** `writing_ranges.ts:93–104,342–356`. Send van de Schoot’s plain clip `A literal [@K].` to Quick Word. Select all and insert `Author [@K].` in one edit. The shared suffix retained van de Schoot’s ID. Quick Word showed zero sources and InCite refused to build a bibliography. Pass `block.captured` into selection handling and remove fully replaced captures before matching new references.

5. **Blocker. Renaming a key edits a direct quotation.** `research_renames.ts:58–74`, `writing_citations.ts:161–170`, `office_docx.ts:62–67`. Type `The instructions said “Use [@K] in a sample file.”` in Studio, then send copies to Notes and Writer. Writer exported a Ye reference. Renaming Ye rewrote the quotation in Studio while Notes and Writer preserved it. Apply the same quote exclusions to analysis, renaming and rendering, keeping citations outside quotes active.

6. **Blocker. The recovery download loses source protection.** `research_recovery.ts:69–73`, `research_writing.ts:664–667`. I simulated a project storage quota error during plain clip insertion and downloaded both Markdown copies. In a second tab, using the editor download preserved the measurement and example. The Unsaved research drafts download turned the measurement into a blockquote and linked Ye. Use `portableMarkdown(entry.patch.draft, entry.patch.draftCaptured)` in recovery too.

7. **Major. InCite corrupts command arguments.** `word_citation_plan.ts:46–51`, `word_citations.ts:58–87`. Copy `\texttt{K}`, `\cite{K}` and `{K}` from Writer to Quick Word. Reformat Document saved three formatted labels, including `\texttt(Ye et al., 2022) [@K]`. Exclude command arguments when matching standalone placeholders.

8. **Major. The binder moves the wrong section.** `office_writer.ts:672–705,725–730`, `office_writer_binder.ts:148–150,188–192`. Prepend an Overview heading above Methods, Results and Conclusions. Immediately click Move Results up. Methods moved above Overview. Refresh the outline on structural edits and verify the displayed section before moving or jumping.

9. **Major. A generated locator loses its page link.** `clip_stack_core.ts:785–805`, `writing_bindings.ts:75–83`, `research_writing.ts:84–93`, `research_writing_core.ts:216–231`. Paste a bulleted page-two Ye clip. For `[@K, p. 2]`, Preview’s source button lacked a page target and Notes received no link. Parse this emitted format consistently and preserve the file ID.

10. **Minor. A regression test races the save.** `../e2e/writing_provenance.spec.ts:184`. The first run threw while reading `removedBindings` from an absent change. Use `trackedChanges[0]?.removedBindings` inside the poll.

**Verification.** All 107 focused Node 22.24.0 tests passed. Fifteen distinct production Chrome regression cases passed including the rerun, covering all nine prior findings. I checked the results of independent editing probes against saved records, Preview and unzipped Writer DOCX XML. Serial disposable Mateo profiles used port 45759, offline routing and an in-memory clipboard. A separate 2,500-paragraph paste initially timed out. On retry the unsaved warning appeared and no project save was confirmed within 23 seconds. I could not isolate the cause and did not score it. No native runtime, OS clipboard, other personas, full suite or rebuild.
