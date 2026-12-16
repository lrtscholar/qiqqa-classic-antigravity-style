# Research Studio Papers · Independent review, round 4

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 9.1 |
| B Lane promises | 9.3 |
| C Guardrails and security | 9.7 |
| D Data safety and sync | 8.9 |
| E Usability and accessibility | 9.3 |
| F Code quality and tests | 9.5 |

**Fail. Zero blockers, three major findings and one minor finding.** Every category must reach 9.5. I reviewed `9b72812` against `origin/release/v2.0` (`58e3b46`). Paths below are relative to `apps/desktop/src/`.

1. **Major — Reload silently discards a focused reading note.** Import a reference, open Classic Library → Annotations, enter a comment and press Tab to save it. Return to Personal review comments and add more text. Reload with the cursor still in the textarea. Chrome showed no warning. The editor reopened with just the first version. The same focused edit allowed a cancelable `beforeunload` event through. The binding updates the record on change (`qiqqa_doc_metadata_panel.ts:172–182,471–477`). Close protection starts when a save begins or a conflict or failure is known (`browser_library.ts:151–163,184–193,210–216`). Track unsaved input immediately against the original note, protect it through a successful save or explicit discard, and test reload with focus still inside the field, including a competing note.

2. **Major — Save evidence can discard later typing or commit after Cancel.** In Papers → New note, hold the `folio-research-projects` Web Lock to simulate a busy writer (`research_store_lock.ts:18–21`). Enter A and choose Save evidence. While the form reports busy, replace A with B and release the lock. The editor closed with success. Only A survived reload. In a second run I clicked Cancel while waiting. The canceled entry still appeared after reload. The dialog snapshots the form, leaves its controls and dismissal actions live and checks connectivity only after saving (`research_dialogs.ts:43–53,239–263`, `research_studio.ts:147–162`, `ui_modal.ts:39–45,81–84`). Freeze inputs and dismissal while committing, show progress and restore editing on failure. Alternatively, preserve subsequent edits and honor cancellation before the queued write runs.

3. **Major — A different paper's import can strand an open evidence form.** In A, open Papers → New note on Alpha and type. In B, import unrelated Beta into the same library. Move focus in A to Save evidence and allow the catalog refresh to finish before activating it. Both Save and retry demanded closing the form and reopening it in the correct library. Alpha and the library were unchanged. The text remained visible but could no longer be saved there. The blur callback resumes a refresh that replaces the document array (`browser_library.ts:145–148,237–256`). The form requires the original array and mount (`main_research.ts:226–229`, `research_dialogs.ts:44–46`). Revalidate the library, project and referenced paper on refresh and preserve the form for unrelated changes. Continue rejecting a real switch or missing source.

4. **Minor — The imported book's record still labels a chapter as a page.** Save the browser bundle from `../e2e/research_library.spec.ts:55–83`. Preview shows “Highlight · ch. 2”. In Papers → Annotations choose “Open record chapter 2”, then Annotations. The same excerpt reads “Page 2 · Highlight”. Use `isChapterSource(doc)` for both classic annotation labels (`qiqqa_doc_metadata_html.ts:238,249`), matching `research_papers_detail.ts:81–93`.

## Verification

All 52 targeted Node checks passed across Papers, browser library tabs, document extras, research map and research studio. All 18 cases from the Papers, research library and browser library tabs specs passed when invoked directly in isolated Chrome contexts against the production preview on port 45695. The desktop cases used a simulated Tauri bridge. I did not run an installed executable or the full suite.

Both round 3 reading-note loss sequences passed through reload, together with delayed reads, permanent deletion, conflict recovery, simultaneous notes, tag retention and failed storage. The two native-simulation downloads I inspected before and after opening chapter 3 contained identical references and annotations. Neither contained cached book text, OCR, Deep OCR Markdown, password, filename or placeholder abstract (`bundle_archive.ts:17–29,42–64,102–120`). Archive isolation, browser chapter capture, a cold Reader retry, 501-record recovery, matrix passage selection, comparison and keyboard removal also passed. Manual entry retains semicolon-separated names through import (`main_actions.ts:121–134`, `main_journal_import.ts:67,89`).
