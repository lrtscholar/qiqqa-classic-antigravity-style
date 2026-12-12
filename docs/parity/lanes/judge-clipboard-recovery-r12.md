# Clipboard Recovery independent review 12

**Fail** for standalone PR #56 at `222b71c` against `51ef470`. Both round 11 findings cleared their original checks. Two additional cases associated an ordinary private note with the wrong paper. These findings apply to the standalone branch. I did not test Research Studio.

| Category | Score |
|---|---:|
| A Correctness | 9.2 |
| B Parity | 9.4 |
| C Guardrails and security | 8.9 |
| D Data safety and sync | 8.9 |
| E UX and accessibility | 9.6 |
| F Code quality and tests | 9.4 |

## Findings

In each case, window B created a Markdown note containing only “Private commentary”. Window A produced an Obsidian copy. I closed A, reloaded B, pasted the current plain text at the end of the note, waited for the save, reloaded, then sent a simulated local `itemNotes` request for `default/doc-fsrs`. Both responses contained the complete note, including the private commentary. Both runs used the same fixtures as `apps/desktop/e2e/clipboard_transfer.ts:47–107`. Paths below are relative to `apps/desktop/src`.

1. **Blocker — selecting and copying the formatted preview loses ownership.** Select just the foreign `peer-B/doc-fsrs` clip with local key `ye2022stochastic`. Select the full text in the visible preview (`clip_stack_view.ts:238–240`). Its computed `user-select` was `text`. I dispatched a bubbling, cancelable `copy` event with a fresh DataTransfer and used the selected text when the event was left to the browser. The text included `[[@ye2022stochastic]]`. Folio left zero output receipts. The same clip's Copy button correctly protected this note.

   `main_clip_stack.ts:307–308` excludes every copy inside Stack from capture. It also skips the new source check. With no matching output, the paste falls through at `main_clip_stack.ts:448–449`. The unscoped note then matches the local key at `local_api_core.ts:78–83`. Protect the actual selection for copies from generated previews, including the queued preview at `clip_stack_view.ts:184`. Keep them out of automatic capture and queue advancement. If the selection cannot be verified, preserve it as literal text or direct the user to a scoped export. Test a complete selection and a partial one containing the tag.

2. **Blocker — a verified local passage can still credit an unrelated paper.** Capture a quote from `default/doc-asreview`, key `vandeschoot2021open`, with the body “This token is cited literally: [@ye2022stochastic]”. Select it and use **Copy all to clipboard** (`clip_stack_view.ts:538–540`). The preview and paste both had the correct generated `[[@vandeschoot2021open]]` tag. The extra key occurred only inside the quotation.

   `main_clip_stack.ts:97–102,492–499` verifies the clip's owner but accepts every reference inside its text. `local_api_core.ts:78–83` treats the quoted token as another paper link. Distinguish generated tags from literal quotation and annotation text using `clip_stack_core.ts:794–820`. Preserve that distinction in the receiving note or offer the scoped export when an ordinary paste would create additional links. Test the unrelated key after reload and retain genuine authored citations.

## Verification

- Node 22 passed 118/118 serial tests covering Clipboard, local storage, Office citations and Vite layers. An additional in-memory sequence passed for all nine formats, including identical text across libraries, a failed replacement and deletion.
- Production Chrome passed 14/14 cases in `e2e/clipboard_output.spec.ts` on port 45856 with the Mateo profile. These covered all four round 11 privacy paths, both Retry repairs, a stale peer edit, storage refusal and the peer without Web Locks. Of three independent probes, single-clip Copy passed and the two above failed. The two toolbar cases passed the fixture accessibility audit. No page errors occurred in the probes.
- Checks used disposable profiles, synthetic records, simulated clipboard events, in-memory text and simulated IPC. I did not use an OS clipboard, physical keypress for native copy, live library, native app, build or full suite.

## Reproduction

From `apps/desktop` with Node 22, installed Chrome and the pinned production server already running at `127.0.0.1:45856`, run these commands in PowerShell. The second command reads the judge's local harness outside the checkout.

```powershell
$env:PLAYWRIGHT_CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$results = Join-Path $env:TEMP ('folio-r12-' + [guid]::NewGuid().ToString('N'))
node ./node_modules/@playwright/test/cli.js test --config playwright.folio-45856.local.ts --workers=1 --project=mateo-novice --output $results e2e/clipboard_output.spec.ts
Get-Content -Raw -LiteralPath ../../../judge-clipboard-r12.mjs | node --import ./tests/unit/register.mjs --input-type=module -
```

Inspect the `linked` arrays for `single`, `nativePreview` and `bodyKey`. Each should be empty. For the native selection, the harness uses `Range.selectNodeContents` on the read-only `pre[aria-label="Formatted preview"]` in the Stack pane. The receiving note field is `#obs-md-textarea`. The local harness prints diagnostics even when a case fails.
