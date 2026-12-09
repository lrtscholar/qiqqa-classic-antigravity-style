# Folio Studio Browser Capture Extension (Manifest V3)

Clean-sheet, MIT-licensed browser extension compatible with **Chrome, Edge, Brave, and Firefox** that extracts academic bibliographic metadata (Highwire Press `citation_*`, Dublin Core `DC.*`, PRISM, DOI, arXiv, and PDF links) from publisher pages and sends it to Folio Studio's local HTTP connector (`http://127.0.0.1:23119/connector/saveItems`).

## 1. Start Folio Studio's Local Connector
```bash
# Run headless CLI connector (or launch Folio Studio Desktop)
folio-cli --studio ./my-studio connector --bind 127.0.0.1:23119
```

## 2. Load Unpacked in Chrome / Edge / Brave
1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select this `extensions/browser-capture/` directory.
4. Visit any academic article page (arXiv, Nature, Springer, IEEE, ACM, PubMed, ScienceDirect) and click the **Folio Capture** toolbar icon.

## 3. Paste the connector token
Folio Studio saves a page only when the extension sends the per-install connector token, so websites and other programs cannot write into your library.
1. In Folio Studio open **Configuration** (Shift+F1), section **5. Network, university proxy and browser capture**, and press **Copy** next to *Connector token*. The headless CLI prints the token when it starts.
2. Click the extension icon, open **Connector token**, paste it and press **Save token and check**.
3. **New token** in Folio Studio replaces the token; paste the new one into the extension.

The Zotero Connector cannot send a token. Folio Studio refuses it unless you tick *Also accept the Zotero Connector* in the same section.

## 4. Saving the PDF too
With **Also save the PDF** ticked (the default), the extension downloads the article's PDF from the page's `citation_pdf_url` (or the open tab, when you are viewing a PDF) using your own browser session, so your library or publisher login applies. Folio Studio stores it only if it really is a PDF (at most 36 MB); a sign-in page served instead is refused and the popup says that only the reference was saved.

## 5. Load Temporarily in Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and select `extensions/browser-capture/manifest.json`.

## Wire Protocol
- `GET http://127.0.0.1:23119/connector/ping` with `X-Folio-Token` → `200 OK {"status":"ok","engine":"folio-studio","version":"…","tokenAccepted":true|false}`
- `POST http://127.0.0.1:23119/connector/saveItems` with `X-Folio-Connector: 1`, `X-Folio-Token` and a JSON body (`{"items":[...]}`, Zotero item shape; an item may carry `pdfBase64`, the base64 of its PDF; at most 48 MB per request) → `201 Created {"saved":n,"doc_ids":[…],"pdfs_attached":n,"pdfs_refused":n}`, persisted into Folio Studio's SQLite library, search index and op-log.
- Refusals: `403` for website origins, `400` without the connector header or a JSON body, `401` without a valid token.
