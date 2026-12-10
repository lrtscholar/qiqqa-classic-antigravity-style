# Folio Studio Browser Capture Extension (Manifest V3)

Clean-sheet, MIT-licensed browser extension for **Chrome, Edge, Brave** (and Firefox, which loads the same files as background scripts). It saves the citations and PDFs **you pick**, from one article page or a whole result list, into your local Folio Studio library through the connector on `http://127.0.0.1:23119`. Nothing is sent anywhere else.

All site logic is written from scratch for Folio Studio and ships inside the extension: no code is downloaded at run time.

## 1. Install

1. Start Folio Studio (desktop app). The connector starts with it. (Headless: `folio-cli --studio ./my-studio connector --bind 127.0.0.1:23119`.)
2. Open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**, press **Load unpacked** and pick this `extensions/browser-capture/` folder.
3. In Folio Studio open **Configuration** (Shift+F1), section **5. Network, university proxy and browser capture**, and press **Copy** next to *Connector token*.
4. Click the extension's toolbar button, open **Settings**, paste the token and press **Save token and check**.

Firefox: `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → pick `manifest.json`.

## 2. Save one article

Open an article page and click the toolbar button. The popup shows what it found (site name and title). Add tags, a reading stage or a note if you like, keep **Save PDFs** ticked to also store the PDF (downloaded with your own login), and press **Save 1 item**.

On a tab that shows a PDF, the popup saves the reference with the PDF in one step.

## 3. Save many results at once (batch capture)

On a result list (EBSCOhost, a PubMed search, JSTOR, Web of Science, Scopus, Google Scholar, …) the toolbar button shows a **count badge**. Click it:

1. **More pages.** On a result list with a next page, **Add next page** reads one more page and **Add all pages** keeps going (with the same 1–2 s pauses, or the site's slower pace) until the last page, the batch limit, **Stop**, or a robot check or throttling answer. The extension's background worker reads the pages, so you can close the popup meanwhile; the list (and your ticks) are there when you open it again, and a restarted worker carries on. The list never grows past the batch limit. Results from new pages are ticked or not as **Tick results from new pages** says; it follows your last **Select all** / **Select none**. Nothing is read until you press one of these. Sites that build their result pages in the browser (no next-page address in the page) cannot be read this way; open the next page in the tab instead.
2. **Pick items.** Every result is listed with a checkbox. Use **Select all** / **Select none**; the counter shows how many are selected. Items **already in your library** (same DOI, or same title and year) are marked *In library* and unselected; **Only items not in my library** selects the rest.
3. **PDF per item.** Each row has a **PDF** checkbox (greyed out when the page shows no PDF for that result). The **Save PDFs** box turns PDFs off for the whole batch.
4. **Save with.** Tags, reading stage and a note apply to every item of this save.
5. Press **Save N items**. The extension then works **one item at a time**, pausing 1–2 s (with random jitter) between requests, slower on sites that ask for it (Google Scholar 4–7 s, arXiv 3 s, ProQuest 2–3.5 s). Each item first fetches the database's **own citation export** (RIS, BibTeX or MEDLINE) in your logged-in session, sends it to Folio Studio, then fetches the PDF.

While it runs you can close the popup: the save continues in the background. Reopen the popup to see **live progress**, and use:

- **Pause** / **Resume**, **Cancel** (items not yet saved are skipped),
- **Retry failed** once it is paused or finished,
- **Change tags, stage or note for this save** — applies to items already saved and to the ones still coming.

At the end the popup shows a **summary**: saved, already in your library, failed, PDFs attached, and PDFs that **need your click**.

**PDF needs your click.** When a site answers a PDF link with a sign-in, terms or robot-check page, Folio never tries to get past it. The item is queued with an **Open PDF** button: open it, finish the check yourself, then click the toolbar button on that PDF tab and press **Attach this PDF**.

**Robot checks stop the batch.** If a site (Google Scholar especially) shows a captcha or "unusual traffic" page, the batch pauses at once with a message. Solve it in the tab yourself, then press **Resume**. This protects your library's access: databases block whole institutions for automated bursts.

**Throttling slows the batch, then pauses it.** When a site answers HTTP 429 or 503, the item is not counted as failed: the next request waits 5 s, then 10, 20, up to 60 s (with jitter, and at least as long as the site's `Retry-After`). After four such answers in a row, or a `Retry-After` over ten minutes, the batch pauses with a message; **Resume** starts the waits over. A 403 without a robot check gets the same wait but also counts as one of that item's two tries, so a record you cannot open fails and the rest of the batch goes on (two refused items in a row still pause the batch, in case your access is being locked). A refused export link does not end the item either: the adapter tries its next source (for example the page's own tags, or the GET form of a publisher's export).

**Already in your library.** A duplicate whose record has no file yet still gets the PDF (only the missing file is added); a record that has a file keeps it.

**Limits.** At most 100 items per save by default (Settings → *Most items in one save*, up to 500). Every request the extension makes belongs to an item you selected or a result page you asked for; nothing is crawled on its own.

### Sites with their own adapter

| Site | How the record is fetched | PDF |
|---|---|---|
| EBSCOhost (classic `ehost`, `eds`, `bsi`) | EBSCO's RIS export for the record, with the page's session | EBSCO's PDF viewer; refused if the viewer shows a different record |
| EBSCO research / discovery (`/c/<id>/…`) | EBSCO's RIS link processor | Viewer details, then EBSCO's download link processor |
| PubMed | The record in MEDLINE format | — (PubMed has no PDFs) |
| arXiv | arXiv's BibTeX page | `/pdf/<id>` |
| JSTOR | `/citation/ris/<id>` | `/stable/pdf/<id>.pdf` (JSTOR's terms page goes to "needs your click") |
| ProQuest | The record's details page | The page's "Download PDF" link |
| Web of Science | Its export service (field-tagged, converted to RIS) | — |
| Scopus | Its export service (RIS) | — |
| Google Scholar | Scholar's "Cite → BibTeX" (needs access to `scholar.googleusercontent.com`, asked on first save) | The result's PDF link |
| ScienceDirect | Its citation service (RIS) | `/pdfft` |
| Wiley, Taylor & Francis, SAGE and other Atypon sites | `/action/downloadCitation` (RIS) | `/doi/pdf/` (Wiley: `/doi/pdfdirect/`) |
| SpringerLink | The article page's citation tags | `/content/pdf/<doi>.pdf` |
| SSRN | The paper page's citation tags | The "Download This Paper" link |

Adapters match page **paths and structure**, not host names, so they also work through EZproxy-rewritten addresses such as `www-jstor-org.ezproxy.example.edu`.

### Any other page

The generic reader takes, in order: FAIR **Signposting** links (`rel=describedby` RIS/BibTeX/CSL, `rel=cite-as`, `rel=item` PDF), **unAPI**, a **RIS/BibTeX export link** on the page, and finally the page's embedded tags (Highwire `citation_*`, bepress, Dublin Core, PRISM, JSON-LD/schema.org, COinS, OpenGraph). A DOI found in the page text is used only when exactly one DOI appears. Pages with several **COinS** entries (library catalogues) are offered as a list.

RIS, BibTeX, CSL-JSON and MEDLINE records are parsed by Folio Studio itself, with the same code as file import.

## 3a. Save a snapshot of a page

On any web page (not a PDF tab) the popup has **Save snapshot of this page**. It keeps a copy of the page as you see it now, as one HTML file attached to the page's record in Folio Studio:

- The record is the one you just saved from this very page in this tab (within the last 30 minutes), else the library record with the page's DOI, else a new *web page* record.
- Scripts, frames, plug-ins, event handlers and `javascript:` links are left out; links are made absolute.
- Images are fetched once each, with your login, and put inside the file, up to 3 MB per image and 12 MB in all; the popup says how many were left out. The page's own stylesheets are copied in when the browser lets the page read them (stylesheets from other sites are left out and counted).
- The whole file is at most 20 MB. Folio Studio cleans it again before storing it (character-encoded `javascript:` and `data:` links included) and shows it in a frame that runs no scripts and loads nothing from the network; a copy opened in another app carries a policy that forbids scripts. You can highlight text in it there.

Nothing is sent until you press the button.

## 4. Library proxy (optional)

In **Settings**, tick **Learn my library proxy**. The extension then notes EZproxy and OpenAthens addresses of pages you open (for example `ezproxy.univ.edu/login?url=…` or `www-jstor-org.ezproxy.univ.edu`) and nothing else, and sends the list to Folio Studio. There, Configuration section 5 lists them with **Use for DOI links**, so DOI links open through your library. Saved records keep the publisher's own address, not the proxied one. Remove a proxy in the extension's Settings.

## 5. Permissions and why

| Permission | Why |
|---|---|
| `http://127.0.0.1:23119/*` (host) | Talk to Folio Studio on this computer. |
| Content script on all pages | Detect what a page offers (count badge) and run the record and PDF fetches in that page's own origin, so your login and library proxy apply. It reads pages only; it sends nothing until you press Save. |
| `activeTab`, `scripting` | Read the page you clicked the button on; download a PDF from the tab you are on when you attach it. |
| `storage` | Your token, settings, learned proxies, and the state of a running save (so it survives Chrome stopping the background worker). |
| `alarms` | Wake the background worker every 30 s while a save runs, so a stopped worker resumes. |
| Optional: `scholar.googleusercontent.com` | Google Scholar's BibTeX lives there; Chrome asks the first time you save from Scholar. |
| Optional: all sites (Settings → *Download PDFs from publisher file servers*) | Many PDFs are served from another host (a CDN) than the page. Without this, those PDFs go to "needs your click". With it, the extension downloads them with your login, still only for items you save. |

## 6. Wire protocol (all calls need `X-Folio-Token` and `X-Folio-Connector: 1`)

- `GET /connector/ping` → `{"status":"ok","engine":"folio-studio","version":"…","tokenAccepted":true|false,"capabilities":[…]}` (no token needed to ask).
- `POST /connector/saveItems` `{sessionID?, uri?, target?:{tags[],readingStage?,note?,collectionId?}, items:[…]}`. Items are either Zotero-shape fields (saved at once; may carry `pdfBase64`) or `{key, title, raw:{format:"ris"|"bibtex"|"csl-json"|"nbib", text}, sourceUrl}` (parsed by the app). With a `sessionID`, items are keyed: sending an item again returns its earlier result instead of saving twice, and same-DOI or same-title-and-year records come back as `duplicate`. → `201 {saved, doc_ids, pdfs_attached, pdfs_refused, sessionID, items:[{key,status,docId,pdf,message,hasFile?}]}` (`hasFile` on duplicates: whether the record already in the library has a file).
- `POST /connector/saveAttachment` — body: the PDF bytes (`Content-Type: application/pdf`), header `X-Metadata: {"sessionID","itemKey","url","title"}` (Zotero's `parentItemID` and `?sessionID=` also work). Must start with `%PDF-`, at most 36 MB. → `201` attached, `202` waiting for its record, `200` skipped (a duplicate whose record already has a file; a duplicate without one takes the PDF, `201`), `400 NOT_A_PDF / SESSION_NOT_FOUND / ITEM_NOT_FOUND / METADATA_NOT_PROVIDED`, `413`.
- `POST /connector/saveSnapshot` `{html, url, title?, doi?, docId?, sessionID?, itemKey?}` (JSON, at most 24 MB of HTML; `url` must be http(s)) → `201 {docId, attachmentId, title, createdRecord, sizeBytes}`; `400 SNAPSHOT_EMPTY / URL_NOT_HTTP`, `413 SNAPSHOT_TOO_LARGE`. Listed as `saveSnapshot` in the ping's capabilities.
- `POST /connector/updateSession` `{sessionID, target:{…}}` (or Zotero's `tags`/`note`) → retags every record of the session, including ones still arriving.
- `POST /connector/sessionProgress` `{sessionID}` → the session's items and their record and PDF state.
- `POST /connector/checkExisting` `{items:[{key, doi?, title?, year?}]}` → `{existing:[{key, docId, match:"doi"|"title"}]}`.
- `GET /connector/proxies` / `POST /connector/proxies {proxies:[…]}` → learned library proxies.
- `POST /connector/getSelectedCollection` → the collection selected in Folio Studio and every collection as a target (for the Zotero Connector).
- `GET /connector/collections` → `{collections:[{id,name,parentId,level}], selectedId}` for the popup's collection picker (defaults to the collection selected in Folio Studio).
- Refusals: `403` for website origins and DNS-rebinding hosts, `400` without the connector header or the right body type, `401` without a valid token. The Zotero Connector (no token) is accepted only when *Also accept the Zotero Connector* is ticked in Folio Studio, and then only on the endpoints it calls (`saveItems`, `saveAttachment`, `updateSession`, `getSelectedCollection`); every other endpoint still needs the token.

## 7. Development

Unit tests for the adapters, the generic reader, proxy learning and the batch job run in Node with synthetic pages: from `apps/desktop`, `npm run test:unit` (files `tests/unit/browser_capture_*.test.ts`).
