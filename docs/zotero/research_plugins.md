# Zotero plugin ecosystem survey: capabilities worth matching

Compiled 2026-12-10. Purpose: list the user-facing capabilities of the popular Zotero plugins, so we can decide which ideas to build ourselves.

## 0. Method, sources and caveats

- **Popularity** comes from the community registry `zotero-chinese/zotero-plugins` (the "Zotero Plugin Market", `gh-pages/dist/plugins.json`). I fetched it on 2026-12-10. It lists 456 plugins, and its newest release is dated 2026-12-09. "★" means GitHub stars in that snapshot. The registry has no download counts, so I report none. Plugins that are not in the registry are marked "not in registry" and their star counts are unknown.
- **Capabilities** come from each project's README, which I fetched from raw.githubusercontent.com (about 90 repos). I also used the BBT docs on retorque.re, zotfile.com, robustlinks.mementoweb.org, the ResearchRabbit help pages and a Zotero forum thread (all through Exa).
- **Licenses** come from each repo's LICENSE file or package.json. "?" means I could not find a license file.
- Anything marked **[unverified]** comes from prior knowledge, or from a README that did not spell the feature out. Check it before relying on it.
- zotero.org/support/plugins no longer lists plugins. As of 2026-05-05 it says "An official plugin directory is planned" and points to the forums. Several READMEs now link to `zoteroplugins.org/p/<slug>`, which looks like a newer directory **[unverified]**.
- **License warning.** Most of the ecosystem is AGPL-3.0 (everything from windingwind and MuiseDestiny, plus Linter, Zoplicate, Jasminum and others) or GPL-3.0. We study ideas only. Copying code, data files, rule IDs, preference keys or locale strings would make our code a derivative work. *Linter for Zotero* says this outright: its README states that rules, pref keys and data files "copied, paraphrased, translated, renamed or generated with AI assistance" make a derivative work. Our safest references are BBT (MIT), Notero (MIT), ZotCard (MIT), MarkDB-Connect (MIT), Attachment Scanner (MIT), ZotMeta (MIT), the MCP servers (MIT), Chartero (Apache-2.0) and the MPL-2.0 projects (DOI Manager, Zutilo, the Citation Counts family, Inspire). Even for these we reimplement rather than copy.

### Zotero's own features (the bar a plugin must clear)
Several famous plugins have been overtaken by Zotero itself. A competing product has to match these native features first:
- **Zotero 7 (Aug 2024):**
  - native dark mode, which retired Night ("development ceased… Zotero has introduced its own native dark mode in Zotero 7")
  - native attachment preview in the item pane, which archived Zotero PDF Preview
  - native automatic file renaming with a customisable filename template, which ZotMoov points users to instead of its own renaming
  - a native plugin API: custom item-tree columns, item-pane sections and reader hooks, which most of the plugins below now use
- **Zotero 8:** a native **Citation Key** field that syncs. BBT moved its keys into it, the idea of "pinned" keys is gone, and BBT 8.x dropped Zotero 7.
- **Zotero 9, 10 and 11:** more releases. Zotero 11 is in beta, and about 89 registry entries already target it. Zotero 10 has a local API that writes; zotero-mcp notes that "writes go to the running Zotero 10+".
- **Bundled with Zotero:** the Word, LibreOffice and Google Docs integrations (AGPL), and the browser Connector.

---

## 1. Citekeys, LaTeX and writing integration

### Better BibTeX for Zotero (BBT): retorquere/zotero-better-bibtex
**★7,355 · MIT · registry "recommended" · active (v9.0.27; Zotero 8+ only)**
- **Citekeys**
  - Stable, deterministic keys with no clashes. They take the whole library into account, not just the items being exported.
  - Keys stay put when metadata changes. Since Zotero 8 every key is effectively pinned in the native field.
  - **Citekey formula language** (JavaScript-like):
    - *functions* (lowercase, e.g. `auth`, `shorttitle(3,3)`, `year`)
    - *field access* (capitalised, e.g. `Title`)
    - chainable *filters* (`.lower`, `.transliterate`, `.clean`, `.len`, `.select(n)`)
    - quoted literals
    - composition `+`, alternates `||`, conditions `&&`, ternaries `a ? b : c` and length tests `(auth + title) > 1`
    - multiple fallback formulas separated by `;` or `|`
    - `extra('tex.shortauthor')` reads values from the Extra field
  - The default formula is `auth.lower + shorttitle(3,3) + year`; `zotero.clean` reproduces the old Zotero keys.
  - Clashes always get a postfix (a, b, c…, or numeric Zotero-style).
  - "Refresh" regenerates keys after you change the formula. Keys never change silently.
  - Citekey column in the item list.
- **Export**
  - Better BibTeX, Better BibLaTeX, Better CSL-JSON and CSL-YAML translators, with improved field mapping.
  - Converts between Unicode and LaTeX (e.g. `\"{o}`↔`ö`) and between HTML markup and LaTeX (`<i>`→`\emph`/`\mkbibemph`/`\textit`, `<b>`→`\textbf`, `<sup>`/`<sub>`). Literal LaTeX can be passed through with markers.
  - Date handling: keeps "forthcoming" and normalises real dates.
  - Automatic journal abbreviations.
  - Custom BibLaTeX fields through `tex.*` lines in Extra.
- **Auto-export ("Keep updated")**
  - Registers a library, group or collection export to a file and re-runs it when anything changes.
  - Scheduling: **on change / on idle / paused**.
  - Managed in the BBT preferences (remove, or change per-export options).
  - **Git push mode:** run `git config zotero.betterbibtex.push true` in the target repo, and each export does pull, export, add, commit and push. Used for Overleaf and GitHub.
  - The docs describe cloud-sync with direct links and Overleaf's "Add from external URL".
- **Pull export:** `http://127.0.0.1:23119/better-bibtex/collection?/<lib>/<key>.<fmt>`
  - Formats: bib/biblatex, bibtex, json/csljson, yaml, jzon, or any translatorID.
  - Parameters: `exportNotes`, `useJournalAbbreviation`.
  - Works with `\addbibresource[location=remote]{…}` and in Makefiles.
  - The menu item "Download Better BibTeX export…" gives the URL.
- **Cite-as-you-write (CAYW):** `/better-bibtex/cayw`
  - Pops up the Zotero picker.
  - Parameters: `probe`, `format`, `clipboard`, `minimize`, `texstudio`, `selected` (use the current selection without a picker) and `select`.
  - Formats: natbib (`command=`, `citep`/`citet` aliases), biblatex (`autocite` default; starred and `s`-variants), pandoc (`brackets`), MultiMarkdown, asciidoctor-bibtex, **typst**, jupyter, scannable-cite, formatted-citation, formatted-bibliography, `translate`, `json` and **`eta` templates**.
  - Passes along locator, prefix, suffix and suppress-author, with configurable locator abbreviations (`page=`, `Section=sec.`).
  - Documented editor recipes: vim, emacs, Atom, VS Code Citation Picker, Scrivener, Linux scripts, zotero4overleaf, and an Overleaf userscript.
- **Drag-and-drop and Quick Copy** produce `\cite{key}`, `[@key]` or an org-mode link. The cite command is configurable.
- **JSON-RPC** at `/better-bibtex/json-rpc`:
  - `api.ready`
  - `autoexport.add` (creates the collection path if needed)
  - `collection.scanAUX`: reads a LaTeX `.aux` file and fills a collection with the cited items
  - `item.attachments`, `item.bibliography` (CSL style id and locale), `item.citationkey`, `item.collections`, `item.export`, `item.notes`
  - `item.pandoc_filter`
  - `item.regenerate_key`, which returns an old→new map
  - `item.search` (quick search or advanced-search tuples), `user.groups`
  - `viewer.viewPDF(id, page)`
- **Other:** AUX scanning from the UI **[unverified exact menu]**; import of .bib with LaTeX→Unicode.

### zotxt: egh/zotxt
★382 · GPL-3.0. Pandoc integration, Emacs integration (org/markdown citation insertion), and an HTTP API for text-based tools.

### LyZ: wshanks/lyz
★116 · GPL-3.0. Inserts citations into LyX from Zotero, and updates the BibTeX database on insertion and when Zotero items change. Custom key format.

### ODF/DOCX Scan: Juris-M/zotero-odf-scan-plugin
★112 · ISC.
- Converts plain-text citation markers in .odt or .docx files into live Zotero citations.
- Marker types: "Scannable Cite" (drag-and-drop from Zotero) and Pandoc `[@citekey]` using the native Citation Key field.
- Needs the Word or LibreOffice plugin.

### Zotero Word / LibreOffice / Google Docs integration (bundled with Zotero)
AGPL-3.0.
- Live citations and bibliography in the document.
- Talks to the word processor over local web servers (a LibreOffice UNO Java extension; LibreOffice 26.2+ per the README).
- Style switching and document preferences, and a "classic" vs quick-format dialog **[from general knowledge]**.

### Easier Citation: MuiseDestiny/eaiser-citation
★1,292 · AGPL-3.0.
- **Citation grouping:** while you write in Word, gathers every reference cited in the open document into a temporary Zotero collection (the README compares this to EndNote), and adds a "cited" column.
- **Hotkey citation:** select items in Zotero and press `'` to insert the citation at the Word cursor. Windows first; Mac added later.
- Shows Word's citation numbers (e.g. [1]) inside Zotero.

### Batch Citations / WPS Citation / UTS APA 7th (small)
Niche, with ★0–4. Numbered batch citations, WPS Office support, and institution-specific style helpers. Noted only to show there is demand for non-Word editors.

---

## 2. File and attachment management

### ZotFile: jlegewie/zotfile
**★4,377 · GPL-3.0 · unmaintained ("not actively developed"); does not work on Zotero 7+. The ZotFile-Recovery plugin exists to rescue tablet files.**
- **Attach new file:** finds the most recently modified file in a source folder (e.g. Downloads), renames it from the selected item's metadata and attaches it, either stored or moved to a custom location.
- **Batch rename and move** of all attachments of the selected items, following rules.
- **Renaming format** with wildcards:
  - `%a` authors (with maximum author count and an "et al" suffix option), `%b` citekey, `%I` initials, `%F` LastnameF, `%A` first letter of author (for subfolders)
  - `%d %D %L %l` editors
  - `%y` year, `%t` title (truncated at `: . ?`, configurable maximum length), `%T` item type
  - `%j` journal, `%p` publisher, `%w` journal-or-publisher, `%s` journal abbreviation, `%v` volume, `%e` issue, `%f` pages
  - `%c` collection path (subfolders only), `%n` and `%i` for patents
  - **Optional groups** `{-%y}`: the separator is dropped when the field is empty. **Exclusive alternatives** `%s|%j`.
- **User-defined wildcards** through JSON in a hidden preference:
  - map a wildcard to a field name, or to per-item-type fields
  - regex `exec` (with a capture group) and `replace`
  - `toLowerCase`/`toUpperCase`/`trim`
- **Subfolders** in the custom location, built from wildcards such as `/%c` or `/%y/%a`.
- **Tablet sync:**
  - "Send to Tablet" and "Get from Tablet" through a synced folder (Dropbox and the like), with optional tablet subfolders.
  - A saved search for files modified on the tablet.
  - Annotations are extracted automatically when a file comes back.
- **Annotation extraction:** highlights and notes from any PDF into a Zotero note, using pdf.js.
- Restricted file types, and dropping diacritics from names **[unverified: option names]**.

### Zotero Attanger: MuiseDestiny/zotero-attanger
**★1,420 · AGPL-3.0 · active. The main ZotFile successor for Zotero 7–11.**
- **Three work modes:**
  - *Zotero Storage Only*: renaming rules still apply.
  - *External Links*: files move to your own directory and are linked. Personal library only.
  - *Zotero Storage + External Copy*: Zotero keeps the file, and an organised one-way mirror copy is kept outside it.
- **Renaming:**
  - Uses Zotero's native filename template.
  - "Sync attachment title after renaming."
  - Rename-after-edit when the title or authors change, with configurable debounce and delay in milliseconds.
- **Subfolders:** `{{collection}}`, year, item type or a custom template; `/` separates folder levels. A live output-path example is shown.
- **Download folders:** a main folder plus extra folders.
  - "Attach New File" (`Ctrl+I`) attaches the newest download. It can ask before attaching.
  - "**Match Attachment**" (`Ctrl+M`) assigns downloaded PDF or CAJ files to the selected items by filename and/or the **PDF title**. A per-language setting (Never / Except CJK / Always) controls when the PDF title is read.
  - Can delete the source file after import.
- **Automatic processing** of attachments added via Attanger, drag-and-drop or the connector. Can recognise standalone imported PDFs (retrieve metadata).
- **File-type filter** (default `pdf,doc,docx,txt,rtf,djvu,epub`), **remove diacritics**, and three regex lists:
  - keep the old name as a prefix (e.g. `SI1_` + new name)
  - never rename
  - skip automatic processing
- **Commands:** Rename, Rename and Move, Move / Sync External Copy, **Undo Move** (converts back to stored files), "Match Attanger Attachment" (relinks files that already carry the expected name), and "Scan unreferenced PDFs…" in the storage directory.
- **Safety:** a moved file keeps its annotations; empty folders are deleted automatically (optional).
- **Open Using** remembered external apps. Configurable shortcuts. Option to hide notifications.

### ZotMoov: wileyyugioh/zotmoov
**★1,628 · GPL-3.0 · active. The "simple" ZotFile successor.**
- Moves or copies imported attachments into a custom directory, automatically or by right-click.
- Deletes linked files from disk when their attachment is deleted in Zotero.
- Attaches the last-modified file in a folder to the selected item.
- Keeps ZotFile-era links working. Advises using the Linked Attachment Base Directory for multi-device setups.
- Settings document (not fetched): subfolder patterns and file-type filters **[unverified]**.

### Zotero Watch Folder: josesiqueira/zotero-watch-folder
★63 · GPL-3.0 · 2026.
- Auto-imports PDFs dropped into a watched folder, with metadata lookup and a clean filename.
- **Optional two-way mirror between folders and collections**: a new subfolder becomes a subcollection, and renames follow in both directions.
- Content-hash dedupe.
- Three modes, ranging from import-only to delete-capable. Deletions go to a recoverable trash, and large deletions ask first.
- Pauses if the folder disappears (e.g. an unplugged drive).
- Smart rules on title, author, DOI, tags or filename: tag, file into a collection, or skip.
- Storage choice: stored, linked or both.

### Folder Import: retorquere/zotero-folder-import
★499 · license ?. One-time import of a folder tree as a collection hierarchy ("Add files from folder"). Not a watch folder.

### Storage Scanner: retorquere/zotero-storage-scanner
★548 · license ?. Superseded by Attachment Scanner. Background scan that tags items `#broken` (missing file) and `#duplicates` (duplicate attachments).

### Attachment Scanner: SciImage/zotero-attachment-scanner
★137 · MIT.
- Scans all items or the selected items. Tags items with missing attachments, and optionally items with no attachment, duplicate attachments of the same type, or non-file attachments.
- Optional clean-ups:
  - remove "PubMed entry" attachments
  - remove snapshots when a PDF or EPUB exists
  - remove missing attachments (resets each startup for safety)
- **Scans the Linked Attachment Base Directory for orphaned files** and copies the list to the clipboard. It deliberately never deletes them.
- Adds **Attachment Number** and **Total Attachment Size** columns.
- Configurable tag sets, with three presets; retagging needs no rescan.
- Progress window and cancel. Tags update in real time as attachments change.

### Del Item With Attachment: redleafnew/delitemwithatt
★665 · AGPL-3.0.
- Deleting an item or collection also deletes its attachments, linked files included. Linked files are erased permanently, not trashed.
- Submenu: delete item and attachments (`Alt+I`), attachments only (`Alt+A`), snapshots only (`Alt+S`), notes only (`Alt+N`), clear Abstract (`Alt+Z`), clear Extra (`Alt+X`). Keys are customisable through prefs.
- Sets the language field (en-US/zh-CN) from the title. Exports attachments.

### Open PDF: retorquere/zotero-open-pdf
★278 · license ?.
- Right-click "open with the opposite viewer" (internal vs system).
- **User-defined "Open with X" entries** through prefs (`extensions.zotero.alt-open.pdf.with.<name>` = `[Label]/path/to/app @pdf`). Examples: Skim, Preview, Edge, Chrome+Acrobat, sioyek.

### ZoteroQuickLook: mronkko/ZoteroQuickLook
Not in registry · license ? · unmaintained. Space-bar preview of attachments: native QuickLook on macOS, Gloobus or a custom command on Linux, QuickLook/Seer on Windows. Custom viewer command preference.

### Zotero OCR: UB-Mannheim/zotero-ocr
**★847 · AGPL-3.0 · active (Zotero 7–10).**
- Runs Tesseract (with pdftoppm) on the selected PDFs.
- Outputs any of: a new PDF with a text layer (`.ocr.pdf`), a note with the recognised text, and per-page hOCR HTML (the first 5 pages by default).
- Options: Tesseract language/model, **DPI** (default 300), **page segmentation mode**, output as a stored or linked attachment, **overwrite the original PDF**, keep or discard intermediate images and hOCR.
- Creates a parent item when the PDF has none.
- Related newer plugins: RapidOCR for Zotero, AI OCR, OCRFlow and PDF OCR Helper (all with ★≤6).

### Sci-Hub plugin (ethanwillis/zotero-scihub, ★4,216) and Sci-PDF (syt2/zotero-scipdf, ★1,045, AGPL)
**Noted only. We will not implement piracy.** The mechanism matters, though: Sci-PDF writes a resolver into Zotero's documented **custom PDF resolvers** preference (`extensions.zotero.findPDFs.resolvers`) so that "Find Full Text" uses it. The legitimate idea to adopt is **user-configurable open-access and institutional PDF resolvers** (Unpaywall, OpenAlex OA URLs, arXiv, institutional proxy, LibKey).

### Full-text acquisition: zhangyehao/zotero-fulltext-assistant
★256. Batch-fetches full text, checks browser downloads against items, and tracks requests on a Chinese document-delivery site.

---

## 3. Reading and annotation (reader)

### Translate for Zotero (zotero-pdf-translate): windingwind/zotero-pdf-translate
**★12,425 (the most-starred Zotero plugin) · AGPL-3.0 · "recommended" · active (v2.5 beta for Zotero 11)**
- **Where it translates:** text selected in the PDF, EPUB or web-snapshot reader (pop-up and item-pane section); highlight or underline annotations (translation goes to the comment or body, optionally also for annotations synced from other devices); item **titles** (`Ctrl+T`, toggles title translations in the list); **abstracts**; and notes.
- Adds the selection plus its translation to the open note, optionally replacing the original.
- **Concat mode:** hold Ctrl/⌘ to join several selections into one translation.
- **Standalone window** that compares several services side by side; can stay on top.
- **Dictionary mode** for single words, with pronunciation play buttons and optional auto-play.
- Sentence-by-sentence translation (`Shift+P`).
- **Over 30 services:**
  - free: Google, Bing, DeepLX, MyMemory, Youdao, CNKI, Tencent Transmart, Volcengine web
  - keyed: DeepL, Microsoft, Baidu, Aliyun, Tencent, Niu, Caiyun and more
  - self-hosted: LibreTranslate, MTranServer, NLLB, Pot
  - LLMs: GPT, Azure, **any OpenAI-compatible endpoint**, Gemini, Qwen-MT, Claude
- **UI settings:** font size, line height, which item-pane and context-menu elements show, raw/result order, pop-up size memory.
- **Advanced:**
  - strip empty lines and LLM "thinking" text
  - automatically detect the item language
  - a delimiter between text and translation so annotations can be re-translated safely
  - a regex to post-process results
  - batch reset of the title and abstract translation fields
- Stores translated title and abstract in item fields (shown as info rows).

### Zotero PDF2zh: guaguastandup/zotero-pdf2zh
**★8,781 · AGPL-3.0 · active.** Layout-preserving full-PDF translation that produces a translated or bilingual (side-by-side or interleaved) PDF, attached back to the item. It drives a local Python server (pdf2zh / BabelDOC), installed with uv, conda, a Windows exe or Docker. Any OpenAI-compatible LLM can be used. Many translation options **[details in Chinese README, partly skimmed]**.
Related: Immersive Translate/BabelDOC (★373, paid), 超能文献 suppr (★2,021, commercial), Equalang (★407), Interlinear (★119, paragraph-interleaved bilingual reading), zotero-pdf2zh-pro, TeXlate (arXiv LaTeX source → bilingual PDF), HJFY split reader (shows the original and the translated arXiv PDF side by side).

### Ethereal Reference (Zotero Reference): MuiseDestiny/zotero-reference
**★2,849 · AGPL-3.0**
- **Reference panel** in the reader sidebar. It parses the reference list from the PDF or fetches it from an API (sources: PDF, readpaper, Crossref, Semantic Scholar, arXiv). Clicking refresh again switches source. Parsed references are cached; a long press re-parses.
- Ctrl-click parses backwards from the current page (useful for theses).
- Per reference:
  - click copies it with its identifier
  - long press edits it
  - Ctrl-click opens its URL
  - **"+" adds it to the library, in the same collections as the open paper, with a two-way "related" link**; Ctrl-"+" adds it to the collection selected in the main window
  - "−" removes the relation
- **Hover pop-up on in-text citations** showing title and abstract. Sources are switchable; Ctrl+wheel zooms; translation through Translate for Zotero.
- **Split-pane jump:** clicking an internal link (e.g. "Fig 4") opens the target in a split view, so the reading position is not lost.
- "Recommended related" papers from the ReadCube API.
- Settings: auto-fetch on open, item types to exclude, preferred source.

### Weavero: mjthoraval/Weavero
★70 · AGPL-3.0 · 2026; a newer all-in-one navigation plugin.
- **References:** the citation pop-up marks references already in your library and opens them in a tab or window. A References section shows where each reference is cited in the text. A "Citing Papers" section lists the papers in your libraries that cite this one.
- **Links:** clickable links in annotation comments and notes. Copy `zotero://` links to an item, a collection or a **PDF page**; these work without the plugin. **Item Links and Backlinks** sections.
- **Filters:** a funnel next to the search box filters by annotation colour, item or file type, tag, author, collection or "Has DOI". Click includes, Alt-click excludes. A second funnel filters annotations in the reader.
- **Bookmarks:** a bookmarks toolbar for libraries and feeds; per-document bookmarks in the reader; an **editable outline** that marks the current section.
- **Tabs:** pinned tabs, named and coloured tab groups, Split View with Lock Tab, tab sessions, and reader windows with their own tabs. A PDF moves between windows without reloading.
- **Feeds:** a relevance column with an explanation, and an in-library column.
- **Researchers:** records from ORCID and OpenAlex, an academic family tree, and "Citing My Work".
- **Notes:** outline and folding.
- **Default attachment:** choose what double-click opens. The choice is stored as a tag, so it syncs.

### Zotero Reading Flow: Moonweave-Research/zotero-reading-flow
★38 · MIT.
- Reading stages: To Read, Reading, Skimmed, Read. An "Important" flag is separate.
- A manual status can be cleared to return to the automatic status.
- Saves a bookmark position and remembers the last PDF position automatically; "continue from bookmark".
- Columns: Bookmark/Last Viewed, Status, Last PDF Activity, and a combined column. Density options.
- Creates a native **saved search** "Tracked Papers" per library.
- Default status for new papers. Activity statistics.

### Split-View Reader: zerolfl/zotero-split-view-reader
★36 · AGPL-3.0.
- Two PDFs (or the same PDF twice) side by side in one tab.
- A **primary view** that the other pane follows for scroll and zoom; clear it to navigate independently.
- Toolbar: swap, separate into tabs, change PDF, match view, close one pane. Command-palette entries.

### Zotero Focused Mode: dschaehi/Zotero-Focused-Mode
★99 · ISC. One shortcut (F11, or Ctrl+Cmd+F on Mac) hides the tab bar, annotation toolbar and sidebars and goes full-screen.

### Bionic for Zotero: windingwind/bionic-for-zotero
★407 · AGPL-3.0. Bionic-reading rendering in the reader, which bolds the start of each word **[parameters unverified]**.

### ZoTTS: ImperialSquid/zotero-zotts
★212 · AGPL-3.0.
- Text to speech using the system voices.
- What it reads: the selection, from the selection to the end, the selected annotations' text or comments, or the whole paper.
- Shortcuts: speak, pause, cancel, cycle favourite voices. Queueing on or off. Rate, pitch and volume.
- **Substitution rules** for pronunciation.
- Related: OpenReader (★83; more voices, word and sentence highlighting).

### PDF Figure: MuiseDestiny/zotero-figure
★583 · AGPL-3.0.
- Extracts **figures, tables and formulae** from PDFs into a reader sidebar gallery with type filters.
- Copy, save or **pin** an image (zoom up to 6×); edit the caption or fix the crop; add to a note.
- A cross-document **"PDF Figure Library"** with filters (document, year, type, caption) and comparison layouts.
- Optional formula→LaTeX through an LLM (KaTeX preview).
- Can mirror results to Zotero image annotations. Batch analysis.

### Chartero: volatile-static/Chartero
**★520 · Apache-2.0**
- **Records page numbers and timestamps while you read.**
- Recently-read list in the File menu.
- **Reading-progress column.**
- Per-item dashboard that updates live in the reader, plus a multi-item summary (capped by a preference).
- A full "**Overview**" tab with library-wide charts.
- Beside the reader scrollbar: grey blocks for pages read and coloured strips for annotations.
- An **image gallery sidebar** listing every image in the document (click to jump, double-click to copy).
- ZoTracer can import Chartero's history.

### ZoTracer: etShaw-zh/zotracer
★29 · AGPL-3.0.
- A local research-activity history and dashboard: activity records, research interests, connections, milestones, shareable summaries.
- Rebuilds history from the dates items were added; imports Chartero data.
- Optional AI "insights" that send only fragments the user has previewed and approved.
- Backup and merge.

### Other reader plugins
Zotero PDF Background (★270; changes the page background colour), Margin Comments (shows comments in the page margin with leader lines), Annotation Links (cross-links between annotations), Zotero Annotation Markdown (Markdown, LaTeX and Mermaid in comments), Zotero Vim Plus (vim keys in the reader), Cite Preview Resizer, Reference Linker (highlights references already in the library). All have ★≤47.

---

## 4. Notes, cards and PKM integration

### Better Notes for Zotero (BN): windingwind/zotero-better-notes
**★8,517 · AGPL-3.0 · "recommended" · active**
- **Note tabs and windows:** open any number of notes. This replaced the old single "workspace". Layout: outline | editor | context pane (tags, related, **relation graph**, in/outbound links).
- **Magic Key** command palette (`/` or Ctrl+/) inside the editor.
- **Note links:** "Link to" (outbound) and "Mention in" (inbound, inserted into the other note); a link creator dialog; hover with Ctrl to **preview** the linked note; in/outbound link lists, i.e. **bidirectional links**.
- **Note templates:** JavaScript-capable templates that summarise metadata and annotations across several papers, with filters; compare papers section by section; generate content programmatically. A community template gallery with share and import.
- **Markdown sync:** two-way automatic sync between a note and a `.md` file. "Set Auto-Sync" is offered on the first export; sync runs after the editor closes and on a configurable period. A guide covers which Obsidian syntax (wiki links, callouts, embeds) survives the round trip.
- **Export:** a new Zotero note, Markdown (images embedded or linked), **.docx**, **PDF**, or **FreeMind .mm mind map**.
- **Editor extras:** outline view of the note headings (shown as a mind map **[outline/mind-map view per earlier BN versions; unverified for v3.4]**); direct Markdown paste; image resize and preview; **Quick Note** (annotation → note in one click).
- **Integrations:** the Zotero-GPT chat pane inside the note editor. With Actions & Tags: auto-create a note from a template when an item is opened, and auto-sync on open or create.
- **Public API** for other plugins: `workspace`, `sync`, `convert` (lossless note↔HTML↔Markdown↔link↔annotation), `template`, `$export`, `$import`, `editor`, `note`, `relation`.

### ZotCard: 018/zotcard
★649 · MIT.
- **Card note templates** (concept, character, quote cards and so on) written in HTML with `${field}` placeholders and JavaScript expressions (e.g. different text for books). Insert Zotero fields, special characters and emoji.
- Card manager: batch edit, copy, delete, move, print.
- **Random card review** with a reading timer.
- **Card statistics reports:** by category, by tag, and weekly, monthly or yearly.
- Backup, restore and reset of settings. Community template sharing.

### Notero: dvanoni/notero
**★3,278 · MIT · active (v2.1)**
- **Syncs Zotero items to a Notion database.**
  - Set up with Notion OAuth, then use a template or an existing database. Choose which collections to monitor; items sync whenever they change (can be switched off). Collection or item context menu "Sync to Notion".
  - Afterwards the item gets a `notion` tag and a link attachment to its Notion page.
- About 25 Notion properties are mapped: Name (configurable title format), Abstract, Authors, **Citation Key**, Collections (multi-select), Date, Date Added/Modified, DOI, Editors, Extra, File Path, **Full Citation** and **In-Text Citation** (in the Quick Copy style), Item Type, Place, Publication, Proceedings or Series title, Short Title, Tags, Title, URL, Year, and **Zotero URI**.
- **Syncs notes and PDF annotations into the page body.** Auto note sync is optional.
- Also mentioned: page icons and relations to other databases, e.g. Projects **[partly unverified]**.

### Mdnotes: argenos/zotero-mdnotes
★1,400 · GPL-3.0 · **dead (not compatible with Zotero 7)**. Exported item metadata files and notes to Markdown, created a "your own notes" file, batch exported, and used configurable templates and file-naming. It needed ZotFile and BBT. The author points users to Obsidian Zotero Integration.

### MarkDB-Connect: daeh/zotero-markdb-connect
★685 · MIT · Zotero 10.
- Scans a Markdown vault (Obsidian, Logseq, Zettlr) recursively and **adds a coloured tag (`ObsCite`) to every Zotero item that has a reading note**.
- Context menu "jump to the Markdown note", opening in Obsidian or as a file.
- Matches by citekey (from the filename via regex, default `^@(\S+).*\.md$`, from a YAML front-matter key, or from the note body via regex), or by Zotero item key via regex.

### Obsidian Zotero Integration: mgmeyers/obsidian-zotero-integration (an Obsidian plugin)
Not in registry · GPL-3.0. Popularity: one of the most-used Obsidian community plugins **[unverified count]**.
- "Export formats" made of output path, image output path and image base name (templated; images are named `image-<page>-x<..>-y<..>.jpg`), header, annotation and footer templates (Nunjucks), and a bibliography style.
- Extracts highlights, underlines, strikethroughs, notes and **rectangle annotations as images**, using an external native "PDF utility".
- Inserts citations and bibliographies through BBT CAYW. A Data Explorer shows the data available to templates.
- Requires BBT and a Quick Copy style.

### Zotero Bridge: vanakat/zotero-bridge (Obsidian)
Not in registry · MIT.
- Gives other Obsidian plugins an API to Zotero 7's **local API** (port 23119, personal or group library) or to the ZotServer plugin on Zotero 6.
- `search()` opens a picker and returns key, libraryUri, title, shortTitle, date, authors, firstAuthor, creatorSummary and more, for use in Templater scripts.

### Other notes and PKM plugins
- Zotero-Trilium: export to Trilium.
- Scholar Sketch: Markdown notes and whiteboards.
- ZoteroExcalidraw.
- zotero-annotation-manage and Ze Notes: annotation matrices and visualisation.
- Annotation Summary.
- zotero-mindmap.
- zotero-docling and MinerU parsers: PDF → Markdown notes.
- NZBridge: two-way sync with Google NotebookLM.
- Zotodo: Todoist tasks for new papers, with templated task, comment, project, section and due date.

---

## 5. Metadata quality, identifiers and duplicates

### Linter for Zotero (Zotero Format Metadata): northword/zotero-format-metadata
**★1,110 · AGPL-3.0 (with an explicit anti-derivation warning) · active**
- **On import:** a warning when the new item duplicates an existing one; a warning for webpage items whose URL is a journal publisher (a misfired connector); arXiv-URL journal articles flagged to become preprints.
- **Titles:**
  - sentence case for title and short title, with better handling of proper nouns, countries and chemistry than Zotero's built-in casing
  - **rich-text title editing**: toolbar, preview and shortcuts for superscript, subscript, bold, italic and **nocase**
  - **chemical formula correction** (`Cu2O`→Cu<sub>2</sub>O, `Co2+`)
- **Authors:** capitalisation; Chinese pinyin splitting (`Zhang Jianbei`→`Zhang Jian Bei`); planned expansion of initials to full names.
- **Language:** fills the `language` field from the title (tinyld), with a whitelist that is configurable.
- **Journal:** canonical journal names; all-caps → title case with acronyms kept; **ISO 4 abbreviation** from JabRef and Woodward data, otherwise inferred offline from the ISSN LTWA, otherwise the full title.
- **Numbers:** strips leading zeros from issue, pages and volume; fixes page connectors; **fills the page range from the PDF page count**.
- **Theses:** university place from built-in data, full thesis-type names, full-width parentheses in Chinese names.
- **Books:** normalises edition and volume numerals (English, Roman, Chinese ordinals; "first edition"→1).
- **Identifiers:** require DOI, strip DOI prefixes, long DOI, get short DOI.
- **Dates:** normalised format.
- **Metadata update tool** by DOI, arXiv ID and others (CrossRef, Semantic Scholar).

### DOI Manager: bwiernik/zotero-shortdoi
★1,631 · MPL-2.0.
- Get short DOIs, get long DOIs, or "Verify and clean DOIs". Strips `doi:`, `https://doi.org/` and publisher prefixes. **Tags items whose DOI is invalid.**
- Auto-fetches DOIs from CrossRef **[option names unverified]**.

### Other DOI and metadata fetchers
- **Metadata Hunter** (federicotorrielli, ★46, EUPL-1.2):
  - *Find DOIs and abstracts.* DOI lookup goes CrossRef → DBLP → Semantic Scholar → arXiv; abstracts are fetched in parallel from Semantic Scholar, PubMed and OpenAlex.
  - ***Replace preprints with their published versions.*** Creates the published item, moves attachments, notes and annotations onto it, and uses OpenReview BibTeX for venues without DOIs (ICLR, ICML).
  - *Enrich sparse items:* fills missing venue, volume, issue, pages, ISSN, publisher, date, language and URL, and replaces abstracts under 200 characters.
  - Failure tags. Runs on the selection, a collection, a saved search or a library, with shortcuts.
- **ZotMeta** (★224, MIT):
  - Updates article metadata from the DOI (PubMed fallback; lookup order configurable), books from ISBN, and preprints from arXiv.
  - Keeps PMID and PMCID in Extra.
  - **Extracts DOI and arXiv IDs from the PDF full-text cache** when an item has no identifier. Creates parent items for loose PDFs.
  - Batch queue with configurable concurrency and one consolidated progress panel. Optional `ZotMeta: Failed` and `ZotMeta: Skipped` tags. Library statistics.
- **arXiv Workflow** (AllanChain, ★408, AGPL):
  - **Merges a preprint item with its journal-article item**, which Zotero's merge refuses across item types. Keeps the preprint's item ID (so data other plugins store by ID survives), takes the published metadata, and keeps both PDFs.
  - **Chooses which PDF opens by default.**
  - Checks online whether a preprint has been published or updated.
- **PMCID fetcher** (retorquere, ★144): PMCID and PMID for items with a DOI. Auto mode through a hidden preference; optional keyword tags.
- **Zotero TLDR** (syt2, ★61, AGPL): fetches the Semantic Scholar TL;DR for every item automatically and shows it in the item pane.
- Semantic Zotero (S2 reference data), Metadata Scraper, DOI Fix, Zotero Name Normalizer (author-name variants, diacritics, initials; publisher names), Zotitle (title case).

### Jasminum: l0o0/jasminum
**★7,401 · AGPL-3.0 · "recommended" · active (v1.1.x; Zotero 9.0.3+, AI features need Zotero 10)**
- **Chinese metadata** for loose PDFs, from an ordered and toggleable list of sources: PubScholar, NCPSSD, **CNKI**, Yiigle, and **AI recognition** (a vision LLM reads the first pages; used only if the earlier sources fail, unless moved up the list). A candidate picker appears when several results match.
- **Book metadata** from Douban and Wenjin by title.
- **AI endpoint configuration:** OpenAI-compatible, with presets. A connection test sends a test image and checks the text, colour and JSON output. The README states exactly what data is sent.
- **Local attachment matching:** "find attachment in download folder" by title-to-filename similarity. Afterwards the download is moved to `jasminum-backup`, deleted or left alone.
- **PDF bookmarks and outline panels** in the reader sidebar: add from the selection, drag to reorder, keyboard editing (`[`/`]` to change level, `\` for a child). "Save outline to PDF".
- **AI outline recognition:** looks for a table of contents in the first 15 pages (up to 30), calibrates printed page numbers against PDF page numbers, spot-checks positions, and offers a review window.
- Downloads and updates the Chinese translators (translators_CN) and Chinese CSL styles. Tools for language and Chinese name splitting and merging.

### Duplicate handling
- **Zoplicate** (ChenglongMa, ★1,046, AGPL):
  - Detects duplicates **at import time** and asks which copy to keep as the master (newest, oldest, …). Keep this / keep others / keep both.
  - **Auto bulk merge** across the library. When merging, fills empty fields of the kept item from the duplicates.
  - **"They are NOT duplicates"** marking, with export and import of these decisions between devices.
  - Duplicate count shown on the "Duplicate Items" label.
- **Duplicates Merger** (frangoud, ★416, MPL-2.0):
  - Smart merge of the selection, and bulk merge of every duplicate.
  - Options: master = newest or oldest modified; on a type conflict, skip or force the master's type; skip the preview.
- zotero-mcp also exposes duplicate merging to AI agents.

### Author tools
- **Better Authors** (github-young, ★166, AGPL):
  - **Last Author** column (the README notes it is often the most important), **First Author** column.
  - Configurable **Authors List** column: first N authors plus the last, custom separators, a symbol marking the last author (`*` `†` `‡`), and name order (first-last, last-first, or automatic by script).
  - Follows each item type's primary creator type.
- **Author Browser** (StevenGLee, ★36, AGPL):
  - Author list and statistics; opens all items by an author, including aliases.
  - External author search.
  - **Alias manager with auto-merge in stages**: normalised full names, then high-confidence abbreviations, then manual confirmation.

---

## 6. Citation metrics, journal ranking and research integrity

### scite: scitedotai/scite-zotero-plugin
★894 · license ? · active (v2.0.5, Zotero 7+). No account needed.
- Five sortable columns: **Supporting, Contrasting, Mentioning, Total Smart Citations, Total Distinct Citing Publications**. Smart Citations are classified by deep learning on the full text of citing papers.
- "View Scite Report" in the item pane (citation snippets). Refresh tallies from the context menu.

### Citation counts
- **Zotero Citation Counts Manager** (eschnett, ★930, MPL-2.0): counts from Crossref, INSPIRE-HEP and Semantic Scholar (Google Scholar deliberately excluded because of its terms of service). Stored in Extra and date-tagged.
- **Its Zotero 7 fork** (FrLars21, ★231, MPL-2.0): fetches automatically on add; a **sortable "Citation Counts" column**; error report per item; concurrent operations.
- **Citation Tally** (daeh, ★143, AGPL):
  - Shows **Crossref, Semantic Scholar and INSPIRE counts side by side**.
  - Configurable update schedule; "Retally outdated item citations".
  - Adaptive rate limiting with a retry schedule.
  - Stored in Extra so the data syncs. Skips feed items.
- **Google Scholar Citation Count** (justinribeiro, ★439, MPL-2.0; Zotero 10): `GSCC:` in Extra; auto-fetch on add; a **relative-relevance score column**; custom Scholar endpoint; tunable search parameters; reCAPTCHA handling ("the robot problem").
- **Zotero Scholar Citations** (beloglazov → MaxKuehn fork; not in registry; MPL-2.0; **deprecated**): `ZSCC: 0000042` zero-padded so it sorts; a **staleness counter `[s0]`–`[s9]`** that can be searched with `[s`.

### Journal impact and ranking columns
- **Ethereal Style** (MuiseDestiny/ZoteroStyle, **★5,370, AGPL**):
  - **Title column background = reading-time heat map** across the pages of the PDF.
  - **Progress column** showing annotation word count per page.
  - Read and unread items in bold, as in RSS.
  - A separate **Tags column** (coloured tags moved out of the title).
  - A **#Tags column** that renders tags with a prefix (`#`), with exclusion (`~~/`) or a regex capture.
  - A **Publication Tags column** fed by easyScholar, with about 40 ranking datasets: CCF, JCR SCI/SSCI quartiles, SCI IF in 5 bands, JCI, 5-year IF, AHCI, EI, CSSCI, CSCD, PKU core, CAS (中科院) upgraded and base partitions, the **CAS warning list**, **ABS/AJG**, **UTD24**, **FT50**, FMS, and many Chinese university lists. Displayed fields and a **Map** (string or regex rewrite, e.g. `SCIWARN=🚫`) are configurable.
  - **Click-to-rate** star rating.
  - **View Groups**, saved sets of visible columns you can switch quickly.
  - **Nested tags** (a hierarchy that can stand in for collections).
  - **Quick filter by item type** (click the type icon).
  - **Graph view** of related items, an Obsidian-style interactive graph: click a node to locate the item, Ctrl-click an item to locate its node.
  - **PDF styles** (custom reader appearance presets).
  - Refolio (★11) is an open TypeScript fork for Zotero 10.
- **Green Frog / Update IFs** (redleafnew, ★937 / ★390, GPL): update impact factors and ranking tags from easyScholar or JustScience, plus assorted tools **[README in Chinese, skimmed]**.
- **Zotero IF** (qnscholar, ★481): JCR IF (data dated 2026-06-17) and CAS partition (2026-03-24) written into the Library Catalog and Call Number fields. Updates new items automatically.
- Zotero Scholar Rank, CCF Info, CCF Plus, CCF Rank and Publication Rankings (a journal-ranking column): all regional or CS-venue rankings.

### Integrity
- **PubPeer** (PubPeerFoundation, ★223): shows whether references have PubPeer comments.
- **Replication Checker / FReD** (forrtproject, ★12, AGPL, 2026):
  - Checks a library, collection, selection or new items against the FLoRA replication database.
  - Tags replicated or reproduced papers with the outcome, and adds a note listing each replication (authors, year, journal, DOI, outcome).
  - Imports the replication studies into a "FLoRA" collection and links them.
  - **Privacy:** sends only hash fragments of DOIs. Ban list. Works on read-only group libraries.
- Retraction alerts appear in zotero-mcp through scite **[optional]**. Zotero itself has had retraction warnings since 6.0 **[from general knowledge]**.

### Zotero Robust Links: lanl/Zotero-Robust-Links-Extension
Not in registry · ISC-style (LANL) · last docs 2021; Zotero 5 and 6 only.
- **Archives the URL or DOI target of new items** to a web archive (Internet Archive, Archive.today, random, or a default), automatically on add or manually with "Robustify This Resource".
- Adds a "Robust Link" note with the HTML snippet (original URL + memento URL + date).
- Optional export translator for Robust Link HTML. Option "always assume original resource".

---

## 7. Discovery and citation graph

### Cita: diegodlh/zotero-cita
★331 · GPL-3.0 · Wikimedia-funded.
- **Citations tab** per item: add, edit or remove individual cited works; fetch the citation list from **Wikidata, Crossref, Semantic Scholar or OpenAlex**.
- Finds and stores identifiers: DOI, **Wikidata QID**, PMID, S2 CorpusId, OpenAlex key.
- **Two-way sync with Wikidata P2860 "cites work"** (OAuth 2 token, or QuickStatements).
- **Local Citation Network**: a visual graph of citations and **co-authorship** inside the library. Exports JSON to share.
- Citations metadata stored as a note attachment.

### Inciteful: inciteful-xyz/inciteful-zotero-plugin
★308 · AGPL-3.0.
- "Graph Search" from one or more items or collections (opens Inciteful).
- "**Connect Papers**": select two items to find the papers between them (Literature Connector).

### Connected Papers
A MuiseDestiny "zotero-connected-papers" plugin exists, but its author says "not currently open-source, please do not download" (Zotero forums, 2024). **[status unverified]**

### ResearchRabbit
**Not a plugin; it is an external service.**
- Links your Zotero web-library account and imports collections as seeds (free).
- **Two-way collection sync** is part of the paid RR+ tier, which arrived with the October 2025 relaunch tied to Litmaps. Papers, notes and removals travel both ways; deleting in RR sends the item to Zotero's Trash.
- Litmaps also offers Zotero sync.

### Zotero INSPIRE: fkguo/zotero-inspire
★243 · MPL-2.0 · very active (v4.1.2); high-energy physics, but the patterns are general.
- **INSPIRE panel** in the item pane with tabs: **References**, **Cited by**, **Related** (weighted bibliographic coupling plus co-citation re-ranking, with over-generic anchors excluded), **Entry Cited**, **Author Papers**, search and **Favorites**.
- Each entry is marked in-library or not, with one-click import.
- **Citation graph:** one hop, with up to 200 references or citing papers per side. **Academic family tree** of advisors and students.
- **Metadata update** from INSPIRE: full, without abstract, or **citation counts only**.
- **Copy actions:** BibTeX, texkey, recid, link, Markdown link `[texkey](link)`, Zotero select link, and **funding info extracted from the PDF acknowledgments**.
- **arXiv browser window:**
  - Subscriptions (named sets of categories) and a calendar of announcement days, with presets (newest day, last 5 days, this week, **unread days**) and read/unread days.
  - Sort by announcement order, ID or category. Folded abstracts with LaTeX rendering. Filter box. Quick filters (in library, ≤10 authors, published, arXiv only).
  - **In-library marks**, a PDF button, and author hover cards.
  - Batch import that tags the primary category and attaches the arXiv PDF automatically; "add the journal version".
  - "N preprints have no INSPIRE record yet" check.
- Read-only INSPIRE BibTeX export API for external tools.

### Feeds and recommendations
- Paper Feed (AI-ranked new literature).
- Weavero's feed relevance column.
- PapersGPT "Literature Radar".
- Confucius (discovery through OpenAlex).
- seerai (federated scholarly search).

---

## 8. Tagging, automation and UI power tools

### Actions & Tags (formerly "Zotero Tag"): windingwind/zotero-actions-tags
**★2,893 · AGPL-3.0 · active**
- **Event → operation rules ("actions").**
  - Events: `createItem`, `openFile`, `closeTab`, `createAnnotation`, `createNote`, `appendAnnotation`, `appendNote`, `changeAnnotationColor`, `programStartup`, `mainWindowLoad`, `mainWindowUnload`.
  - Operations: `addTag`, `removeTag`, `toggleTag`, `otherAction` (chain other actions), `customScript` (JavaScript run inside Zotero with `item`, `items` and `triggerType`).
- Per action: **custom keyboard shortcut** (recorded from the keyboard) and a **menu label** in the item, collection, Tools, reader or annotation menus. Can be enabled or disabled.
- Built-in example: `/unread` is added on import and removed when the tab closes.
- Community script gallery, reviewed by the maintainer: replace tag, copy item link, auto-generate a note on open, auto-translate new titles and abstracts, and many more.
- Combines with BN, Translate and similar plugins to build workflows.

### Zutilo: wshanks/Zutilo
★1,894 · MPL-2.0 · barely maintained; some shortcuts broken since Zotero 7.
- **Copy, paste and remove sets of tags** between items.
- Relate several selected items in one go.
- Copy items to the clipboard in several formats (Quick Copy alternatives, `zotero://select` links and others **[see docs/COMMANDS.md, unverified list]**).
- **Keyboard shortcuts** for editing items and for focusing or hiding parts of the UI.
- Every menu element can be toggled; commands go either into a submenu or directly into the item menu.
- From general knowledge **[unverified]**: copy and paste creators; modify attachment paths (base-directory relinking); convert linked↔stored; show the attachment file; edit fields in bulk.

### Other tag tools
- Categorial Tags: a `#Category/Tag` column, a tag dialog on `Ctrl+T`, fuzzy and pinyin search.
- Special Tags Column: designated emoji or rating tags shown in their own column.
- Tag Explorer, Tag Fuzzy Search, TagNavigator, HashTags Column, Add Collection Tag (tags new items with the collection name).
- AI tagging: Zotero AI Tags, Semantic Tagger, XT Auto Classifier (an LLM suggests tags and collections), Collection for Zotero (LLM collection suggestions shown in a review dialog).

### Other UI tools
- **Zotero Reading List** (Dominic-DallOsto, ★610, GPL):
  - A **Read Status** column (icon, text or both).
  - `Alt+1…5` sets the status (several items at once); `Alt+0` clears it.
  - **Custom statuses, icons and shortcuts.**
  - **Automatic change when an attachment is opened** (e.g. New→In Progress), and a default status for new items.
- **Pin Items** (★25): per-collection pinning, with a sortable pin column.
- **Annotations Count** column (★42).
- **Zotero Spotlight** (★66, AGPL):
  - A Quick Launch command bar with fuzzy search over items, notes, PDFs, EPUBs, snapshots and annotations, across personal and group libraries.
  - `:col` collection mode, `>tabs` tab switcher, `Tab` opens the selected result's contextual actions, `Ctrl+1..9` opens a result directly, and modified-Enter actions are configurable.
- **Tab Enhance** (★61, AGPL): vertical tab sidebar; persistent, coloured, collapsible tab groups; drag-and-drop; open several items into a group. Better Vertical Tabs and GroupTag are similar.
- **Zotero Syllabus** (★74, AGPL): orders collections into syllabi with classes, reading dates and assignments; reading schedule and annotation feed views; pinning; a personal reading order. Has an API.
- Other small UI plugins: Dual Title (translated title shown on a second row), KeepZotero and Minimize-to-Tray, Zotero Glass and Mica (themes), Zotero Theme.

### Night / dark themes: tefkah/zotero-night
★2,453 · GPL-3.0 · **ceased** because Zotero 7 has native dark mode.
- Nord-based dark UI and **dark PDFs** (two filter themes), with a quick toggle between PDF filters. UI clean-ups and animations.
- Native Zotero now covers the UI. Reader page-colour themes remain a separate idea (see Zotero PDF Background and Ethereal Style's PDF styles).

---

## 9. AI assistants (2024–2026 is the fastest-growing category)

| Plugin | ★ | License | Key capabilities |
|---|---|---|---|
| **Awesome GPT / Zotero GPT** (MuiseDestiny/zotero-gpt) | 7,556 | AGPL (Pro features paid) | Chat with the full text, the selection or notes; summarise, translate, tidy notes; chat pane inside the BN note editor. **[unverified, from the older README]** floating command bar on a shortcut, prompt "tags" with JS templates, embeddings for full-text Q&A. |
| **Zotero Agent / zotero-mcp** (54yyyu) | 6,356 | MIT | MCP server and agent skill. **Search** by title, author, tag, collection, full text or **semantic** (local, OpenAI, Gemini or Ollama embeddings). **Read** metadata, BibTeX, full text, page ranges, and **page images** where text extraction garbles maths or tables. **Annotate**: highlights and area boxes placed on the exact words or figure; notes; extraction. **Write**: add papers by DOI, URL, ISBN, BibTeX or file (with OA PDF), manage collections and tags, **merge duplicates**. Local mode reads `zotero.sqlite`; writes go to Zotero 10+ or the web API. Optional scite tallies and retraction alerts. "Zotero Agent" chat inside Zotero. |
| **llm-for-zotero** (yilewang) | 3,730 | AGPL | Grounded paper chat, summaries of the selection, figures and external files, **multi-paper comparison**, preset prompts and history. **Agent mode with Skills.** Runs **Claude Code** and **Codex** app-server modes inside Zotero. Web search (Tavily). **File-based Markdown notes** written to an Obsidian folder. **Clickable page citations.** MinerU parsing for tables and maths. Agent edits Zotero notes while keeping citations, highlights and images intact. |
| **PapersGPT** | 2,731 | AGPL | **Deep Research** agent (plans, then loops search → read → verify over the local index and writes a report into a note). **Whole-library RAG search.** **Literature Radar** (topic subscriptions). **Multi-PDF chat.** **AutoPilot** batch-reads 100+ papers overnight. **Click-to-jump evidence citations.** MCP server and SKILL file. 30+ cloud LLMs or fully local and offline. Indexing stays local. |
| **zotero-AI-Butler** (steven-jianhao-li) | 1,928 | AGPL | **Automatically "close-reads" every new paper into a Zotero note**, optionally in multiple rounds (background, methods, experiments, conclusions, then a final summary). Prompt presets with `{{title}}`/`{{authors}}` variables and live preview. Item-pane AI-note preview (KaTeX, collapsible, resizable). Follow-up questions saved to the note. Agent mode (v5). |
| **Aria** (lifan0127) | 1,728 | AGPL | Conversational agent over the library (Zotero search API). **Drag items or collections into the chat as context.** Autocompletion for creators, tags and items. **GPT-4 Vision on area annotations.** Save the chat as notes or annotations. Prompt library. Shift+R. |
| **Zotero MCP Plugin** (cookjohn) | 1,308 | MIT | **MCP server inside the plugin** (Streamable HTTP, port 23120) that generates client config. Boolean full-text search with relevance scores. Content extraction in 4 modes (minimal → complete). Annotation search by colour, tag or keyword. Collection browsing. **Semantic search with sqlite-vec** plus an index-status column and index-management menu. Write operations: notes, tags, metadata, new items, reparenting loose PDFs. |
| **Beaver** (jlegewie, ZotFile's author) | 285 | AGPL | Chat with the library with **sentence-level citations**. Reading assistant (explains text, figures and tables; **AI-created highlights**; "does my library confirm or contradict this?"). Annotation search, note editing, library organisation, discovery, MCP server. Freemium. |
| **ZotSeek** (introfini) | 247 | MIT | **Hybrid (semantic + keyword) search** with section-aware results, matched-passage preview, multi-query search and recent searches. Abstract-only or full-document indexing; optional indexing of child notes (re-indexed after a delay). Index-status column. "Find similar documents." **Built-in MCP server.** Local embeddings. |
| Others | ≤175 | mixed | AIdea (chat with PDFs and EPUBs, jump to the cited passage), Jadense, Confucius (OpenAlex discovery plus an evidence matrix), seerai, AI Paper Chat (**slides generation**), Zotero AI Bar, Paper Outline (summary plus a navigable outline), Zotero Skimming (S2-style skimming highlights), Zotero Agents/Skills workbench, Gemini Zotero, Deepseek Copilot, Marginalia, Zotero Paper Partner (answers `Q:` lines inside notes), MagicZotero (literature matrix). |

---

## 10. Backup, settings and developer tools

- **Tara** (l0o0, ★476, AGPL):
  - Backs up and restores **preferences, installed add-ons, translators, CSL styles and locate engines**, stored as attachments of a "Tara_Backup" item so they sync. Excludes paths and account information.
  - Related: Zotero Settings Sync (★25; also syncs plugin configs), Backup-Plugin-for-Zotero.
- **Add-on Market for Zotero** (syt2, ★1,877, AGPL): browse, install and update plugins from inside Zotero, backed by the registry plus comments **[details unverified]**.
- **Know Ur Zotero** (windingwind, ★28): status monitoring and analysis of a Zotero install.
- **Zotero DEV / developer tooling:**
  - windingwind/zotero-plugin-template and northword/zotero-plugin-scaffold (the template almost every modern plugin is built from).
  - MCP Bridge for Zotero (introfini, ★44; "28 tools for screenshots, DOM inspection, JS…" for plugin developers).
  - zotero-action-cmd (runs shell commands).
  - "Zotero DEV" as a named plugin could not be found **[unverified]**.
- **Cleanup:** no plugin by that name exists in the registry. The capability is covered by Attachment Scanner, Del Item With Attachment and Linter **[unverified that a separate "Cleanup" plugin is notable]**.
- **Nutstore SSO** (★64): one-click WebDAV setup with a Chinese cloud provider.

---

## 11. Ranked "ideas worth adopting"

Within each theme the ideas are ranked by value to a power user divided by effort. ★ marks the top 10 across all themes.

### A. Citekeys and LaTeX
1. ★ **Stable, deterministic, clash-free citekeys from a formula language with fallbacks**: papers break when keys change, so keys must never change silently.
2. ★ **Auto-export of a collection to .bib or CSL-JSON when it changes (on change / on idle / paused), with an optional git commit and push**: keeps Overleaf or CI builds in step with no manual export.
3. **Local pull-export URL per collection**: `make` or `\addbibresource[location=remote]` always gets the current data.
4. **CAYW picker endpoint with many output formats (natbib, biblatex, pandoc, typst, MMD, custom templates) plus locator, prefix and suffix**: one hotkey for every editor.
5. **Scan a LaTeX .aux file (or a pandoc .md) into a collection**: rebuilds a paper's reading list and shows which citations are missing.
6. **Unicode↔LaTeX and HTML↔LaTeX conversion, journal abbreviations, nocase or verbatim markers**: produces clean BibTeX without hand edits.
7. **JSON-RPC or local API (search, bibliography, export, attachments, regenerate key)**: lets scripts and editors build on the library.
8. **Scan plain-text citation markers in .docx/.odt into live citations**: write in Markdown or plain text, finish in Word.
9. **Word "cited in this document" collection, and number↔item display**: shows which library items a manuscript actually uses.

### B. File management
1. ★ **Three storage modes (stored / linked external / stored + organised mirror copy) with undo**: users want their PDFs in a sane folder tree without giving up sync.
2. **Renaming template with optional groups, exclusive alternatives, regex user wildcards and per-type fields, plus rename-after-metadata-edit**: filenames stay meaningful and up to date.
3. **Subfolder templates (collection path, year, first-author initial)**: browsable files outside the app.
4. **"Attach newest download" and "match downloads to items by filename or PDF title"**: removes the most tedious step of saving a paper.
5. **Watch folder with optional two-way folder↔collection mirroring, hash dedupe, safety pause and recoverable deletes**: drop-in ingestion without losing data.
6. **Integrity scanner: tags for missing, duplicate and no-attachment items; orphan files in the base directory; size and count columns**: large libraries rot quietly.
7. **Delete an item together with its files (snapshots-only, notes-only variants)**: avoids gigabytes of orphaned files.
8. **"Open with…" any external viewer, configured by the user**: people read in Skim or sioyek and annotate elsewhere.
9. **Local OCR (Tesseract) with DPI, PSM and language options; replace or add the PDF**: scanned PDFs become searchable and quotable.
10. **User-configurable open-access and institutional PDF resolvers** (the legitimate counterpart of the Sci-Hub plugins): more PDFs found automatically, legally.

### C. Reading and annotation
1. ★ **In-reader references panel: parse or fetch the reference list, mark what is already in the library, add with one click (same collections plus a two-way relation)**: the most common "follow the citation" loop.
2. **Hover pop-up on in-text citations (title and abstract) and in-place jumps to figures in a split pane**: no losing your place.
3. **Selection, annotation, title and abstract translation with pluggable services, including any OpenAI-compatible LLM**: the most-starred feature in the ecosystem, essential for non-native readers.
4. **Layout-preserving full-PDF bilingual translation attached as a new file**: lets readers skim whole papers in their own language.
5. **Split view of two PDFs (or one) with scroll and zoom sync**: compare a paper and its supplement, or two versions.
6. **Editable outline and bookmarks per PDF, saved back into the PDF**: many PDFs ship without a table of contents.
7. **Figure, table and formula gallery per document and across the library, with pinning and copy as image or LaTeX**: figures are what people come back for.
8. **TTS with substitutions and "read from here"**: helps accessibility and listening while commuting.
9. **Focus mode and reader colour themes**: for long reading sessions.

### D. Notes and PKM
1. ★ **Two-way Markdown sync of notes with an external vault, plus clear round-trip rules**: Obsidian and Logseq users will not leave their vault.
2. **Note templates that aggregate metadata and annotations across items, with a shareable template gallery**: literature-review tables in one click.
3. **Bidirectional note links with hover preview, backlinks and a relation graph**: Zettelkasten inside the reference manager.
4. **Export notes to Markdown, DOCX, PDF and mind map**: hand-off to co-authors.
5. **Card templates with placeholders, random review and writing statistics**: spaced revisiting of key ideas.
6. **Notion or database sync of item properties (citekey, formatted citation, collections, Zotero URI) plus notes and annotations**: project tracking in the tools teams already use.
7. **"Has a vault note" tag and jump-to-note, matching by citekey, YAML key or item key**: closes the loop from the library back to the notes.
8. **Annotation export with rectangle-to-image extraction and templated output paths**: figures land in notes automatically.

### E. Metadata quality
1. ★ **Import-time duplicate detection with a master-selection policy, bulk merge that fills empty fields, and a synced "not duplicates" list**: duplicates are the top complaint about library hygiene.
2. ★ **A metadata "linter": sentence case with proper-noun and chemistry awareness, rich-text title editing, ISO-4 journal abbreviations, language detection, page and volume normalisation, DOI cleaning**: bibliographies come out right the first time.
3. **Preprint→published upgrade that moves attachments, notes and annotations (keeping the item ID), plus cross-type merge and a choice of default PDF**: arXiv-heavy fields need this weekly.
4. **Bulk DOI, abstract and identifier finder with source cascades (CrossRef → DBLP → S2 → arXiv; PubMed, OpenAlex) and failure tags**: fixes sparse imports at scale.
5. **Extract the DOI or arXiv ID from PDF text when the item has none; create parent items for loose PDFs**: rescues folders of bare PDFs.
6. **Author alias normalisation and merge**: correct author lists and per-author views.
7. **Region-specific metadata sources (CNKI and similar) with a vision-LLM fallback and a candidate picker**: shows how to extend to non-English sources.

### F. AI
1. ★ **Built-in MCP server (local, read and write, semantic search, annotation creation, duplicate merge)**: lets Claude, Codex or Cursor use the library directly. This is the 2025–26 popularity surge (≈6.4k★ and ≈1.3k★).
2. **Hybrid semantic plus keyword search over full text and notes, with an index-status column and passage previews**: "find that paper about X" without exact words.
3. **Grounded chat (single PDF, multiple PDFs, whole library) with click-to-jump page or sentence citations**: trust depends on checkable evidence.
4. **Auto-summary of new papers into structured notes (multi-round prompts, editable presets)**: triage at scale.
5. **Deep Research or literature-review agent that writes into notes, plus batch overnight processing**: drafts the related-work section.
6. **AI-placed highlights and vision Q&A on area annotations**: figures and equations are where text-only LLMs fail.
7. **Bring your own key or a local model, and say exactly what data is sent**: researchers with confidential manuscripts require it.

### G. Discovery and citation graph
1. ★ **References / Cited-by / Related tabs with in-library marks and one-click import (OpenAlex, S2 or Crossref as the data source)**: the core of snowballing.
2. **Local citation and co-authorship network graph of the library, exportable**: shows clusters and gaps.
3. **"Connect two papers" and multi-seed graph search** (as in Inciteful): finds bridging literature.
4. **arXiv / feed browser with category subscriptions, unread days, in-library marks and batch import**: daily triage of new papers.
5. **Wikidata "cites work" two-way sync and stored external IDs (QID, OpenAlex, S2)**: open citation data, and durable identifiers for later lookups.
6. **Two-way sync with external discovery services** (ResearchRabbit and Litmaps do this through the web API): fits existing habits.

### H. UI and statistics
1. ★ **Custom item-list columns: citation counts (several sources, sortable, with staleness), scite supporting/contrasting, journal rank or IF with a user mapping, last author, read status, annotation count, attachment size**: sorting the list by what matters is a daily need.
2. **Reading status (custom statuses, shortcuts, change on open) and a "resume where I left off" position**: a reading queue inside the library.
3. **Reading-time tracking: per-page heat map, progress column, library dashboard, activity history**: helps self-management, and people like the visuals.
4. **Event→action automation with user scripts, shortcuts and menu placement**: power users wire up their own workflows.
5. **Command palette or Spotlight (fuzzy search over items, notes and annotations; tabs; collections; contextual actions)**: speed.
6. **Bulk tag copy, paste and replace; nested or categorised tags; tag columns rendered from a prefix or regex**: tag-heavy organisation.
7. **Column-set presets ("view groups") and pinned items**: lets users switch between saved column layouts instead of rearranging columns each time.
8. **Tab groups and vertical tabs; settings and plugin backup (Tara-style)**: helps people with many open papers and several machines.
9. **Replication and retraction and PubPeer flags, privacy-preserving with hashed DOIs**: research-integrity checks reviewers increasingly expect.
10. **Web-archiving of cited URLs (Robust Links)**: prevents reference rot in published work.

---

## Appendix: popularity snapshot (registry ★, 2026-12-10)
Translate 12,425 · PDF2zh 8,781 · Better Notes 8,517 · Awesome GPT 7,556 · Jasminum 7,401 · BBT 7,355 · zotero-mcp (Zotero Agent) 6,356 · Ethereal Style 5,370 · ZotFile 4,377 · Sci-Hub 4,216 · llm-for-zotero 3,730 · Notero 3,278 · Actions & Tags 2,893 · Ethereal Reference 2,849 · PapersGPT 2,731 · Night 2,453 · suppr 2,021 · AI Butler 1,928 · Zutilo 1,894 · Add-on Market 1,877 · Aria 1,728 · DOI Manager 1,631 · ZotMoov 1,628 · Attanger 1,420 · Mdnotes 1,400 · Zotero MCP (cookjohn) 1,308 · Easier Citation 1,292 · PDF Preview 1,246 · Linter 1,110 · Zoplicate 1,046 · Sci-PDF 1,045 · Green Frog 937 · Citation Counts (eschnett) 930 · scite 894 · OCR 847 · MarkDB-Connect 685 · Del Item 665 · ZotCard 649 · Reading List 610 · PDF Figure 583 · Storage Scanner 548 · Chartero 520 · Folder Import 499 · Zotero IF 481 · Tara 476 · GS Citation Count 439 · Duplicates Merger 416 · arXiv Workflow 408 · Bionic 407 · zotxt 382 · Cita 331 · Inciteful 308 · Beaver 285 · Open PDF 278 · ZotSeek 247 · INSPIRE 243 · Citation Counts (FrLars21) 231 · PubPeer 223 · ZoTTS 212 · Better Authors 166 · Citation Tally 143 · Attachment Scanner 137.
Not in registry (★ unknown): ZoteroQuickLook, Robust Links, Zotero Scholar Citations, Obsidian Zotero Integration, Zotero Bridge. Note that stars measure GitHub interest. Chinese-language plugins (Jasminum, Style, PDF2zh) score high partly because of the zotero-chinese community.
