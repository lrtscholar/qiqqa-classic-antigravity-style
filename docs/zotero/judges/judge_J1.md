# Judge J1: lanes Z1 (connector), Z3 (attachments), Z8 items 1–2 (collections, proxy)

Checks run: 6 node suites (`browser_capture_{ext,adapters,snapshot,z8}`, `connector_receiver`, `attachments`): 58/58 pass. `cargo test -p folio-app connector`: 34 pass. `cargo test -p folio-app attachment`: 12 pass.

| Cat | Score |
|---|---|
| A Correctness | 8.1 |
| B Parity | 7.8 |
| C Guardrails/security | 8.6 |
| D Data safety | 8.4 |
| E UX/a11y | 9.1 |
| F Code quality/tests | 8.8 |

**Not passing.** Every category is below 9.5.

## Findings

### Major

1. **A snapshot can be filed on the wrong record.** `extensions/browser-capture/background.js:261`. The snapshot goes to the last job's record whenever `job.tabId === tabId && job.items.length === 1`. The job stays in storage after it finishes. So: save item A, follow a link in the same tab to page B, press *Save snapshot*, and B's page is attached to A. On the desktop the session hint wins over the DOI match (`connector_snapshot.rs:283-300`). **Fix:** send `sessionID`/`itemKey` only when `job.pageUrl` (without `#`) equals `snap.url`, and the job finished less than about 30 minutes ago.

2. **EBSCOhost classic: saving from a detail page never gets the PDF.** `adapters/ebsco.js:118`. `hasPdf` and `pdfViewerUrl` are set only when the address is a `/pdfviewer/` page. The research note (§3.1 "PDF") says the PDF is loaded from the record when it shows PDF full text. **Fix:** on a detail page, look for `a.pdf-ft` or an `a[href*="/pdfviewer/"]` link and set `pdfViewerUrl` from it.

3. **EBSCOhost classic result lists: the viewer is opened without loading the record first.** `ebsco.js:138-171`. When the row holds a descriptor, `findPdf` goes straight to the row's `pdfviewer` link. The research note says the viewer serves the session's *current or last viewed* record, which is why Zotero loads the detail page first. The AN guard (`:166-169`) stops a wrong PDF from being saved, but on real pages most batch PDFs will probably end up as "different record" failures. **Fix:** in `findPdf`, fetch `meta.url` (the detail page) before the viewer, still under the job's pacing.

4. **EBSCO research: records with no PDF get a misleading result.** `ebsco.js:241-242`. `findPdf` always falls back to `/linkprocessor/v2-pdf`. List items have `hasPdf: null` (`:212`), so the popup asks for every PDF. A record with no full text then shows as "needs your click" (HTML answer) or "PDF download failed" with Retry (404), never as "without a PDF link". **Fix:** use the fallback only when the details JSON lists PDF full text, or when the record came from a `/viewer/pdf/` page. Otherwise return `null`.

5. **No backoff on throttling.** `lib/core.js:101-114`, `lib/job.js:94-99`, `background.js:186-222`. A 503 or 403 without a robot-check marker is an ordinary failure. The item is retried once, then the job moves on every 1–2 s. A throttling or locked-out database keeps getting requests for the whole batch. This goes against the research note §5.3.8 (exponential backoff on 429/503) and the institution-lockout guardrail. **Fix:** after two 403/503 answers in a row, pause the job, as is already done for challenges, or double the delay each time up to 60 s.

6. **Merging duplicates leaves the merged record's attachments in the trash.** `crates/folio-app/src/engine_desktop_merge.rs:164-190` reattaches notes, anchors and notebooks, but not `attachments`. If the user empties the trash, the merged record's supplements and snapshots are purged. The matrix row 52 promise is "merge that never loses files". The Z3 ledger admits this. **Fix:** in `merge_in_store`, move the attachment rows to `keep_id` and emit `UpsertAttachment` ops. Also store a differing primary file of `from` as a stored attachment.

7. **Matrix promises not delivered.**
   - Row 23 promises an "all-pages mode for result lists". Only the visible page is saved, and there is no "add next page" (`z1.md`).
   - Row 63 promises "rename … after metadata edits". Renaming runs only for new captures and from the manual dialog (`attachment_prefs.ts:16`, with no metadata-change hook).

   **Fix:** add an explicit "Add next page" in the picker. Add a rename-on-edit hook behind the existing setting.

8. **Files over 1,000 lines.** `connector_hub.rs` has 1,055 lines (Z8 took it past 1,000). `engine_attachments.rs` has 1,096. **Fix:** split the collection and selected-collection code into `connector_hub_collections.rs`, and the linked-file operations into `engine_attachments_linked.rs`.

### Minor

9. **Zotero opt-in skips the token on every endpoint.** `connector.rs:565`, `:788-791`. With Zotero mode on, any local client or other extension sending `X-Zotero-Connector-API-Version` can call `POST /connector/proxies`, `collections` and `checkExisting`. **Fix:** let Zotero mode skip the token only on Zotero's own endpoints.

10. **The snapshot sanitiser misses entity-encoded schemes.** `connector_snapshot.rs:120-138` checks the raw value, so `href="java&#x73;cript:…"` and `data&#58;text/html` get through. In Folio the sandbox makes this harmless. But *Open in another app* writes the snapshot to `open-copies/*.html` (`engine_attachments.rs:926-946`), and the system browser runs it with scripts on. **Fix:** decode character references before checking. For snapshots, consider opening a copy with a CSP `<meta>` added.

11. **Path-only detection for EBSCO research.** `ebsco.js:197-200`. Any site with a `/c/x/details/y` path is claimed ahead of the generic adapter, and `/linkprocessor/v2-ris` is requested from that site. **Fix:** also require a DOM fingerprint, such as `#page-container` or EBSCO markup.

12. **Highlighting inside an existing highlight takes the wrong text.** `attachment_viewer.ts:309-311` calls `clearMarks()` before `selectionOffsets()`. Unwrapping the marks moves the selection's boundaries to element positions, so a selection that starts inside a highlight grows. Clearing is not needed, because the text offsets ignore marks. **Fix:** read the selection first.

13. **Duplicate items never get their PDF.** `job.js:85-88`. A duplicate's `pdf` is set to `skipped` even when the existing record has no file. The research note §5.5 says to "attach only the missing PDF". **Fix:** return a `hasFile` flag from the hub and fetch the PDF when it is false.

14. **The manifest's minimum Chrome version is too low.** `manifest.json:7` says 120. It lists both `background.service_worker` and `background.scripts`, and Chrome accepts both together only from 121 on. **Fix:** set the minimum to 121.

15. **Waiting PDFs are not renamed.** `connector_hub.rs:449-461` attaches a waiting PDF on bind without emitting `folio://connector-attachment`. Template renaming then never sees it (`main_attachments.ts:69`). Also, `nameSoon` drops ids whose record is still `vanilla` (`:54-58`). **Fix:** emit the event on bind, and keep vanilla ids pending for one more round.

## Clean room

No copying found. The adapters scan any JSON attribute generically and use their own key regexes. The `{name|opt=v}` template language is not Zotero's `{{ var param="" }}`. The test fixture uses EBSCO's public `data-folder`/`Db`/`Term` page markup, which is site data, not translator code.

## What is sound

- Token, Origin and Host checks run before any body is read, on every route.
- Linked files: `..` is refused, the base folder cannot be inside the data folder, and a rename never overwrites an existing file.
- SSRF: Find Full Text downloads go through `oa_pdf` public-IP checks.
- Viewer: the sandbox has no `allow-scripts`, plus a no-network CSP.
- MV3: the job is persisted after every step, a 30 s alarm wakes the worker, and steps are idempotent.
- The robot-check pause works, and there is no hidden-iframe or captcha solving.
- Z8: the collections endpoint is token-gated, and the proxy reopen offer is opt-in with loop guards.
