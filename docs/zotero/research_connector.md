# Zotero Connector and Translator System: Behavioral Study for a Clean-Room Equivalent

Prepared for: Folio Studio (Tauri desktop app with a local token-protected "browser connector" HTTP endpoint)
Date: 2026-12-10
Licensing: Zotero desktop, the Zotero Connector and all Zotero translators are AGPL-3.0. This document describes **behavior, protocols and observable data shapes only**. No Zotero code is reproduced. Folio's implementation must be written from scratch. Endpoint paths and JSON field names are listed because they describe an interface. Folio should use its own names in any case.

## Sources examined (Dec 2026, via raw.githubusercontent.com)

- `zotero/zotero-connectors` (master): `src/browserExt/manifest.json` (MV2, Firefox), `src/browserExt/manifest-v3.json` (Chrome MV3), `src/browserExt/background.js`, `background-worker.js`, `contentTypeHandler.js`, `webRequestIntercept.js`; `src/common/connector.js`, `itemSaver.js`, `itemSaver_background.js`, `inject/pageSaving.js`, `inject/progressWindow_inject.js`, `proxy.js`, `translators.js`, `repo.js`, `api.js`, `singlefile.js`, `messages.js`.
- `zotero/zotero` (main): `chrome/content/zotero/xpcom/server/server.js`, `server_connector.js`, `saveSession.js`, `server_connectorIntegration.js`.
- `zotero/translators` (master): EBSCOhost, EBSCO Discovery Layer, ProQuest, JSTOR, Web of Science Nextgen, Web of Science Tagged, Scopus, Google Scholar, PubMed, PubMed Central, ScienceDirect, Wiley Online Library, Springer Link, Taylor and Francis+NEJM, SAGE Journals, Atypon Journals, arXiv.org, SSRN, DOI, DOI Content Negotiation, Crossref REST, COinS, unAPI, Embedded Metadata, Primo / Primo 2018, Koha, WorldCat Discovery, Open WorldCat, Gale, Ovid, IEEE Xplore, plus the import/export format translators (RIS, BibTeX, BibLaTeX, CSL JSON, MODS, MARC, MARCXML, Zotero RDF, Endnote XML, RefWorks Tagged, CSV, TEI, and others).
- `zotero/translation-server` README.
- zotero.org documentation: "Zotero Connector HTTP Server", "Connector Preferences" (proxies), "Adding Items to Zotero", "Writing Translator Code", "Using Zotero with Google Docs".

---

## 1. Connector architecture (behavior)

### 1.1 Components

| Component | Role |
|---|---|
| Content scripts (all http/https pages, `document_start`) | Run translator detection against the live DOM, run the chosen translator's save logic, render in-page UI (progress popup, Select Items dialog, prompts), and capture SingleFile snapshots. |
| Background (MV2 page in Firefox, MV3 service worker in Chrome) | Per-tab state (detected translators, PDF status), toolbar icon and title, context menus, keyboard command, proxy detection and redirects, translator metadata cache and updates, all calls to `127.0.0.1:23119`, attachment downloads, fallback to the zotero.org Web API. |
| Sandboxed translate host (MV3 only, `sandbox.pages: translateHost.html`) | MV3 does not allow `eval`, but translators are JS code that is downloaded at run time. Chrome therefore runs them in a manifest-declared sandbox page. The sandbox has no extension APIs, and DOM access and HTTP are proxied to it by message. Detection is invoked as a "remote translate" from the content script. |
| Offscreen document (MV3, `offscreen` permission) | Used for DOM-dependent work that a service worker can't do (for example DOMParser or clipboard). |
| Translator repository | The connector holds translator **metadata** (id, label, target regex, priority, type, lastUpdated) and fetches each translator's **code** lazily. When Zotero desktop is running, it gets metadata and code from the desktop (`getTranslators`, `getTranslatorCode`). Otherwise it gets them from `repo.zotero.org` (`/metadata?version=…&last=<ts>` returns a diff, `/code/<translatorID>` returns code). It rechecks every 24 h and retries after 1 h on failure. The desktop's `ping` response includes a hash of `translatorID:lastUpdated` pairs, so the connector can tell when its cache is stale. |

Permissions (MV3): host permissions for `http://*/*` and `https://*/*` (plus 127.0.0.1, api.zotero.org and repo.zotero.org), and `tabs`, `contextMenus`, `cookies`, `scripting`, `offscreen`, `webRequest`, `declarativeNetRequest`, `webNavigation` and `storage`. `management` and `clipboardWrite` are optional. Chrome's minimum version is 120.

### 1.2 Page detection and icon states

1. On every navigation (`webNavigation.onCommitted`, `onDOMContentLoaded` and `onHistoryStateUpdated` for SPAs), the content script asks for translators whose **target regex matches the URL**, sorted by **priority** (lower number = preferred). Site translators typically use 100. Generic ones use higher numbers: DOI 400, Embedded Metadata 320, COinS 310, unAPI 300, Atypon 270, Koha 260.
2. Each candidate's `detectWeb(doc, url)` runs against the live DOM. It returns an item type (`journalArticle`, `book`, …), `"multiple"`, or false. Translators with an empty target (the generic ones) run on every page.
3. **Dynamic pages:** a translator can register a DOM-mutation observer ("monitorDOMChanges") on a container element. When that node mutates, detection reruns. EBSCO Discovery, JSTOR, Scopus and Web of Science all rely on this because they are SPAs.
4. The background sets the toolbar icon per tab:
   - **Item-type icon** (journal article, book, thesis, …) when the top translator returns a single type. The tooltip reads "Save to Zotero (<translator label>)".
   - **Folder icon** when the result is `"multiple"`.
   - **Grey "web page" icon** when no translator matched. Saving then creates a Web Page item, with a snapshot if enabled.
   - **PDF icon** when the tab or a frame has `Content-Type: application/pdf`. Saving then stores a standalone PDF, and the desktop attempts metadata recognition (`saveStandaloneAttachment` followed by `getRecognizedItem`).
   - **Offline variant** when the desktop isn't reachable.
5. **Context menu** (right-click on the button or page): "Save to Zotero (<each matching translator>)" lists every matching translator, so users can force Embedded Metadata or DOI instead of the site translator. It also offers "Save to Zotero (Web Page with Snapshot)", "(Web Page without Snapshot)", "Save PDF", "Save with note…" (single items only), "Reload via <proxy>" for each configured proxy, and "Copy unproxied URL" and "Copy unproxied link".
6. **Keyboard shortcut:** `Ctrl+Shift+S` (Cmd+Shift+S on Mac) is bound to the toolbar action. It is equivalent to clicking the button.

### 1.3 Save flow (single and multiple)

1. The user clicks. The content script creates a random **sessionID** and runs the selected translator's `doWeb`.
2. **Multiple results:** the translator builds an object mapping each key (usually the detail-page URL) to a title, then calls `selectItems`. The connector closes any progress popup and opens the **Select Items** dialog, a modal extension page with checkboxes, Select All/Deselect All and OK/Cancel. It returns the subset of keys the user chose, and the translator then fetches each selected record.
3. Each completed item (Zotero JSON: `itemType`, `title`, `creators[]`, `date`, `tags[]`, `notes[]`, `attachments[]`, `url`, `DOI`, and so on) is reported to the progress popup.
4. `ItemSaver` gives each item a random 8-character `id` and each attachment an `id` and a `parentItem`. It then sends **`/connector/saveItems`** with metadata only. Attachments that should be downloaded are left out of this payload. Only link-type attachments (`snapshot: false`) go through.
5. The connector calls **`/connector/getSelectedCollection`**. If the target's files are editable, it then downloads each attachment **in the browser** and streams it to **`/connector/saveAttachment`** (binary body with an `X-Metadata` header). The desktop never downloads publisher PDFs itself, because it lacks the browser's cookies.
6. If a primary PDF download fails, or no PDF was offered, the connector asks the desktop **`/connector/hasAttachmentResolvers`**. If the answer is yes, it calls **`/connector/saveAttachmentFromResolver`**, and the desktop tries Unpaywall or other open-access copies and custom resolvers on its side.
7. Snapshot: on single-item saves with `automaticSnapshots` enabled, the content script serializes the page with **SingleFile** and posts it to **`/connector/saveSingleFile`**. Snapshots are skipped for multiple-item saves.
8. **Progress popup (the "save popup")** is an in-page iframe. It shows the target library or collection, with a dropdown tree of all editable libraries and collections (recent targets marked), a tags field with autocomplete, an optional note, and a row per item and attachment with progress and failure state. **Changing the collection or adding tags after the save has started** sends **`/connector/updateSession`** (`sessionID`, `target` such as `L1` or `C23`, `tags`, `note`). The desktop then moves or retags everything in that session, including items still arriving. The popup auto-closes after a few seconds unless it is hovered or focused.
9. **Fallback chain:** if the site translator throws on a single-item page, the connector notifies the user ("Saving with X failed. Trying Y") and tries the next matching translator, for example Embedded Metadata, then DOI, then Web Page.

### 1.4 Snapshot saving (SingleFile)

- The connector bundles the SingleFile library. It injects hooks into all frames and serializes the fully rendered DOM, with inlined CSS, images and fonts, into one self-contained HTML document.
- The result is posted as JSON or `multipart/form-data` with `sessionID`, `url`, `title`, `snapshotContent` and `items`. Large binary resources travel as `binary-*` form parts.
- If `snapshotContent` is empty because capture failed, the desktop falls back to fetching the URL itself.
- For pages with no translator, the connector first calls `/connector/saveSnapshot` (`sessionID`, `url`, `title`). This creates a `webpage` item with an accessDate. The SingleFile content then follows via `saveSingleFile`.

### 1.5 PDF and attachment download with the user's session

- Downloads run in the **background context** with host permissions. The request includes the page's Referer: the attachment's `referrer` is set to the originating page or origin. The connector also reads cookies with `chrome.cookies.getAll` for the attachment URL, **including partitioned (CHIPS) cookies**, and adds those to the request manually. Chrome doesn't send partitioned cookies on extension requests, and Cloudflare clearance cookies are partitioned. Firefox First-Party Isolation cookies get the same treatment.
- On Safari, the background fetch doesn't carry cookies, so the fetch runs in the content script.
- **Response validation:** the response Content-Type must match the declared `mimeType`. `application/octet-stream` is accepted for PDFs. An HTML response in place of the expected PDF (a login wall or interstitial) counts as a failure.
- **Bot-challenge handling:** on whitelisted domains where the PDF request hits a JS challenge, the connector loads the URL in a hidden iframe, and failing that in a **visible popup window that the user completes**. It then retries with the resulting URL or cookies. Folio should implement only the user-visible variant (see §5).
- **Proxy handling:** when the page was reached through a proxy, attachment URLs are automatically rewritten to the proxied form, unless the translator marks the attachment `proxy: false` because the URL was already taken from the proxied page.
- Timeouts: 60 s per attachment download and upload, and 15 s default for other connector calls.
- Upload to the desktop: `POST /connector/saveAttachment?sessionID=…`. The headers are `Content-Type: <mime>` and `X-Metadata: {"id","url","contentType","parentItemID","title"}`, with the title RFC 2047-encoded when it has non-ASCII characters. The body is the raw bytes.

### 1.6 Proxy detection and redirect (EZproxy, OpenAthens)

- **Detection:** a `webRequest.onHeadersReceived` listener watches for responses whose `Server` header is `EZproxy`, served from a path `/login` with a `url=` or `qurl=` query parameter. From the login redirect's `Location`, it infers the proxy's host-rewriting scheme. The schemes are templates: `%h` = original host, `%p` = path, `%u` = full URL, and `%d` = directory. An example is `%h.ezproxy.univ.edu/%p` with the login template `https://ezproxy.univ.edu/login?qurl=%u`. It also supports EZproxy "HttpsHyphens" mode, where dots in the host become dashes. **OpenAthens** is detected through `go.openathens.net/redirector/<org>?url=`.
- **Prompt:** the user is asked whether to remember the proxy. Proxies can also be added manually in preferences (hostname list plus scheme). The desktop's `/connector/proxies` returns the proxies it has stored.
- **Auto-redirect:** on `webNavigation.onCommitted` to a known host, the tab is redirected through the proxy, with an optional banner. **Redirect-loop prevention** tracks redirected tabs and pauses redirection if the browser bounces back to the original host. The preference "Disable proxy redirection when my domain name contains …" (default ".edu") uses the desktop's `/connector/getClientHostnames` reverse-DNS lookup of local IPs. This lets on-campus users skip the proxy. Redirection isn't available in Safari.
- **Unproxied URLs** are stored in the item's `url` field. Saves to the Web API convert proxied URLs back to the originals.

### 1.7 "Save to Zotero (Embedded Metadata / DOI / Web Page)" fallbacks

These are ordinary translators with empty targets and high priority numbers, so they appear as context-menu alternatives on almost every page:

- **Embedded Metadata** (priority 320) reads Highwire Press `citation_*` meta tags, Dublin Core (`DC.*`, `dc:*`, `dcterms`), PRISM, eprints, bepress, OpenGraph (`og:`, `article:`, `book:`), and RDFa/meta in `schema.org` and `codemeta` namespaces. It merges these by sending them through the RDF importer. **JSON-LD `<script type="application/ld+json">` isn't handled** by this translator as of Nov 2026 (no reference was found).
- **COinS** (310): `span.Z3988[title]` OpenURL ContextObjects. When a COinS record is thin but has a DOI or ISBN, it is enriched through search translators.
- **unAPI** (300): `<link rel="unapi-server">` plus `abbr.unapi-id`. It picks the best supported format from the server's format list (Zotero RDF, MODS, MARC/MARCXML, RIS, BibTeX, Endnote, and others).
- **DOI** (400): scans the URL and page text for DOIs and resolves them through the **DOI search translators**. These are DOI Content Negotiation against `https://doi.org/<doi>` with an Accept list of DataCite JSON, Crossref UNIXREF XML and CSL JSON, plus Crossref REST `api.crossref.org/works/…`. When several DOIs are found, the user picks from a Select Items list.
- **Web Page** is built-in, not a translator: title, URL and accessDate, with an optional snapshot.

### 1.8 Content-type import and CSL installation

- `webRequest` intercepts responses with content types for RIS (`application/x-research-info-systems`), BibTeX (`text/x-bibtex`, `application/x-bibtex`), Refer/BibIX (`application/x-endnote-refer`), ISI (`application/x-inst-for-scientific-info`) and similar. It offers "Import into Zotero from <host>?" with a per-site "always allow" option, and posts the body to **`/connector/import`**.
- CSL styles (`application/vnd.citationstyles.style+xml`, or `.csl` files on allowed hosts) are posted to **`/connector/installStyle`**.

### 1.9 Google Docs integration

- Extra content scripts on `docs.google.com/document/*` add a "Zotero" menu and a toolbar button (Add/Edit Citation, Add/Edit Bibliography, Document Preferences, Refresh, Unlink Citations).
- The document is manipulated through a Google Apps Script API under the user's OAuth grant ("See, edit, create and delete all your Google Docs documents").
- The citation dialog itself is the **desktop's** word-processor integration. It runs through a long-poll RPC: `/connector/document/execCommand` starts a command, the desktop replies with document operations, the connector performs them in the doc and returns results through `/connector/document/respond`, and `/connector/sendToBack` returns focus to the browser.
- Field codes are stored as links or named ranges in the doc. Nothing goes to Zotero servers.

### 1.10 When Zotero desktop isn't running

- `callMethod` reports status 0 (connection refused). `ItemSaver` then switches to **`_saveToServer`**: items are converted to Zotero Web API JSON and created with `POST api.zotero.org/users/<id>/items`.
- Attachments are downloaded in the browser and uploaded through the Web API file-upload flow (authorize upload, then upload to storage, then register).
- Snapshots are taken with SingleFile and uploaded as HTML.
- Authorization is a one-time OAuth 1.0a flow against zotero.org that yields an API key, stored in extension storage.
- Collection choice isn't available in this mode. Translators and code come from repo.zotero.org.

---

## 2. Connector ↔ desktop HTTP protocol (port 23119)

### 2.1 Transport and security model

- The server is a plain HTTP/1.0 server bound to `127.0.0.1:23119`. Every response carries `X-Zotero-Version` and `X-Zotero-Connector-API-Version` (currently **3**).
- Requests from the connector send `Content-Type: application/json` (by default), `X-Zotero-Version`, and `X-Zotero-Connector-API-Version: 3`.
- **CSRF and web-page protection:** a request that looks like it came from a browser (User-Agent starting with `Mozilla/`, or any `Origin` header) is **dropped** unless it carries `X-Zotero-Connector-API-Version` or `Zotero-Allowed-Request`.
  - Web pages can't set those custom headers without a CORS preflight, and the server never answers the preflight. So arbitrary sites can't drive the endpoints.
  - The exceptions are `/connector/ping` when it is a top-level navigation (`Sec-Fetch-Mode: navigate`), which returns "Zotero is running", and endpoints that explicitly opt in.
  - **There is no token.** Folio's per-install token is stronger and should be kept. Also add the same reject-if-Origin-is-a-web-page check.
- An outdated API version gets `400 {"error":"CONNECTOR_VERSION_OUTDATED"}` on saves, and the desktop shows an upgrade prompt.
- Content types are enforced per endpoint. A wrong type gets `400 "Endpoint does not support content-type"`.

### 2.2 Endpoints

| Endpoint | Method / body | Request fields | Response |
|---|---|---|---|
| `/connector/ping` | GET → HTML "Zotero is running". POST JSON | optional `activeURL` (for site-specific Quick Copy) | `200 {prefs:{automaticSnapshots, downloadAssociatedFiles, supportsAttachmentUpload, supportsTagsAutocomplete, canUserAddNote, googleDocsAddNoteEnabled, googleDocsAddAnnotationEnabled, googleDocsCitationExplorerEnabled, reportActiveURL?, translatorsHash, sortedTranslatorHash}}` |
| `/connector/getTranslators` | POST JSON | optional `url` (only translators matching it) | array of translator metadata, including code for "run everywhere" translators |
| `/connector/getTranslatorCode` | POST JSON | `translatorID` | `200 application/javascript` code |
| `/connector/detect` | POST JSON | `uri`, `html`, `cookie` | translators that match the HTML parsed on the desktop side (legacy and bookmarklet path) |
| `/connector/saveItems` | POST JSON | `sessionID`, `uri` (page URL, used as referrer), `proxy` (serialized proxy or null), `items[]` (Zotero item JSON, each with connector `id`, and `attachments[]` limited to `snapshot:false` links) | `201`. `409 {error:"SESSION_EXISTS"}`. `500 {libraryEditable:false}`. `400 CONNECTOR_VERSION_OUTDATED` |
| `/connector/saveSnapshot` | POST JSON | `sessionID`, `url`, `title` (also legacy `html`/`cookie`) | `201` (creates a webpage item keyed by URL) |
| `/connector/saveSingleFile` | POST JSON or multipart | `sessionID`, `url`, `title`, `snapshotContent` (HTML; empty means the desktop should fetch it), `items` (to find the parent: first item `id`, or URL for webpage saves), `cookie`, `detailedCookies`, `proxy` | `200`. `400 SESSION_NOT_FOUND`. `200 "Library files are not editable."` |
| `/connector/saveAttachment` | POST raw bytes; query `?sessionID=` | header `X-Metadata: {id,url,contentType,parentItemID,title}`; `Content-Type` = mime; `Content-Length` | `201`. `400 METADATA_NOT_PROVIDED` / `SESSION_NOT_FOUND`. `200` if files aren't editable |
| `/connector/saveStandaloneAttachment` | POST raw bytes; `?sessionID=` | `X-Metadata: {url,contentType,title}` | `201 {canRecognize:bool}` (new session) |
| `/connector/getRecognizedItem` | POST | `sessionID` | `200` parent item JSON created by PDF metadata recognition |
| `/connector/hasAttachmentResolvers` | POST JSON | `sessionID`, `itemID` (connector id) | `200 true|false` |
| `/connector/saveAttachmentFromResolver` | POST JSON | `sessionID`, `itemID` | `201 text/plain <attachment title>` or `500` |
| `/connector/getSelectedCollection` | POST JSON | optional `switchToReadableLibrary` | `{libraryID, libraryName, libraryEditable, filesEditable, editable, id (collection id or null), name, targets:[{id:"L1"/"C23", name, level, filesEditable, recent?}], tags:{<libraryTreeViewID>:[{tag,type}]}}` |
| `/connector/updateSession` | POST JSON | `sessionID`, `target` ("L<n>" or "C<n>"), `tags` (comma-separated string or array), `note` | `200 {}`. `400 SESSION_NOT_FOUND` / `COLLECTION_NOT_FOUND` |
| `/connector/delaySync` | POST | none | `204` (pauses desktop sync for 10 s during a save burst) |
| `/connector/import` | POST any; query `?session=` | body = RIS, BibTeX or another importable format | `201` array of imported items. `400` if no translator recognizes the format |
| `/connector/installStyle` | POST any; query `?origin=` | CSL XML | `201 {name}` or `400` with message |
| `/connector/getClientHostnames` | POST | none | array of reverse-DNS hostnames |
| `/connector/proxies` | POST | none | stored proxies `[{…scheme…, hosts:[…]}]` |
| `/connector/document/execCommand`, `/connector/document/respond`, `/connector/sendToBack` | POST | Google Docs integration RPC | long-poll command and response |

### 2.3 Session and progress model

- The **connector** generates the session ID. The first save call (`saveItems`, `saveSnapshot`, `saveStandaloneAttachment` or `import`) creates the session on the desktop. A reused ID returns `409`, which is how the connector handles resaves.
- The session records the **save target**, which is the collection selected in the desktop pane at save time. It also maps connector item and attachment IDs to DB items (`getItemByConnectorKey`). Later calls (`saveAttachment`, `saveSingleFile`, `updateSession`, resolver calls) address items by connector key.
- `updateSession` re-targets and retags **all** items in the session, including items added later. This is what makes "pick a collection in the popup while it's saving" work.
- Garbage collection: sessions expire after 10 minutes, or after 1 minute once 10 or more sessions exist.
- **Progress is client-side.** The connector drives the popup from its own callbacks: item done, attachment 0%/100%/failed. The desktop doesn't stream progress. Attachments are uploaded one at a time, each awaited.

---

## 3. Site translators: behavior of high-value databases

General pattern: detect search results vs. record pages by **URL plus DOM**. For multiple results, collect detail-URL → title, show the selector, then for each selected record **fetch the database's own citation export (RIS, BibTeX or tagged)** or scrape the record page. Feed the export to the matching import translator, apply site-specific cleanups, and attach the PDF URL found on the page or a known PDF endpoint. All fetches are same-origin requests from the page context, so they carry the user's session and proxy cookies.

### 3.1 EBSCOhost (classic `ehost` / `eds` / `bsi`)

- **Target:** host-agnostic, which matters for proxied hosts. Paths `/(eds|bsi|ehost)/(results|detail|folder|pdfviewer)`.
- **Detection:**
  - **Multiple** when the DOM has result rows: the newer layout uses `li.result-list-li` with `a.title-link`, the older one `ol#resultlist li.resultlist-record` with `h2.record-title a`. Folder views count too.
  - **Single** when a permalink element or a record-header title exists. These pages are typed as `journalArticle`.
- **Per-row info gathered on the results page** (no extra requests):
  - the "add to folder" data attribute, a JSON blob holding the record's **database code, accession number (AN) and tag**
  - the publication-type CSS class (`pt-academicJournal` → journalArticle, `pt-newspaperArticle` → newspaperArticle)
  - whether a PDF full-text link (`pdf-ft`) or HTML full text is present
- **Multiple flow:** the user selects rows. Each selected record's **detail page is loaded** (sequentially, through the hidden-document helper). Then the same delivery routine runs as on a single record.
- **Delivery (metadata):**
  - The routine takes the session parameters `sid`, `vid` and `bdata` from the page's form action URL.
  - On single-record pages, it takes db/AN/tag from the inline `ep.clientData.currentRecord` JSON.
  - It builds a GET to the **export endpoint `/ehost/delivery/ExportPanelSave/<urlsafe-base64(db + "__" + AN + "__" + tag)>?sid=…&vid=…&bdata=…&theExportFormat=1`**. Format 1 is RIS, which mimics the "Export → RIS" button.
- **RIS cleanups:**
  - treat `L3` and `DI` as DO (the DOI)
  - drop `M3`, but first use it to correct the type ("Literary Criticism" and "Case Study" become journalArticle)
  - map `JO`/`JF`/`J1` to the journal and keep any real subtitle
  - preserve season dates (Y1 "1993///Winter93")
  - convert ALL-CAPS titles and authors to title case
  - strip trailing `[…]` database tags from abstracts
  - put the AN in `callNumber`
  - clear notes and the archive field
  - remove the `⟨=xx` language suffix from permalinks
  - for records without full text, replace the URL with a link attachment ("EBSCO Record", `&scope=cite`)
- **PDF:**
  - On a `/pdfviewer/` page, the PDF URL is read directly: download link, `#pdfUrl` input, or the `#pdfIframe`/`#pdfEmbed` src.
  - Otherwise, if the record shows PDF full text, the routine loads `/ehost/pdfviewer/pdfviewer?sid=…&vid=…`. It **verifies the viewer is serving the right record**, because EBSCO sometimes serves the previously viewed PDF. It then extracts the real, signed, time-limited PDF URL and attaches it with `proxy:false`.
  - The mobile layout uses `/ehost/pdfviewer/pdfviewer/<id>?sid&vid`.
  - The real PDF URL is session-bound, so it must be downloaded promptly, in the user's session.
- **Throttling:** no explicit delay. Records are fetched one after another through the legacy callback helpers, so there is natural serialization but no rate limit. EBSCO is known to tolerate tens of records. For large sets, Zotero's own docs recommend using the database's batch export.

### 3.2 EBSCO new interface (`research.ebsco.com`, `discovery.ebsco.com`): "EBSCO Discovery Layer" translator (updated Oct 2026)

- **Detection:**
  - **Item** URLs match `/c/<opid>/(search/)details/<recordId>` or `/viewer/pdf/<recordId>`. The type comes from the article-type label ("article"/"artikel" → journalArticle, otherwise book).
  - **Results** pages contain `results` with `h2.result-item-title > a` (or a `result-item-title` div).
  - It's an SPA, so detection uses a DOM observer on `#page-container`.
- **Multiple:** the user selects, then each detail page is requested (as parallel `requestDocument` calls) and scraped.
- **Metadata:** `GET /linkprocessor/v2-ris?recordId=<id>&opid=<opid>&lang=en` returns RIS. Cleanups: drop the archive field (it holds the DB name), split single-field personal names, and discard N1 taxonomy notes.
- **PDF discovery:**
  1. `GET /api/viewer/v6/details/<recordId>?opid=<opid>&includeHbrRestrictedLinks=true` returns JSON `result.links`.
  2. The routine prefers `v2-downloadLinks` (or `downloadLinks`) entries with `type == "pdf"`. If that URL is itself under `/api/`, it fetches it again to get the JSON `{url}`.
  3. Otherwise it takes `v2-fullTextAndCustomLinks` with `category == "fullText"`, fetches that external page, and runs web-translator detection on it to harvest a PDF attachment (publisher-side chaining).
  4. The last resort is `/linkprocessor/v2-pdf?recordId=…&sourceRecordId=…&profileIdentifier=<opid>&intent=download&lang=en`.

### 3.3 ProQuest (`www|search.proquest.com`, including proxied hosts)

- **Detection:** the URL includes `docview`, `pagepdf`, `results`, `publicationissue`, browse pages or myresearch. Results rows are scraped from the DOM. The type comes from the "Source type"/"Document type" fields in the record's indexing table, with journalArticle as the fallback.
- **Multiple:** every selected document page is loaded, and if the full-text tab is active the translator **navigates to the Abstract/Details tab**. It then scrapes the **"Details" indexing table**: field-name/value rows, localized field labels mapped across many UI languages, authors, publication, volume/issue, pages, ISSN/ISBN, DOI, abstract and subjects.
- No RIS export call is used. URLs are cleaned of `accountid` and `parentSessionId`.
- **PDF:** the `[id^=downloadPDFLink]` href on the page, excluding the "suggested sources" area.
- **Ebook Central** has its own translator. ProQuest is among the services that **lock users out for rapid automated access**. Zotero's docs explicitly warn about this for large batches.

### 3.4 JSTOR

- **Detection:** `/stable/`, `/discover/`, search actions, `openurl` and similar paths. Search pages are SPA-like, so a DOM observer is used.
- **Metadata:** the stable ID (or DOI-style ID) is taken from the URL. `GET /citation/ris/<id>` returns RIS. Fixes cover author name order, reviews (the RIS `RI` reviewed item), book chapters, http→https URLs, dropping the DB from the archive field, and keeping only DOIs that the RA lookup `doi.org/doiRA/<doi>` confirms. Pseudo-DOIs are discarded.
- **PDF:** `/stable/pdfplus/<id>.pdf?acceptTC=true` (skipped for books). JSTOR's Terms & Conditions acceptance and its bot detection are sensitive.

### 3.5 Web of Science (Nextgen `www.webofscience.com`)

- **Detection:** a full record is `/full-record/<UT>` with an export control. Summary/search results match a summary-URL regex carrying `qid` and `sortBy`. It's an Angular SPA, so a DOM observer runs on `app-wos`.
- **Session:** the session ID (SID) is extracted from inline scripts. If it's missing, the translator follows the `webofknowledge.com … action=transfer` gateway to start one, as the web app does.
- **Bulk export (multiple):**
  - It does **not** scrape rows. It POSTs to **`/api/wosnx/indic/export/saveToFile`** with header `X-1P-WOS-SID: <sid>`.
  - The JSON body includes `action: saveToFieldTagged`, `fileOpt: othersoftware`, `filters: fullRecord`, `markFrom`/`markTo` (**capped at 50 records**, starting at the first visible record), `parentQid: <qid>`, `sortBy`, `view: summary`, `product: UA` and `colName: WOS`.
  - The response is "Web of Science Tagged" text (PT/AU/TI/SO… field tags), imported by the WoS Tagged importer, and only then is the Select Items dialog shown.
  - Single records use the same endpoint with `ids:[<UT>]` and `view: fullrec`.
- **PDF:** none directly. The full-text link goes through the WoS gateway to the publisher.

### 3.6 Scopus (`www.scopus.com`, redesigned UI)

- **Detection:** `/pages/search…` with result rows means multiple. `/pages/publications/<id>` means a record. A DOM observer is used.
- **Metadata:**
  - `GET /gateway/doc-details/documents/<eid>` returns JSON info. For books there is also `…/chapters`.
  - `POST /gateway/export-service/export` with JSON `{eids:[…], fileType:"RIS"}` returns RIS.
  - Fixes: alternate titles and journal titles, and clearing the Scopus URL.
- **Throttling:** an explicit **500 ms delay between records** in multiple mode.
- No PDF (Scopus doesn't host full text).

### 3.7 Google Scholar

- **Detection:** `scholar.google.*/scholar?…` result lists, `scholar_case` (legal cases), `citations?` profile pages and Scholar Labs sessions.
- **Strategy per selected row, in stages:**
  1. If the row links to a **DOI**, resolve it through the DOI search translators (Crossref and others), not Scholar.
  2. Else, if it's **arXiv**, use the arXiv API.
  3. Else, fetch Scholar's **"Cite" fragment** `…/scholar?q=info:<id>:scholar.google.com/&output=cite&scirp=0&hl=…` (or `scila=<id>`). Parse the `scholar.bib?…` link from it, fetch the **BibTeX** with the referrer set to the Scholar origin (imitating the browser's referrer policy), and import it.
- **Rate limiting:** a **2,000 ms delay before every Scholar request**, plus a 2 s pause between rows. Each Scholar-sourced row costs two delayed requests. Profile pages cost one extra request per row ("view article").
- **Captcha:** Scholar responds to bursts with the "unusual traffic" interstitial (`/sorry/` and reCAPTCHA). The translator can't solve it. Saves fail and the user has to solve the captcha in the tab.
- Zotero's docs advise a workaround for large sets: star the results into "My Library" and export from there.

### 3.8 PubMed (`pubmed.ncbi.nlm.nih.gov`, legacy NCBI paths)

- **Detection:** a record (`/<pmid>/`), searches (`/?term=`), clipboard, collections and My NCBI. Also registered as a **search translator** for PMIDs (type 12 = web + search).
- **Metadata:** PMIDs are collected from the page or the selection. One batched E-utilities call is made: `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=PubMed&tool=Zotero&retmode=xml&rettype=citation&id=<comma list>`. The result is parsed by the PubMed XML importer. NCBI asks clients to identify themselves with `tool`/`email` and to stay at or below 3 requests/s without an API key.
- PDFs come via **PubMed Central** (its own translator) or via the publisher. The PubMed page itself has no PDF.

### 3.9 ScienceDirect

- **Detection:** `/science/article/pii/…`, chapters, journal and book listings, and search. An advertisement iframe is excluded.
- **Metadata:**
  - On article pages, it POSTs the page's own export form (`form[name=exportCite]`) with `citation-type=RIS`.
  - In the newer UI, or by PII, it GETs `/sdfe/arp/cite?pii=<PII>&format=application/x-research-info-systems&withabstract=true`.
  - Fixes: title markup from the page, book-series chapters, and scraping the abstract when the export lacks it.
- **PDF:** the page's PDF link with `/pdfft?download=true` appended. The URL is signed and session-bound (and may redirect through `pdf.sciencedirectassets.com`). Elsevier is aggressive about bot detection on PDF links, which is why the Zotero connector added its "pass the JS challenge" fallback.

### 3.10 Wiley Online Library

- **Detection:** `/doi/(abs|full|epdf|pdf)/10.…`, `/toc/`, `/action/doSearch` and Cochrane. This is the Atypon platform.
- **Metadata:** `POST /action/downloadCitation` with `direct=direct&doi=<doi>&downloadFileName=…&format=bibtex&include=abs` returns BibTeX, merged with `citation_*` meta tags.
- **PDF:** rewrite `/doi/pdf/` (or `/epdf/`) to **`/doi/pdfdirect/<doi>`** to get the raw PDF rather than the reader UI.

### 3.11 SpringerLink

- **Detection:** `/article/`, `/chapter/`, `/book/`, `/referenceworkentry/`, `/protocol/` and `/search?`.
- **Metadata:** Highwire `citation_*` tags via Embedded Metadata, supplemented by RIS from **`https://citation-needed.springer.com/v2/references/<DOI>?format=refman&flavour=citation`**.
- **PDF:** `/content/pdf/<DOI>.pdf`.

### 3.12 Taylor & Francis (and NEJM)

- Atypon platform. Search results are `/action/doSearch?` and `/toc/`, and records are `/doi/…`.
- **Metadata:** `POST /action/downloadCitation` with `doi=…&include=abs&format=bibtex` (with RIS as an alternative).
- **PDF:** `/doi/pdf/<doi>` (plus EPUB `/doi/epub/<doi>` where offered).

### 3.13 SAGE Journals

- Atypon platform. Paths `/doi/(abs|full|pdf)/10.…`, `/action/doSearch` and `/toc/`.
- **Metadata:** `POST /action/downloadCitation` with `doi=<doi>&include=abs&format=ris&direct=false&submit=Download+Citation`. The RIS `DA` date and comma-in-lastname authors get fixes.
- **PDF:** `/doi/pdf/<doi>`.
- The generic **Atypon Journals** translator (priority 270) covers other Atypon hosts with the same `downloadCitation` pattern.

### 3.14 arXiv

- **Detection:** `/abs/<id>`, `/pdf/<id>`, listings and search. Also a search translator for arXiv IDs.
- **Metadata:** one **batched** request to the official API, `https://export.arxiv.org/api/query?id_list=<id1,id2,…>`, returns Atom XML. If the paper has a journal DOI, it is also resolved through DOI.
- **PDF:** `https://arxiv.org/pdf/<id>`. The arXiv API terms ask for at most 1 request per 3 seconds.

### 3.15 SSRN

- **Detection:** `citation_title` meta exists on `papers.ssrn.com`.
- **Metadata:** delegated to Embedded Metadata.
- **PDF:** `citation_pdf_url` points to the wrong place, so the translator replaces it with the **"Download This Paper" button** href (`a.primary[data-abstract-id]`). That href is `Delivery.cfm/…`, which needs the user's SSRN cookies and sometimes sits behind a Cloudflare interstitial.

### 3.16 Crossref / DOI fallback

- DOI Content Negotiation (`doi.org` with the Accept list above) works for Crossref, DataCite, mEDRA and other agencies. The agency is checked through `https://doi.org/ra/<doi>`.
- Crossref REST is `https://api.crossref.org/works/<doi>` (polite pool: add `mailto=`).
- These power "Add by identifier", the DOI translator, and the Google Scholar and COinS enrichment.

### 3.17 Embedded metadata, by source (what a generic extractor must cover)

| Source | Selector / pattern | Notes |
|---|---|---|
| Highwire Press | `meta[name^="citation_"]` | title, author (repeatable, also `citation_authors` delimited), `publication_date`/`date`/`cover_date`/`online_date`/`year`, `journal_title`, `journal_abbrev`, volume, issue, `firstpage`/`lastpage`, issn/eIssn, isbn, doi, pmid, publisher, `conference_title`, `dissertation_institution`, `technical_report_institution`/`number`, `book_title`/`inbook_title`, `series_title`, abstract, language, keywords, `pdf_url`, `abstract_html_url`, `fulltext_html_url`, `public_url`. Recognized by Google Scholar and present on most publisher, repository and OJS sites. |
| bepress | `bepress_citation_*` | same vocabulary with a prefix (Digital Commons) |
| Dublin Core | `DC.title`, `DC.creator`, `DC.date`, `DCTERMS.*`, `dc:` RDFa | namespace remapping is needed (case variants such as `DC` vs `dc`) |
| PRISM | `prism.publicationName`, `prism.volume`, `prism.number`, `prism.startingPage`, `prism.doi`, `prism.issn` | |
| eprints | `eprints.*` | EPrints repositories |
| OpenGraph | `og:title`, `og:type`, `og:url`, `article:published_time`, `article:author` | weak, but good for news and blogs |
| COinS | `span.Z3988[title]` | URL-encoded OpenURL KEV (`rft.atitle`, `rft.jtitle`, `rft.au`, `rft_id=info:doi/…`) |
| unAPI | `link[rel=unapi-server]` + `abbr.unapi-id` | fetch `?id=…&format=…` (MODS, MARCXML, RIS, BibTeX) |
| JSON-LD / schema.org | `script[type="application/ld+json"]` (`ScholarlyArticle`, `Book`, `Dataset`, `Article`) | **Not covered by Zotero's Embedded Metadata.** Folio can do better here, because many repositories (Zenodo, Figshare, Dryad), Google Dataset Search and news sites ship it. |
| Microdata/RDFa schema.org | `itemprop` / `property` | partially covered via RDFa `so:` prefix |
| Signposting / link headers | `<link rel="cite-as">`, `rel="describedby" type="application/x-research-info-systems"`, `rel="item" type="application/pdf"` | increasingly used by repositories (FAIR Signposting). Not handled generically by Zotero. A cheap win for Folio. |

### 3.18 Library catalogs

- Zotero has more than 50 OPAC/discovery translators.
- They typically **fetch the catalog's own MARC or RIS export**:
  - Koha: `opac-export.pl?format=utf8&op=export&bib=<n>` (MARC)
  - Primo: the PNX record via the page's `data-url`, or `showPnx`, then the "Primo Normalized XML" importer
  - WorldCat Discovery: RIS export
  - Others: Aleph, Voyager, Blacklight, BiblioCommons, Encore, Polaris, Aquabrowser, InnoPAC/Sierra, Dynix, VuFind-family pages (via unAPI or COinS)
- **unAPI and COinS cover many catalogs** without a site translator.
- Search translators (Library of Congress ISBN, Open WorldCat, Crossref, PubMed, arXiv, DataCite) resolve identifiers.

---

## 4. Translator kinds and formats

- `translatorType` is a bitmask: **1 = import, 2 = export, 4 = web, 8 = search**. For example, RIS and BibTeX are 3 (import + export), and PubMed, arXiv and WorldCat are 12 (web + search).
- Header fields: `translatorID`, `label`, `creator`, `target` (URL regex for web translators, file extension for import/export), `priority`, `browserSupport` (g=Gecko, c=Chrome, s=Safari, i=Internet Explorer (obsolete), b=bookmarklet, v=translation-server), `configOptions` (`async`, `dataMode: xml/dom | rdf/xml`, `getCollections`), `displayOptions` (`exportCharset`, `exportNotes`, `exportFileData`, `useJournalAbbreviation`), and `lastUpdated`.
- Web translators implement `detectWeb` and `doWeb`. Import translators implement `detectImport` and `doImport`. Export translators implement `doExport`. Search translators implement `detectSearch` and `doSearch`. Translators can chain each other with `loadTranslator`.
- **Repo scale:** about 700 translators, most of them web. They are continuously maintained (several of the files fetched were updated in Nov 2026). Breakage is constant, and community maintenance is the moat.
- **Import formats:** RIS, BibTeX, BibLaTeX (export), CSL JSON, Zotero RDF, Bibliontology RDF, MODS, MARC (binary/UNIMARC), MARCXML, Endnote XML, Refer/BibIX, RefWorks Tagged, Web of Science Tagged / ISI, PubMed XML, Crossref UNIXREF XML, DataCite JSON, OpenAlex JSON, Primo PNX, Citavi 5 XML, CSV (export), TEI (export), Bookmarks HTML, Wikipedia Citation Templates (export), Note HTML and Markdown (export), COinS (export) and others.
- **translation-server** (Node, port 1969) runs the same translators headlessly:
  - `/web` takes a URL in the body. A multiple page returns `300` with `{url, session, items:{key:{title}}}`, and the client POSTs back the subset.
  - `/search` takes an identifier.
  - `/import` and `/export?format=` are also provided.
  - It is AGPL. Wikipedia's Citoid uses it. It doesn't run in the user's session, so it can't reach paywalled content.

---

## 5. Design recommendation: Folio Studio clean-room connector (MV3)

### 5.1 Principles

1. **User-initiated only.** No background crawling. A save starts with a click, the keyboard shortcut or a context-menu action on the current tab. Fetches happen only for the records the user selected, in their own logged-in session, at human-like pace. Never circumvent captchas or access controls. If a challenge appears, stop and ask the user to resolve it in the tab.
2. **Prefer the database's own export over scraping.** Databases provide RIS, BibTeX and tagged export for reference managers. It is the most stable surface and the least likely to violate ToS.
3. **Declarative site adapters over arbitrary code.** Ship adapters as code in the extension bundle (reviewed, so MV3 store policies are met because there is no remote code), or as declarative JSON rules (selectors, URL templates, field maps) that can be updated remotely without `eval`. **Don't download executable code** at run time. That is what forced Zotero into a sandbox-page architecture.
4. **Clean-room discipline.** Engineers implementing adapters may consult public site behavior and this behavioral summary. They must not copy Zotero translator code, regexes or test fixtures. Write adapters from your own inspection of the live sites and keep a provenance note per adapter.

### 5.2 Component layout

```
manifest.json (MV3)
  action + commands (_execute_action: Ctrl/Cmd+Shift+S; add "save-all-on-page": Alt+Shift+S)
  host_permissions: http://127.0.0.1:<FOLIO_PORT>/*  (required)
  optional_host_permissions: https://*/*, http://*/*  (request per-site at first use, or all at onboarding)
  permissions: activeTab, scripting, storage, contextMenus, cookies, offscreen, webNavigation, alarms
  (webRequest only if you implement proxy auto-detection, declarativeNetRequest only if you redirect)

service_worker.js     - state machine per save job, Folio bridge client, download queue, icon/menus
content/detect.js     - injected (static, document_idle) on all pages: cheap detectors -> page descriptor
content/extract.js    - injected on demand (scripting.executeScript) at save time
content/ui/*          - Shadow-DOM popup: target picker, tags, Select Items list, progress rows
offscreen.html        - DOMParser/XML parsing of fetched record pages and RIS/BibTeX parsing (if not done in content)
adapters/             - per-site modules: ebscohost, ebsco-research, proquest, wos, scopus, jstor, sciencedirect,
                        wiley/atypon (tandf, sage), springer, pubmed, arxiv, ssrn, gscholar
extractors/           - generic: highwire, bepress, dc, prism, eprints, og, coins, unapi, jsonld, signposting, doi-scan
parsers/              - RIS, BibTeX, WoS-tagged, MARCXML, PubMed XML, CSL-JSON (own implementations or MIT libs)
```

**Detection pipeline.** It runs in the content script, re-runs on SPA navigation, and uses a debounced MutationObserver on a container the adapter declares.

1. URL-pattern match to an adapter. Patterns must be **host-agnostic for paths** so they work through EZproxy-rewritten hosts. Match on path plus DOM fingerprints, not on `ebscohost.com`.
2. The adapter reports `single(type)`, `multiple(n)` or none.
3. If none matched, run generic extractors. Highwire, JSON-LD, COinS, unAPI, Signposting, DOI scan.
4. Report to the service worker, which sets the icon (item type, stack for multiple, PDF, generic page) and builds the context menu ("Save with <adapter>", "Save as generic metadata", "Save via DOI", "Save as web page", "Save PDF only").

### 5.3 Multi-item batch flow (EBSCOhost first)

1. **Select.** The content script lists the result rows as key → {title, hints}. Hints are row-level data that cost nothing: accession number/db/tag from data attributes, PDF/HTML full-text availability and publication type. The rows render in a Shadow-DOM Select dialog with checkboxes, "select all on page" and a count. Folio's improvement: optionally **advance pages** only when the user explicitly clicks "add next page", and never auto-crawl.
2. **Plan.** For each selected row, the adapter returns a fetch plan with metadata requests (export URLs) and PDF resolution steps.
3. **Fetch metadata in the page's origin.** Run the fetches **from the content script** with `credentials: 'include'`. Same-origin requests, including proxied hosts, automatically send first-party session and proxy cookies and pass CORS trivially.
   - **EBSCOhost classic:** for each record, get `sid`/`vid`/`bdata` from the results page form, then GET the record's RIS through the site's export/delivery endpoint. Use the results-row folder data if present, which avoids loading the detail page and saves one request per record. Otherwise load the detail page and read the record descriptor.
   - **EBSCO research.ebsco.com:** GET the RIS link-processor endpoint per recordId/opid, then GET the viewer details JSON for links.
   - Wherever the database offers **batch export** (WoS, up to 50 per request; Scopus `eids[]`; PubMed `efetch id=list`; arXiv `id_list`), use one request per batch.
4. **Parse** RIS, BibTeX or tagged formats into Folio's CSL-JSON-like model. Apply per-adapter fixups: caps normalization, DOI tag variants (`DO`/`DI`/`L3`), journal tag variants (`JO`/`JF`/`J1`/`T2`), seasons, and stripping database annotations.
5. **Post metadata to Folio** immediately, one call per batch, so the user sees items appear. Then resolve PDFs.
6. **PDF resolution, in the page session.**
   - Find the URL: the adapter's PDF step, the EBSCO pdfviewer page, or the EBSCO links JSON. Generic fallbacks are `citation_pdf_url` and Signposting `rel=item`.
   - **Download from the content script when same-origin.** This is the most reliable way to send session cookies. Otherwise download from the service worker. Extension fetches with host permission are treated as same-site in Chrome, so SameSite=Lax cookies are sent. Partitioned (CHIPS) cookies **aren't** sent. If needed, read them with `chrome.cookies.getAll({url, partitionKey:{topLevelSite}})` and set them manually, which Zotero does. That requires the `cookies` permission and is worth documenting to users.
   - **Validate:** check the `%PDF-` magic bytes and Content-Type. If the response is HTML, treat it as a login or challenge wall. Show "Open PDF in tab to finish", and once the user resolves it, retry once. Don't auto-solve and don't use hidden iframes.
   - **Transfer to Folio:** stream the bytes to `POST /folio/attachments?job=…&item=…` from wherever they were fetched. Content-script fetches to `127.0.0.1` are blocked by the page's CSP and by Chrome's Private/Local Network Access, so relay through the service worker:
     - Under about 32 MB, send them as a transferable over `chrome.runtime` messaging. Chrome messaging is JSON-only, so either base64-encode in chunks or hand the content script a Blob URL. The best route is a port with chunked base64, or an offscreen document plus `URL.createObjectURL`.
     - Alternatively, have the content script fetch the PDF URL as a blob, then give the SW the URL and let the SW re-download it with cookies. That's simpler but costs two downloads.
     - **Recommended:** same-origin PDF → content script fetch → chunked port transfer (1 MB chunks) → SW → Folio. Cross-origin PDF (publisher CDN) → SW fetch → Folio.
7. **Progress and editing.** The popup shows per-item metadata and PDF states. Target collection and tags can be changed mid-job (Zotero's `updateSession` pattern). Folio applies changes to all items in the job, including those still arriving.
8. **Pacing:**
   - Concurrency 1–2 per host.
   - A **1–2 s jittered delay** between record fetches by default, with per-adapter overrides: Google Scholar ≥ 2 s per request and an advisory banner, Scopus 0.5 s, arXiv 3 s for API calls.
   - A per-job cap with confirmation above it (for example, "You selected 120 records; EBSCO may throttle. Continue at a slower pace?").
   - Exponential backoff on 429/503, and abort the job if a captcha or interstitial is detected.
   - Prefer a database's batch export when the user selects more than N records.

### 5.4 Folio desktop bridge API (proposed; clean, token-authenticated)

| Endpoint | Purpose |
|---|---|
| `GET /folio/v1/status` | alive check; returns version, capabilities, settings (`autoSnapshot`, `downloadPdfs`) and current target |
| `GET /folio/v1/targets` | libraries, collections and recent targets, plus the tag vocabulary for autocomplete |
| `POST /folio/v1/jobs` | create job `{jobId (client UUID), sourceUrl, adapter, target?, tags?}` (idempotent on jobId) |
| `POST /folio/v1/jobs/{id}/items` | batch upsert `{items:[{clientKey, type, fields…, creators, identifiers{doi,pmid,isbn,an}, sourceUrl, raw:{format:"ris", text}}]}`. Return `{clientKey → folioId, duplicateOf?}` and **dedupe by DOI/PMID/AN server-side** |
| `PUT /folio/v1/jobs/{id}/items/{clientKey}/attachments` | raw body with `Content-Type`, header `X-Folio-Meta` (JSON, title, sourceUrl, sha256), or chunked upload `?offset=` |
| `PATCH /folio/v1/jobs/{id}` | change target, tags or note for the whole job |
| `POST /folio/v1/jobs/{id}/snapshot` | single-page HTML snapshot (optional, single-item saves only) |
| `POST /folio/v1/import` | raw RIS or BibTeX file the user opened in the browser |
| `POST /folio/v1/resolve` | optional: the desktop resolves an OA PDF or metadata by DOI (Unpaywall, Crossref, OpenAlex) when the browser download failed |

Security:
- Require `Authorization: Bearer <per-install token>`, delivered to the extension through a one-time pairing flow: the desktop shows a code, or the extension opens `folio://pair?...`.
- **Reject any request with an `Origin` header that isn't `chrome-extension://<your-id>` or `moz-extension://…`.**
- Answer CORS preflight only for the extension origin.
- Bind to 127.0.0.1 only. Cap body size. Treat the extension as untrusted input, so sanitize HTML snapshots and validate PDFs.

When Folio desktop isn't running, there are two options:
- Queue jobs (metadata only) in `chrome.storage.local` with a size cap, and flush on reconnect. PDFs can't be queued cheaply.
- Or offer a "Launch Folio" deep link (`folio://`). Recommended: queue metadata and re-fetch PDFs on flush if their URLs are stable. EBSCO PDF URLs are signed and short-lived, so they can't be re-fetched. Tell the user.

### 5.5 Pitfalls checklist

- **MV3 service-worker lifetime.** The SW is killed after about 30 s idle and its in-memory state is lost. Persist job state in `chrome.storage.session`, keep long jobs driven from the **content script**, which lives as long as the tab, or keep an open `runtime.Port` (an active port plus messages extends lifetime). Use `chrome.alarms` for retry backoff. Make every step idempotent (jobId plus clientKey).
- **No DOMParser in the SW.** Parse HTML and XML in the content script or an offscreen document.
- **No remote code in MV3.** Adapters ship in the package, or as declarative JSON rules interpreted by the bundled code. Updating JSON rules from your server is allowed. Fetching JS isn't.
- **CORS:**
  - Content-script fetches follow the **page's** CORS. Cross-origin publisher or CDN PDFs from a content script will fail unless they send CORS headers, so route those through the SW with host permission.
  - Same-origin export endpoints (EBSCO, ProQuest, WoS, JSTOR) work from the content script.
- **Local network access:** Chrome's Private/Local Network Access blocks or prompts for public-site → localhost requests. Make all Folio calls from the SW (an extension origin with host permission for 127.0.0.1), never from page or content-script context.
- **Cookies:**
  - Third-party-cookie phase-out and CHIPS partitioning mean SW fetches can miss session cookies. Firefox Total Cookie Protection and FPI isolate cookies too.
  - Prefer content-script same-origin fetches. Otherwise read cookies with the `cookies` API (with `partitionKey`) and attach them manually. Safari needs content-script fetching.
- **Proxied sessions (EZproxy, OpenAthens):**
  - Adapters must match by path and DOM, not hostname. Relative URLs resolve against the proxied origin automatically.
  - Store **de-proxied canonical URLs** in Folio, with a known-proxy rewrite table learned the way Zotero does: the `Server: EZproxy` header plus `login?qurl=`, the HttpsHyphens host mapping, or user-entered templates.
  - Auto-redirect through the proxy is a nice-to-have. It requires `webRequest`/`webNavigation` and loop protection, so ship it later.
- **Session-bound PDF URLs** (EBSCO, ScienceDirect, ProQuest) expire within minutes. Download right after resolution, not in a deferred queue.
- **Wrong-PDF bug:** EBSCO can serve the previously viewed PDF. Verify the PDF matches the record (title or DOI in the first page text, or the viewer's record index) before attaching.
- **Rate limits and lockouts:** Google Scholar (captcha), ProQuest, WoS and ScienceDirect will lock an institution's IP or account for automated-looking bursts. That harms the user's institution, not just the user. Keep conservative defaults, give visible pacing feedback, and cap batches. Never parallelize per host.
- **ToS:** many database licenses (EBSCO, ProQuest, Elsevier, Clarivate) prohibit "systematic downloading" and robots, and allow individual use. Design so that every fetch maps to a user-selected record, and expose no unattended or bulk-crawl mode. Use official batch export where it exists. Document this in the privacy policy and Chrome Web Store listing ("single purpose: save the citations you select").
- **Store review:** broad `<all_urls>` host permissions draw scrutiny. Use static `content_scripts` only for a tiny detector, plus `activeTab` and `optional_host_permissions` requested at first save on each database, or ask once with clear justification.
- **SPA re-detection:** EBSCO research, WoS and Scopus mutate the DOM without navigation. Use `webNavigation.onHistoryStateUpdated` and a MutationObserver on the result container, with debounce.
- **Encoding:** RIS from databases may be Windows-1252 or carry a BOM, BibTeX has LaTeX escapes, and EBSCO titles are sometimes ALL CAPS. Normalize carefully. Non-ASCII titles in HTTP headers need encoding, so use JSON bodies or RFC 2047 or percent-encoding for header metadata.
- **Dedup:** the same article arrives from EBSCO, ProQuest and Google Scholar. Dedupe in the desktop on DOI, then PMID, then the normalized title+year+first-author key. Return `duplicateOf` so the popup can show "already in library" and attach only the missing PDF.

### 5.6 Suggested build order

1. Generic extractors (Highwire `citation_*`, JSON-LD, COinS, DOI scan, Signposting, `citation_pdf_url`) plus the bridge API and popup. This covers most publisher sites (Springer, SAGE, T&F, Wiley, OJS, repositories) for single items.
2. **EBSCOhost classic and EBSCO research** adapters: multi-select, RIS export per record, PDF via viewer, pacing.
3. Atypon `downloadCitation` family (Wiley, T&F, SAGE and others), ScienceDirect RIS, Springer RIS.
4. ProQuest (details-table scrape), JSTOR (RIS), WoS (tagged batch export), Scopus (RIS export), PubMed (efetch batch), arXiv (API batch).
5. Google Scholar, last and conservative: resolve via DOI or arXiv first, and use Scholar BibTeX only with at least 2 s spacing and a captcha stop.
6. EZproxy detection, de-proxying and optional redirect. RIS/BibTeX file-open import interception.
