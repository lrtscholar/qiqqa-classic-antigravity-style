# Folio Studio Browser Capture Extension (Manifest V3)

Clean-sheet, MIT-licensed browser connector compatible with **Chrome, Edge, Brave, and Firefox** that extracts academic bibliographic metadata (Highwire Press `citation_*`, Dublin Core `DC.*`, PRISM, DOI, arXiv, and PDF links) from publisher pages and sends it to Folio Studio's local HTTP connector (`http://127.0.0.1:23119/connector/saveItems`).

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

## 3. Load Temporarily in Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and select `extensions/browser-capture/manifest.json`.

## Wire Protocol
- `GET http://127.0.0.1:23119/connector/ping` → `200 OK {"status":"ok","app":"folio-studio"}`
- `POST http://127.0.0.1:23119/connector/saveItems` → Zotero Connector compatible JSON (`{"items":[...]}`) persisted directly into Folio Studio's SQLite library + Tantivy index + CRDT op-log.
