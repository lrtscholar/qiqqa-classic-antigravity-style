# Quick Word independent review, round 1

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 7.6 |
| B Parity with lane promises | 8.4 |
| C Guardrails and security | 8.2 |
| D Data safety and sync | 6.9 |
| E UX and accessibility | 8.9 |
| F Code quality and tests | 8.6 |

**Fail. Six blockers and four major findings.** Every category must reach 9.5 with zero blockers. I reviewed `9d5cb04` against `58e3b46`, including `1a50980`. TypeScript paths start at `apps/desktop/src/`. Rust findings are from code inspection.

1. **Blocker. Deleting one of two identical markers switches their origins.** `office_word_pane.ts:426–452`, `writing_ranges.ts:47–72,129–135,241–269`. I opened an unmatched DOCX containing `[@ye2022stochastic]`, inserted the same paper before it, then selected the first marker and following space and pressed Backspace. The imported example inherited the deleted marker’s ID and exported as [1]. Reversing the order and deleting the literal suppressed the surviving citation. Register `watchWritingInput` and apply the actual selection edit to both captured and generated ranges.

2. **Blocker. Undo loses citation identity.** `writing_ranges.ts:77–104,248–269`, `word_citation_plan.ts:55–72`. I inserted an IEEE citation through InCite, selected the whole paragraph, deleted it and pressed Ctrl+Z. The same text returned with an empty `formatted` array. DOCX contained `Text. [1] [1]`. Restore generated spans, IDs and custom labels alongside captures on undo and redo.

3. **Blocker. Unchecked matching still activates external markers.** `word_import.ts:21–46`, `word_citation_plan.ts:30–36,71–79`. Appending a DOCX changed its title from `Outside [@ye2022stochastic]` to `Outside [1]` on export. In a separate import, deleting an opening quotation mark activated the key inside. Protect the appended heading and every imported marker independently of surrounding syntax before allowing edits.

4. **Blocker. Table editing changes values.** `word_browser.ts:132–135`, `word_workspace.ts:27–30`, `office_word_pane.ts:476–481`. A cell containing 12 and 34 in separate paragraphs displayed 1234. Adding x exported 1234x. Use multiline editors and preserve line boundaries. Native `crates/folio-office/src/lib.rs:433–440` also inserts spaces between adjacent runs. Join runs directly and preserve paragraph and break separators.

5. **Blocker. Malformed XML can replace a draft with a partial document.** `word_browser.ts:113–125`. Chrome retained the Word root after a mismatched closing tag. Quick Word offered normal replacement, saving only “before” and a blank block, dropping “after”. Reject parser errors anywhere in the parsed document before preview.

6. **Blocker. Native export drops the author’s title.** `crates/folio-office/src/lib.rs:390–402,478–482,583–599,801–835`. The encoder serializes only blocks. The test repeats the title as H1, masking the loss. Import trims text, skips empty paragraphs and infers titles from headings. Native bullets also accumulate a prefix each cycle (417–420,513–516). Encode a separate Title once, preserve whitespace and empty blocks, and normalize only generated bullet prefixes. Browser `word_browser.ts:73,143` turned a blank title into “Manuscript” after reopening. Keep filename suggestions separate.

7. **Major. Editable DOCX duplicates labels.** `office_word_pane.ts:383–397`, `word_browser.ts:26–35,70–74`. Saving an InCite citation with formatting off, reopening with matching enabled and exporting numerically produced `Text. [1] [1]`. Preserve verified cluster boundaries or offer an explicit markers-only exchange option. Never guess which neighboring prose to remove.

8. **Major. Numbering diverges after edits and style changes.** `office_word_pane.ts:304–313,386,487–499`, `word_citations.ts:31–36`, `word_browser.ts:31–34`. Moving the second cited block first left [2] visible beside a [1] preview. After adding Ahrens before Ye and disabling Numeric, export retained Ye’s `[1, page 7]` beside unnumbered references. Store locators separately and regenerate labels from the current order and style, or require review.

9. **Major. Desktop import lacks size limits.** `crates/folio-app/src/engine_desktop_office.rs:161–168`, `crates/folio-office/src/lib.rs:340–349`. Both the file and expanded XML are read in full. Bound both reads and enforce structural limits before returning the draft.

10. **Major. Empty native imports invent content.** `crates/folio-office/src/lib.rs:450–466`. Unsupported-only documents become a filename heading and blank paragraph eligible for replacement. Return an explicit import error when no supported content was read.

**Native citation path.** `apps/desktop/src-tauri/src/cmd_office.rs:72–92` checks IDs before formatting. `crates/folio-app/src/engine_word_citations.rs:189–246,269–305` verifies live library identities in one transaction, rejects table and quotation targets and writes atomically. These checks rely on the editor retaining the correct spans.

**Verification.** All 14 stock Chrome cases passed on port 45718 across Mateo and Arthur. Five of 17 independent Chrome checks passed. I inspected exported XML and stored drafts. Outline navigation, chart jumps, Reader links, accessible controls, Unicode order, missing-key warnings, CRC, duplicate-part and DTD rejection worked. All 14 focused Node tests passed at `e5503af` and three offline `folio-office` tests passed at `1496dad` with unchanged codec source. No Tauri runtime, Word, LibreOffice, full suite or build of the app.
