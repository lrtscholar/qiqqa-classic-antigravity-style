# Folio Studio vs Zotero: feature-by-feature gap matrix

Date: 10 December 2026. Compared: Zotero 10.0.10 (current) plus the Zotero 11 beta, the Zotero Connector, the translator repository, and about 90 popular plugins, against Folio Studio v2.0 (branch release/v2.0).

How to read the status column:
- **Ahead**: Folio already does more than Zotero.
- **Par**: roughly equal.
- **Partial**: Folio has part of it.
- **Missing**: Folio lacks it.

Lanes Z1–Z8 are the proposed parallel build lanes (see the end). Priority: **P1** = build now, **P2** = build in this mission if time allows, **P3** = later or needs your decision.

Licensing rule for every lane: Zotero, its translators and most plugins are AGPL or GPL. We study behavior and write our own code. Nothing is copied.

---

## 1. Browser connector and batch saving (your EBSCOhost example)

| Zotero feature | Folio today | Status | How Folio surpasses it | Lane | Pri |
|---|---|---|---|---|---|
| Detects the page type on every site (single item, multiple results, PDF, web page) and shows it on the toolbar icon | Extension reads one page's embedded metadata; no detection of result lists | Partial | Icon shows a count badge ("12 results") and the database name | Z1 | P1 |
| "Select items" dialog to save many results from one search page (EBSCOhost, ProQuest, JSTOR, WoS, Scopus, PubMed, Google Scholar) | Saves one item per page | Missing | Batch picker with select-all, "skip items already in my library" (DOI and title match before saving), per-item PDF yes/no, live progress, retry of failures | Z1 | P1 |
| EBSCOhost classic: exports each selected record as RIS, then fetches the PDF from EBSCO's viewer in your logged-in session | None | Missing | Clean-room adapters for EBSCOhost classic and the new research.ebsco.com, paced 1–2 s with jitter so institutions do not lock you out, all-pages mode for result lists | Z1 | P1 |
| ~600 site translators | None | Missing | Adapters for the 12 highest-value databases (EBSCO ×2, ProQuest, JSTOR, WoS, Scopus, PubMed, Google Scholar, ScienceDirect, Wiley/T&F/SAGE family, SpringerLink, arXiv, SSRN), then a generic "database export link" adapter | Z1 | P1 |
| Generic metadata fallback (citation_*, Dublin Core, PRISM, COinS, unAPI, DOI) | Has citation_*, Dublin Core, PRISM, JSON-LD, arXiv | Partial | Add COinS, unAPI, Signposting and DOI-in-text; Zotero reads neither JSON-LD nor Signposting, so Folio covers more pages | Z1 | P1 |
| Downloads PDFs with your browser session (paywalled but subscribed), Referer and partitioned cookies, falls back on bot checks | Single-page PDF download in session | Partial | Same for every item in a batch, with a %PDF check and a "PDF needs your click" queue instead of failing silently | Z1 | P1 |
| Save to a chosen collection with tags and a note from the popup, and change it while saving | Not available | Missing | Popup picks collection, tags, reading stage and a note; can retarget the whole batch mid-save | Z1+Z2 | P1 |
| Web page snapshot (SingleFile) | None | Missing | Snapshot as a stored HTML attachment, readable and highlightable in Folio | Z3 | P2 |
| EZproxy / OpenAthens detection and auto-redirect | One EZproxy prefix used only for DOI links | Partial | Proxy rules learned from your visits, used by the connector, Find Full Text and DOI links | Z1 | P2 |
| Connector protocol on port 23119 (ping, saveItems, saveAttachment, saveSnapshot, getSelectedCollection, updateSession, sessionProgress…) | Port 23119, only ping and saveItems, but token-protected (Zotero has no token) | Partial | Add the missing endpoints with Folio's token kept | Z1 | P1 |

## 2. Library organisation

| Zotero feature | Folio today | Status | How Folio surpasses it | Lane | Pri |
|---|---|---|---|---|---|
| Manual, nested collections; an item can sit in many collections | None (nested tags and smart collections stand in) | Missing | Real nested collections synced through the op-log, drag and drop, plus "Show items from subcollections" | Z2 | P1 |
| Unfiled, Duplicate Items, Retracted Items, Recently Read, My Publications | Recent/Starred/Unread/Annotated smart collections; duplicates tool | Partial | Add Unfiled, Duplicates, Retracted and Trash as special views | Z2 | P1 |
| Trash with restore and auto-empty after N days | Soft delete only, no UI | Missing | Trash view with restore, empty, and an auto-empty setting | Z2 | P1 |
| Related items (two-way links) | None in UI | Missing | Two-way related links plus automatic "cites / cited by" related links | Z2 | P2 |
| Saved searches | Smart collections (query, facets, sort) | Ahead | Keep; add them to the collection tree | Z2 | P1 |
| Tag selector with 9 coloured tags, emoji tags, automatic tags toggle | Tags, nested tags, AutoTags | Partial | Coloured and emoji tags with keys 1–9, show/hide automatic tags | Z2 | P2 |
| 37 item types, type-specific fields, creator roles (editor, translator…) | 9 BibTeX types, one author string, year only | Missing | Full CSL item-type and field model with creator roles and full dates, mapped losslessly to BibTeX/RIS/CSL | Z2 | P1 |
| Columns: Item type, Date, Publisher, Journal abbr, Language, Extra, Date modified, Notes count, Attachments, Citation key… | 12 columns | Partial | All Zotero columns plus citation count, annotation count, file size, retraction flag, reading stage, last read | Z2 | P1 |
| Batch edit of fields across selected items (Zotero 10) | Ctrl+E batch edit exists | Par | Keep | — | — |
| Group libraries with members and permissions, hosted sync | Multiple local libraries, encrypted LAN sync, cloud-folder sync | Partial | Out of scope for a one-person, local-first app for now | — | P3 |

## 3. Metadata quality

| Zotero feature | Folio today | Status | How Folio surpasses it | Lane | Pri |
|---|---|---|---|---|---|
| Retrieve metadata for a dropped PDF | DOI/title look-up with strict confirmation rules | Ahead | Keep | — | — |
| Duplicate detection and field-by-field merge | BLAKE3 + SimHash near-duplicates, merge that never loses files | Ahead | Add "not duplicates" list and duplicate check at connector save time | Z2 | P2 |
| Retraction Watch alerts on items | None | Missing | Check DOIs against the open Retraction Watch data in Crossref, offline cache, banner on the item and in the reader, also checks items you cite | Z2 | P1 |
| Linter-style fixes (sentence case, journal abbreviations, page normalisation) — plugin | BibTeX linter | Partial | Extend the linter with sentence/title case and ISO-4 abbreviations | Z4 | P2 |
| Preprint → published upgrade — plugin | None | Missing | Detect a published version of an arXiv/SSRN item and upgrade it in place | Z2 | P3 |

## 4. Attachments and files

| Zotero feature | Folio today | Status | How Folio surpasses it | Lane | Pri |
|---|---|---|---|---|---|
| Several attachments and child notes per item (PDF, supplement, snapshot) | One file per document | Missing | Several attachments per item, one marked primary | Z3 | P1 |
| Linked files with a base directory | Stored only (content-addressed) | Missing | Linked files with a base directory, re-link on move, plus Attanger-style "stored + organised mirror copy" | Z3 | P2 |
| Rename files from metadata with a template | Pattern only on export | Partial | Template rename on save and after metadata edits, with preview and undo | Z3 | P1 |
| Find Full Text for existing items (DOI, URL, Unpaywall, custom resolvers) | OA fetch only when adding from Journal Watch | Partial | "Find Full Text" for one or many items: OpenAlex, Unpaywall, publisher links, your proxy, custom resolvers, with a results report | Z3 | P1 |
| Show file, rename, convert linked↔stored, delete with files | Partial | Partial | Full Manage Attachments menu plus an integrity scanner (missing files, orphans, sizes) | Z3 | P2 |

## 5. Reader

| Zotero feature | Folio today | Status | How Folio surpasses it | Lane | Pri |
|---|---|---|---|---|---|
| Highlight, underline, note, text, area image, ink, eraser | All of these plus strikethrough, squiggly, callouts, equation crop, lasso | Ahead | Keep | — | — |
| Sidebar: annotations list with search and filter by tag, colour, author | Annotation report, no filterable sidebar list | Partial | Filterable annotations sidebar | Z5 | P1 |
| Sidebar: thumbnails (rotate, delete pages) and outline (searchable) | None | Missing | Thumbnails and the PDF's outline, plus an editable outline for PDFs that have none | Z5 | P1 |
| Hover previews for citations and figures | Portals with smart jump | Ahead | Keep | — | — |
| Import annotations already in the PDF; export a PDF with annotations; print with annotations | Not available | Missing | Import embedded annotations, export an annotated PDF, print with annotations | Z5 | P1 |
| Add annotation to a note; copy a link to an annotation | folio:clip flows | Partial | "Add to note" and copy-link to an annotation | Z5 | P2 |
| Reading mode, Read Aloud (Zotero 9), themes, split view | TTS follow-along, themes, multi-pane split, book spread | Ahead | Keep | — | — |
| Translate selection (most-starred plugin, 12k stars) | Local LLM copilot | Partial | Translate selection, annotation and abstract with the local model | Z5 | P2 |
| References panel in the reader (plugin) | Portals and citation galaxy | Partial | Reader panel listing the paper's references with "in library" marks and one-click add | Z5 | P2 |

## 6. Citing and writing

| Zotero feature | Folio today | Status | How Folio surpasses it | Lane | Pri |
|---|---|---|---|---|---|
| Any of ~10,000 CSL styles; style manager; install from file/URL | Two built-in styles, hand-written APA/AMJ/Chicago/Harvard/IEEE/Nature | Missing | Real CSL engine (hayagriva/citationberg already in the tree) with style install from file or URL and a style manager | Z4 | P1 |
| Create Bibliography dialog (style, locale, output mode, format) | Clipboard Stack, InCite | Partial | Dialog with live preview | Z4 | P1 |
| Quick Copy (Ctrl+Shift+C / A) and drag to a document | Clipboard Stack with 9 formats | Ahead | Add drag-to-document | Z4 | P2 |
| Word and LibreOffice plugins with live citations, Google Docs | .docx post-processing and an in-app writer | Missing | Word add-in with live fields; large job | Z4 | P3 |
| Better BibTeX: stable citekeys, auto-export .bib on change, pull URL, cite-as-you-write | Citekey patterns | Partial | Auto-export .bib/CSL-JSON per collection on change, pull URL on the local server, cite-as-you-write picker for Pandoc/LaTeX/Typst | Z4 | P1 |
| Scan a LaTeX .aux file into a collection — plugin | None | Missing | Import an .aux or Markdown manuscript, list missing citations | Z4 | P2 |

## 7. Search

| Zotero feature | Folio today | Status | How Folio surpasses it | Lane | Pri |
|---|---|---|---|---|---|
| Quick search: Title/Creator/Year, All fields & tags, Everything (full text) | Lucene-style query box; does not search PDF text in the list | Partial | Wire the existing full-text + semantic index into the library search box ("Everything" mode) | Z6 | P1 |
| Advanced search with nested condition groups (Zotero 10) | Query language only | Partial | Visual condition builder that writes the same query language | Z6 | P2 |

## 8. Feeds, sync and integrations

| Zotero feature | Folio today | Status | How Folio surpasses it | Lane | Pri |
|---|---|---|---|---|---|
| RSS/Atom feeds with read/unread, add to library | Journal Radar (Crossref/OpenAlex), triage keys, digest | Partial | Add RSS/Atom feeds into Journal Radar | Z6 | P2 |
| OpenURL / library resolver lookup | None | Missing | OpenURL resolver setting and "Library lookup" menu | Z6 | P2 |
| Local HTTP API (read access for scripts and tools) | Connector only | Missing | Token-protected local read API and an MCP server, so Claude or other tools can search your library (top 2025–26 plugin trend) | Z6 | P2 |
| Plugin system | None | Missing | Later; a scripting/automation layer (Actions & Tags idea) first | — | P3 |
| WebDAV file sync | LAN + cloud-folder | Partial | Not planned | — | P3 |

## 9. Switching from Zotero

| Zotero feature | Folio today | Status | How Folio surpasses it | Lane | Pri |
|---|---|---|---|---|---|
| — (Zotero user's data) | Zotero importer keeps only a few fields; collections become flat tags; no notes, annotations, linked files or citation keys | Partial | Lossless import: nested collections, all fields and creator roles, child notes, PDF annotations (from zotero.sqlite), linked files, citation keys, saved searches, related items | Z7 | P1 |
| Familiar three-pane window (collections tree / items with child rows / item pane sections) | Cards or table view; Zotero keymap preset | Partial | Optional "Zotero-familiar" layout, off by default, switchable in Configuration | Z7 | P1 |

## 10. Where Folio is already ahead (keep and advertise)
Local AI copilot with grounded answers; review lab (screening, PRISMA, risk of bias, meta-analysis); Notion-style databases and Markdown vault; ink notebooks; Anki/FSRS study; Journal Radar; citation galaxy; split workspace; OCR including Deep OCR; encrypted LAN sync; 200+ themes; Classic Qiqqa import.

---

## Proposed lanes (each with its own judge, as in v2.0)

- **Z1 Connector and batch capture** — multi-item picker, EBSCOhost classic and new, 10 more database adapters, generic export-link adapter, COinS/unAPI/Signposting, batch PDF download in session, new token-protected endpoints, proxy detection.
- **Z2 Library model** — nested collections (op-log synced), Unfiled/Duplicates/Retracted/Trash views, item types and creator roles, Zotero columns, coloured tags, Retraction Watch check, related items.
- **Z3 Attachments** — several attachments per item, rename from template, Find Full Text for existing items, snapshots, linked files.
- **Z4 Citing** — real CSL styles with a style manager, Create Bibliography dialog, auto-export .bib and pull URL, cite-as-you-write, .aux scan, linter additions.
- **Z5 Reader** — annotations sidebar, thumbnails and outline, PDF annotation import/export/print, add-to-note, references panel, translate selection.
- **Z6 Search and integrations** — full-text "Everything" search in the library, condition builder, RSS/Atom, OpenURL, local read API and MCP server.
- **Z7 Switching** — lossless Zotero import and the optional Zotero-familiar layout.

Z1, Z2, Z3 and Z7 share the collection and attachment model, so Z2 lands its data model first and the others build on it.
