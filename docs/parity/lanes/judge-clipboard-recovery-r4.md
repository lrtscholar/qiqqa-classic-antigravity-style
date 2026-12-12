# Clipboard Stack recovery · independent release review · round 4

| Category | Score / 10 |
| --- | ---: |
| A Correctness | 8.3 |
| B Parity | 8.7 |
| C Guardrails and security | 9.6 |
| D Data safety and sync | 6.7 |
| E UX and accessibility | 8.9 |
| F Code quality and tests | 8.7 |

**Fail for PR #56** at `81e3055` against `51ef470`. One blocker remains. Passing requires 9.5 in every category and zero blockers. Paths are relative to `apps/desktop/src`.

1. **Blocker · Highlighting a paper erases saved writing.** `knowledge_clip_targets.ts:75–90`, `research_bus.ts:63,203–207,251–275`, `knowledge_actions.ts:40–44,73–81,103–118`. Export a `doc-fsrs` quote to Obsidian. Append a unique paragraph in Markdown and verify the saved body. In the Reader highlight a page 1 span of that paper. Both profiles logged “literature note refreshed”. After reload the same note ID lacked the excerpt and paragraph. No local key held the paragraph. “Make literature note from paper” reproduced the loss independently. The existing refresh replaces everything before a marker that clipboard-created notes lack. Update only explicitly managed sections under the Knowledge writer. Preserve all other text, including in older notes with no marker. Check library ownership and refuse ambiguous targets.

2. **Major · Renaming a citation key disables subsequent saves.** `research_bus.ts:175–185`, `local_revision_lock.ts:36–38,65–76,205–211`. After a clip export, change `ye2022stochastic` in BibTeX Sniffer and press Tab. The rename rewrote both suites outside their writers. The next accepted passage stayed pending and another Obsidian export reported “Note not saved”. Reload and Retry recovered the clip. Route both rewrites through their shared writers, reread the latest content and update the revision receipts with each save.

3. **Major · An excerpt collection links to the wrong library.** `clip_stack_core.ts:800–812`, `knowledge_clip_targets.ts:99–110`, `knowledge_markdown.ts:84–91`. Capture a `peer-B` quote with `doc-fsrs` and `ye2022stochastic`. Choose the Obsidian format and export to Obsidian. The snapshot retained foreign metadata, but clicking its generated `[[@ye2022stochastic]]` link opened the default library’s paper. Generate clickable citations only for verified sources and enforce library ownership when following them. Show unresolved sources as plain text.

4. **Major · Duplicate filtering hides conflicting attribution.** `clip_stack_capture.ts:37–44`, `clip_stack_core.ts:228–230,248–259,476–479`, `main_clip_stack.ts:400–404`. Send two cancelable quote events with identical text, library `default`, paper `doc-fsrs`, page 3 and keys `ye2022stochastic` then `another-paper`. Both were accepted. Only the first key remained with one recapture. Export treated the selection as verified literature. Keep contradictory supplied keys separate during capture and undo so both reach ownership checks.

5. **Minor · Reader regression test races page rendering.** `../e2e/clipboard_reader.spec.ts:15–28,50–56`. Both profiles failed at `selectText()` with a detached span before dispatch. Two of six isolated reruns also failed. Query the current span, select its range and dispatch the synthetic copy in one page evaluation. That probe passed six of six with exactly one saved row.

**Round 3 recheck.** All six original reproductions passed. A failed unified restore kept private copies out of staging and history. A stale suite confirmation stopped before reading. Retry sent the exact latest local stack before replacing it, and refusing that backup retained the stack. Stale exports preserved saved paragraphs. Mixed selections produced separate collections. Both pinned PNGs survived Join text, Undo, rejoin and reload. A real Reader crop retained both `Q = m C` and `Q = m c`. Structured table boundaries survived reload.

**Checks and limits.** 66/66 targeted Node 22 tests passed with pinned sources. Serial headless Chrome ran 64/66 passing cases from five clipboard specs in disposable novice and low-vision profiles against the pinned production server. Separate probes supplied the findings above. Synthetic events, in-memory clipboard, blocked external traffic and mocked desktop saves only. No native runtime, physical clipboard, real library, builds or full CI. Rust backup path reviewed at repo `crates/folio-app/src/engine_suites.rs:169–216`. No dependency changes. Longest changed TypeScript file measured 942 lines.
