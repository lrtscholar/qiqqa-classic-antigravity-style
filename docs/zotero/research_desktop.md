# Zotero Desktop Client: Feature Census (Zotero 7 through 10, plus 11 beta)

Compiled 2026-12-10. This is a behavioral census only. No Zotero (AGPL) code is reproduced. Label strings and pref names are quoted as identifiers.

## 0. Sources, versioning and conventions

- **Primary sources (all fetched via raw.githubusercontent.com):**
  - `zotero/zotero` branches `main`, `10.0`, `9.0`, `8.0` and `7.0`. `main` is the Zotero 11 beta line.
  - Locale files: `chrome/locale/en-US/zotero/{zotero.ftl, zotero.properties, preferences.ftl, fileRenaming.ftl, integration.ftl, reader.ftl, note-editor.ftl, zotero.dtd, standalone.dtd, preferences.dtd, searchbox.dtd}`.
  - Defaults: `defaults/preferences/zotero.js`.
  - UI files: `zoteroPane.xhtml`, `zoteroPane.js`, `elements/libraryView.js`, `itemTreeColumns.jsx`.
  - Preference panes: `preferences_{general,account,sync_reset,export,cite,advanced}.xhtml` and `xpcom/preferencePanes.js`.
  - Search conditions: `xpcom/data/searchConditions.js`.
  - Servers: `xpcom/server/server_{connector,localAPI,connectorIntegration,integration}.js`.
  - Protocol handler: `ZoteroProtocolHandler.mjs`.
  - Plugin API: `xpcom/plugins.js` and `xpcom/pluginAPI/{menuManager,itemPaneManager,itemTreeManager}.js`.
  - Other: `xpcom/{attachments,duplicates,retractions}.js`.
  - The `zotero/reader` repo (`src/common/{context-menu,keyboard-manager,defines}.js`).
  - The `zotero/translators` repo, for translator types.
- **Secondary sources (via Exa):**
  - zotero.org blog announcements for Zotero 7 (2024-08-09), 8 (2026-01-22), 9 (2026-04-10) and 10 (2026-08-17).
  - Changelogs for 8.0, 9.0 and 10.0.x (latest release 10.0.10, 2026-12-04).
  - Support pages: keyboard shortcuts, file renaming, duplicate detection and sync.
  - Forum post on the Zotero 11 beta (multiple windows and library tabs, 2026-11-10).
  - The "Zotero 11 for Developers" page.
- **Release timeline:**
  - Zotero 7: Aug 2024.
  - Zotero 8: 22 Jan 2026.
  - Zotero 9: 10 Apr 2026.
  - Zotero 10: 17 Aug 2026. The current stable release is 10.0.10.
  - Zotero 11: in beta, feature-frozen 27 Nov 2026 per third-party plugin notes. Built on Mozilla 153 ESR.
  - Zotero moved to a release every 6–10 weeks after Zotero 8.
- **Tags:**
  - `[7]`, `[8]`, `[9]`, `[10]` mark the major version that introduced or changed a feature.
  - `[11β]` marks something present only in `main` (the Zotero 11 beta).
  - Untagged items existed in Zotero 7 or earlier.
  - "(unverified)" means I could not confirm the item against source or official documentation.

---

## 1. Menu bar

### 1.1 File menu
- **New Library Tab** [11β]. Opens another library view (collections pane, items list, tag selector, item pane) as a tab. Shortcut Cmd/Ctrl-T per the forum post. Pref `newLibraryTabTarget`: "last opened collection" or a specific library/collection.
- **New Window** [11β]. Opens another main window. Shortcut Cmd/Ctrl-N per the forum post. Each window keeps its own columns, section order and quick-search mode.
- **New Item ▸**. Lists recently used item types, then a "More" submenu with all item types. Creates an empty item of the chosen type in the current collection.
- **Add by Identifier…**. Accepts DOI, ISBN, PMID, arXiv ID or ADS Bibcode, one or many. Creates items via lookup translators. From 10.0 it stays open if populated when the app loses focus.
- **Add Attachment ▸**:
  - Standalone: "Add File…" and "Add Link to File…".
  - Child of the selected item: "Attach File…", "Attach Link to File…" and "Attach Web Link…".
- **New Note ▸**: "New Standalone Note" and "New Item Note".
- **New Collection…**. Dialog with Name and "Create in" (parent) fields.
- **New Group…**. Opens group creation on zotero.org. Moved directly under the File menu in [8].
- **New Feed ▸**: "From URL…" and "From OPML…". Moved under the File menu in [8].
- **Reader-context items:**
  - "Import Annotations…" (`transferFromPDF`): moves annotations embedded in the PDF into the Zotero database.
  - "Import Ebook Annotations…": imports Calibre and KOReader EPUB annotations, or a KOReader `metadata.epub.lua` file.
  - "Save As…": exports the file with annotations.
  - "Print".
- **Show in Library** (reader/note tab). **Close** (window or tab).
- **Show File / Show Files / Show in Finder**. Reveals the attachment(s) in the OS file manager. From [10] this does not mark the file as read.
- **Import…** (Cmd/Ctrl-Shift-I). Import wizard; see §16.
- **Import from Clipboard** (Cmd/Ctrl-Shift-Alt/Option-I). Imports BibTeX, RIS, etc. from the clipboard.
- **Export Library…**. Export dialog for the whole library.
- **Quit / Exit**.

### 1.2 Edit menu
- **Undo / Redo** [10]. Undo history for many operations; history length pref `undoHistory.steps` = 100. Plugins can opt their operations in. The menu shows "Undo {action}". Labelled actions:
  - Edit field/metadata.
  - Trash and restore items, collections and searches.
  - Add to, remove from and move to collection.
  - Rename and move collection.
  - Add, change, split and remove tags; remove all tags.
  - Edit note.
  - Add, remove, edit and reorder creator.
  - Change item type; change parent item; convert to standalone.
  - Add or remove related; relate and unrelate items.
  - Merge items.
  - Normalize attachment title.
  - [11β] adds annotation add, edit, delete, convert and merge.
- **Cut / Copy / Paste / Delete / Select All**.
- **Copy Citation** (Cmd/Ctrl-Shift-A) and **Copy Bibliography** (Cmd/Ctrl-Shift-C). Quick Copy using the configured style; see §15.2.
- **Copy as {export format}**. Replaces the two items above when Quick Copy is set to an export format rather than a style.
- **Copy Note**. Uses the note Quick Copy format (Markdown/HTML).
- **Copy Annotation(s)** [8]. "Copy N Annotations" when annotation rows are selected.
- **Rotate Page Left / Right** (reader).
- **Find**: in library this focuses quick search; in the reader it opens find-in-document.
- **Advanced Search**. Opens the advanced search panel; see §8.
- **Switch Text Direction**. Shown when the "Enable bidirectional text editing utilities" pref is on.
- **Settings…** (Windows/Linux). On Mac it is Zotero → Settings… (Cmd-,).

### 1.3 View menu
- **Reader-only items:**
  - Hand Tool.
  - Vertical / Horizontal / Wrapped Scrolling.
  - No / Odd / Even Spreads.
  - Scrolled / Paginated (EPUB flow).
  - Zoom In / Zoom Out / Reset Zoom / Automatically Resize / Zoom to Page Width / Zoom to Page Height.
  - Split Horizontally / Split Vertically.
- **Layout ▸**:
  - Standard View vs Stacked View (pref `layout`: `standard`/`stacked`). Stacked puts the item pane below the items list.
  - Toggles for Collections Pane, Item Pane and Tag Selector. The tag selector toggle is Cmd/Ctrl-Shift-T per the docs.
- **Density ▸**: Compact / Comfortable [7] (pref `uiDensity`, default `comfortable`).
- **Font Size ▸**: Bigger / Smaller / Reset (pref `fontSize`, default "1.00").
- **Note Font Size ▸**: 11, 12, 13, 14, 15, 16, 18, 24, 36, 48, 64, 72 or 96, plus Reset (pref `note.fontSize`, default 14).
- **Note Tab Font Size ▸** [8]: same sizes (pref `note.tabFontSize`, default 16).
- **Columns ▸**: column picker, including "More Columns", "Move Column Left/Right" and "Restore Column Order".
- **Sort By ▸**: sort by any visible column.
- **Show Items from Subcollections** (pref `recursiveCollections`, default false).
- **Hide Non-Matching Annotations** [8] (pref `hideContextAnnotationRows`, default true). When a search matches an item, annotation rows that don't match are hidden.
- **Show Tabs Menu** [8]. Shortcut Cmd/Ctrl-; (pref `keys.showTabsMenu` = `;`).
- In [7] only: "Use Dark Mode for Content" in the reader's View menu. Replaced by reader themes in [8].

### 1.4 Go menu (reader)
- First Page, Last Page, Back, Forward.

### 1.5 Tools menu
- **Developer ▸**:
  - Error Console.
  - Run JavaScript: has a "Run as async function" option and shows the return value.
  - Style Editor (CSL editor with live preview).
  - Translator Editor (Scaffold); pref `scaffold.eslint.enabled`.
- **RTF Scan**. Wizard that turns plain-text citations in an RTF file into formatted citations plus a bibliography. Steps:
  1. Introduction (input/output file).
  2. Scanning for Citations.
  3. Verify Cited Items (Unmapped, Ambiguous and Mapped citations).
  4. Document Formatting (style).
  5. Formatting Citations.
  6. Complete.
  
  Improved in [9]: non-Latin characters, more quote styles, title-only citations and mixed encodings.
- **Install Browser Connector…**. Opens the connector download page.
- **Plugins**. The add-ons manager (named "Add-ons" in older locale strings).
- **Manage Attachments ▸**:
  - "Convert Linked Files to Stored Files…". Option: "Delete original file(s) after storing".
  - "Normalize Attachment Titles…" [8]. Resets primary attachments whose titles match the filename to simple titles such as "PDF".
- Word processor plugins are installed from Settings → Cite → Word Processors, not from this menu.

### 1.6 Window menu (macOS)
- Minimize, Zoom, Bring All to Front and the window list.
- "Library" command (Cmd-L in macOS menu strings).

### 1.7 Help menu
- Support and Documentation.
- Troubleshooting Information.
- Discussion Forums.
- Report Errors… (sends an error report and returns a Report ID).
- **Debug Output Logging ▸**:
  - Submit Output.
  - Enable/Disable.
  - View Output.
  - Clear Output.
  - Restart with Logging Enabled…. From [8] this defaults to Troubleshooting Mode, with a checkbox to turn that off.
- Restart in Troubleshooting Mode… (all plugins disabled).
- Check for Updates….
- About Zotero.

---

## 2. Main window chrome and toolbar

- **Tab bar:**
  - The library tab is followed by reader tabs (PDF/EPUB/snapshot) and, from [8], note tabs.
  - Tab title format pref `tabs.title.reader`: "Title - Creator - Year" (default `titleCreatorYear`), "Creator - Year - Title" or "Filename". Setting label: "Show reader tabs as".
  - Scroll-forward/backward buttons. From [8], tabs keep their width while you close several.
  - **Tabs menu** ("List all tabs"):
    - [7]: filterable list with close and reorder.
    - [8]: redesigned for the keyboard. Opens with Cmd/Ctrl-;. Typing filters, Enter switches, up/down moves, and Space on a row's close button closes that tab.
  - [11β]:
    - Any tab can be pinned or unpinned ("Pin Tab" / "Unpin Tab").
    - Other tab actions: "Reopen Closed Window", "Duplicate Tab" and "Move to New Window".
    - Tabs can be dragged between windows, and dragging a tab out creates a new window.
    - Dropping collections or items on the tab bar opens tabs.
    - Background library tabs unload after 24 hours.
    - Open tabs and windows are restored at startup.
- **Library toolbar** (in `libraryView`):
  - New Collection.
  - New Item (type menu).
  - Add Item(s) by Identifier (magic wand).
  - New Note (standalone / item note).
  - Add Attachment (file / linked file / web link variants).
  - Quick search box with mode menu, plus an Advanced Search (filter) button [10]. Shift-click opens advanced search in a new window and Cmd/Ctrl-click in a new tab [11β].
  - Collections filter ("Filter Collections") [7].
  - Toggle Item Pane button [8]. A stacked-layout variant exists.
- **Window-level toolbar:**
  - Sync button. The tooltip shows the last sync time and status; the sync error icon appears when needed.
  - Tabs menu button.
- **Banners:**
  - Post-upgrade.
  - Retraction alert.
  - Mac Word plugin install / Word startup folder access.
  - Win32 → 64-bit and x64-on-ARM64 suggestions.
  - File-renaming introduction [8].
  - Connector-version warning.
  - Overridden `user.js` prefs warning.
  - Outdated Word plugin template ("Plugin Update Available") [11β].

---

## 3. Collections pane (left)

- **Rows:**
  - My Library.
  - User collections and subcollections (nested; F2/Return renames).
  - Saved searches.
  - Virtual collections: Recently Read [9], Duplicate Items, Unfiled Items, Retracted Items, My Publications.
  - Trash.
  - "Group Libraries" header with each group and its collections.
  - "Feeds" header with feeds.
- **Filter Collections** [7]:
  - Type to filter across libraries.
  - Enter moves to the list, up/down moves between results, Esc clears.
- **Multi-selection** [10]. Select several collections, saved searches or even libraries; the items list shows the union.
  - Across libraries, items are grouped by library with sticky library headers.
  - Cmd/Ctrl-A expands the selection to all siblings under the same parent(s). On a library row it selects all libraries.
- **Drag and drop:**
  - Drag collections to reparent them.
  - Drag items onto a collection to add them; onto another library to copy them, subject to the "Groups" copy prefs in §21.1.
  - Drag items, collections or searches to the Trash [8].
  - Collections auto-expand on drag-over [8].
  - Dropping files into a collection imports them as stored files.
- **Collection context menu** (options in `_collectionContextMenuOptions`):
  - Open in New Tab(s) / Open in New Window [11β].
  - Sync (for a library).
  - New Collection… / New Subcollection….
  - Refresh Feed / Refresh All Feeds (feeds).
  - Show Duplicates / Show Unfiled Items / Show Recently Read [9] / Show Retracted Items / Show My Publications [8: My Publications can be hidden].
  - "Hide" on a virtual collection row [11β label; hiding virtual collections existed earlier].
  - Rename / Edit Saved Search / Edit Search.
  - Move To ▸ and Copy To ▸ (collections, including to other libraries).
  - Duplicate Search.
  - Mark Feed as Read / Mark All Feeds as Read; Edit Feed…; New Feed ▸ From URL… / From OPML…; Unsubscribe….
  - Delete Collection(s)… (Del). Keeps the items.
  - Delete Collection(s) and Items… (Shift-Del / Cmd-Delete). Moves the items to the Trash.
  - Delete Search(es)….
  - Clear All Last Read Dates… (Recently Read) [10].
  - Export Collection… / Export Library…; Create Bibliography from Collection…; Generate Report from Collection…/Search….
  - Empty Trash.
  - Remove Library… (e.g., a group you no longer belong to; unverified scope).
- **My Library**: the user's personal library.
- **My Publications**. Items added here appear on the public zotero.org profile. The add wizard steps:
  1. Include files / Include notes.
  2. Authorship confirmation ("I created this work").
  3. Sharing: reserve rights, a Creative Commons license, or CC0. Option to keep the existing "Rights"/"License" field.
  4. CC chooser: allow adaptations (yes / no / share-alike); allow commercial use.
  
  Item context menu adds "Remove Item from My Publications…".
- **Unfiled Items**: items in no collection.
- **Duplicate Items**: see §11.
- **Retracted Items**: see §12.
- **Recently Read** [9]:
  - Items whose attachments were recently opened or paged, most recent first.
  - Has a Last Read column (default in this view).
  - Last-read times sync across devices.
  - Item context menu: "Remove from Recently Read…".
  - Collection context menu: "Clear All Last Read Dates…" [10].
- **Trash:**
  - Holds deleted items and, from [7], deleted collections and saved searches.
  - Restore to Library; Delete Permanently…; Empty Trash.
  - Auto-empty: "Automatically remove items in the trash deleted more than N days ago" (pref `trashAutoEmptyDays`, default 30).
  - Pref `showTrashWhenEmpty` (default true).
- **Saved searches**: show live results. Context menu: Edit Search, Duplicate Search, Delete, Export, Create Bibliography and Generate Report.
- **Feeds**: see §17.
- **Group libraries**: separate libraries with member roles (managed on zotero.org). Per-group file sync and per-group file renaming [9].

---

## 4. Items list (center pane)

### 4.1 Columns (from `itemTreeColumns.jsx`)
- **Default columns**: Title (flex 4), Creator (`firstCreator`), Attachments (`hasAttachment` indicator).
- **Optional columns**:
  - Item Type, Date, Year.
  - Publisher, Publication, Journal Abbr, Language.
  - Accessed, Library Catalog, Call Number.
  - Rights. The field label is "License" from [8].
  - Date Added, Date Modified.
  - Last Read [9] (default in Recently Read).
  - Archive, Loc. in Archive, Place.
  - Volume, Edition, Number, Pages, Issue, Series, Series Title.
  - Court, Medium, Type, System.
  - Short Title, Citation Key [9 column], Extra.
  - Notes (`numNotes` count).
  - Added By / Modified By [9] (group libraries).
  - Feed (in multi-feed views).
- In feeds, the Date column is shown by default.
- Plugins can register columns (`Zotero.ItemTreeManager.registerColumn(s)`).
- From [11β], columns are per window.

### 4.2 Sorting
- Click a header to sort. Secondary sort comes from the fallback chain, pref `fallbackSort` = `firstCreator,date,title,dateAdded`.
- `naturalSorting` (default true).
- `sortCreatorAsString` (default false).
- Child notes and attachments sort by title unless `sortNotesChronologically` / `sortAttachmentsChronologically` are set. Pref `sortNotesChronologically.reader` (default true) controls the reader's notes list.
- Video Recording uses Director as a Creator fallback [9].

### 4.3 Row features
- **Expand/collapse** child rows with +/-; from [9] each press moves one level. Arrow keys also expand and collapse.
- **Annotation rows** [8]:
  - Annotations appear as children of their attachment rows.
  - They can be selected, tagged (by dragging to the tag selector), copied (Quick Copy) and searched.
  - Selected annotations show in the item pane grouped by top-level item.
- **Title cell decorations**: colored-tag swatches and emoji tags.
- **Attachment indicator column**. Distinct icons for PDF, EPUB, snapshot, image, video and link, plus a missing-file state. The download progress spinner was restored in [8].
- **Attachment filenames instead of titles** [8]: pref `showAttachmentFilenames`, setting "Show attachment filenames in the items list".
- **Hold to highlight collections**: hold Ctrl (Windows), Alt (Linux) or Option (Mac) to highlight every collection containing the selected item.
- **Count items**: Cmd/Ctrl-A selects all, and the item pane shows "N items selected".
- **Double-click**: opens the PDF/EPUB/snapshot in the reader, or the note (pref `viewOnDoubleClick`). Notes open in a tab by default from [8].
- **Delete keys**:
  - In a collection, Del removes from the collection (top-level items only).
  - In My Library, Del moves to the Trash.
  - Shift-Del or Cmd-Delete moves to the Trash without confirmation (My Library) or from a collection.
- **Drag items out**:
  - Into a text field: Quick Copy (bibliography). Hold Shift while dragging to get citations.
  - Onto the desktop or file manager: copies the attachment files.
  - Onto a collection or tag: assigns it.
  - Onto a note: inserts a citation.
- **Empty library**: an intro panel shows "Welcome to Zotero!", a Quick Start Guide link, a prompt to install the Connector, and a link to set up syncing.

### 4.4 Item context menu
Option order from `buildItemContextMenu`:
1. **Show in Library**: from search/feed/multi-library views.
2. **Open** {PDF/EPUB/Snapshot/Note/Attachment}(s) [in New Tab | in New Window], plus "View Online" and "Show File". Dynamic labels.
3. **Add Note** / **Create Note from Annotations** / **Add Note from Annotations**. Builds a note from all annotations, using the note templates (§14.3).
4. **Add Attachment ▸**: File / Linked File / Web Link.
5. **Find Full Text**. Formerly "Find Available PDF"; see §13.4.
6. **Mark as Read / Unread** (feed items; key `).
7. **Change Parent Item…**: opens the Select Items dialog to move a child under another parent.
8. **Add to Collection ▸**:
   - "New Collection…" plus the collection tree.
   - Recently used collections [10.0.2].
   - "Add to 'Collection'" for feed items.
9. **Remove Item(s) from Collection…** / **Remove Item(s) from My Publications…**. Also offered when children are selected with their parents [10.0.10].
10. **Create Book Section / Create Book from Book Section** (`duplicateAndConvert`). Duplicates the item and converts its type, keeping shared metadata.
11. **Duplicate Item**.
12. **Restore to Library** (Trash).
13. **Move Item(s) to Trash…**.
14. **Delete Permanently…** (Trash).
15. **Merge Items…**: two or more top-level items of the same type; opens the merge pane (§11).
16. **Relate Items** [8] and **Unrelate Items** [11β]. Makes the selected items mutually Related.
17. **Export Item(s)… / Export Note(s)… / Export PDF(s)…**. Export PDF writes a PDF with annotations embedded.
18. **Create Bibliography from Item(s)…** (§15.1).
19. **Generate Report from Item(s)…** (§15.6).
20. **Retrieve Metadata** (`recognizePDF`): for standalone PDFs/EPUBs; see §13.5.
21. **Undo Retrieve Metadata** (`unrecognize`).
22. **Create Parent Item…**. Dialog: "Enter a DOI, ISBN, PMID, arXiv ID, or ADS Bibcode to identify this file", or "Manual Entry".
23. **Reindex Item(s)**: rebuilds the full-text index.
24. **Remove from Recently Read…** [9]. **Show in Feed**.
25. Plugin-added items (`Zotero.MenuManager` target `main/library/item`).

- "Rename File from Parent Metadata" was removed from the context menu in [8]. It is replaced by continuous renaming and a "Rename File to Match Parent Item" button in the attachment pane.
- Notes, attachments and annotations get the relevant subset of these options.

---

## 5. Item pane (right)

### 5.1 Structure [7 redesign]
- Vertical, collapsible sections with a **side navigation bar** of icons.
- Section context menu: Pin Section / Unpin Section; Collapse Other Sections; Expand All Sections; Move Section Up/Down; Reset Section Order.
- Sections can be reordered by dragging their icons [8]. From [11β] the section order is per window.
- Toggle Item Pane button [8]. Toggle Context Pane in the reader.
- **Header** (pref `itemPaneHeader`), chosen with "View As":
  - None.
  - Title (default).
  - Title, Creator, Year.
  - Bibliography Entry, with "Header Citation Style" (default APA) and "Header Language" settings.
  
  The title is editable in the header.
- **Locate menu**: a button in the side navigation (MenuManager target `sidenav/locate`). Entries:
  - View Online / "View on {service}" [11β string]: DOI, URL, PubMed/PMC from PMID/PMCID [9].
  - Open PDF (in New Tab / New Window); View Snapshot; View File.
  - Open in External Viewer / Open in Internal Viewer.
  - Library Lookup (OpenURL; see §19).
  - Custom lookup engines plus "Manage Lookup Engines…". The default set (e.g., CrossRef, Google Scholar) is unverified.
- **Multiple selection**: the pane shows "N items selected".
  - Duplicate sets show a merge pane.
  - [10] "Edit Multiple Items…" batch editing:
    - Fields with differing values show "Multiple"; clicking shows the values and "Clear all values".
    - Item type, creators and tags cannot be batch-edited.
    - Changes are undoable.
- Plugins can add sections (`Zotero.ItemPaneManager.registerSection`) and Info rows (`registerInfoRow`).

### 5.2 Sections for regular items
- **Info**:
  - Item Type selector.
  - Title field, with Transform Text ▸ Title Case / Sentence case.
  - **Creators** row: creator-type dropdown (per item type); single-field vs two-field name ("Switch to Single/Two Fields"); Move Up / Move Down / Move to Top; Shift-Enter adds another creator; "Fix Case".
  - First-run guidance notes that creators can be set as editors or translators.
  - Type-specific fields (§6).
  - Date: shows the parsed y/m/d order.
  - URL and DOI: clickable.
  - Accessed; Extra (Shift-Enter saves; holds `key: value` CSL variables); Citation Key.
  - Field options button: Copy as URL, etc.
  - Read-only footer: Date Added, Modified, and Added By/Modified By for groups [9].
  - Retraction banner when applicable.
  - Pref `capitalizeTitles` (default false; config only).
  - Pref `lastCreatorFieldMode` remembers the name mode.
- **Abstract**: collapsible ("Add abstract…"); pref `lastAbstractExpand`.
- **Attachments** (N): list of child attachments with a preview of the first one.
  - Add (+) menu.
  - Delete attachments from the pane [8].
  - Drag attachments out to the filesystem or Quick Copy [8].
- **Notes** (N): list of child notes with add (+). Drag-out supported [8].
- **Libraries and Collections** [7]: the library and every collection containing the item, with remove buttons (unverified) and click-to-navigate.
- **Tags** (N):
  - Add tags with autocomplete; icons distinguish user-added from automatic tags.
  - "Remove All Tags…".
  - Pasting tags with delimiters triggers the splitter [8].
- **Related** (N): add via the Select Items dialog; links are bidirectional. Drag-out supported [8].

### 5.3 Attachment item sections
- **Attachment Info**:
  - Title.
  - Filename, editable. "Rename associated file" option; changing the extension prompts "Keep .x / Use .y".
  - "Rename File to Match Parent Item" button [8], shown when the filename differs from the template.
  - Accessed, Modified, Indexed (with a reindex action), and Page Count [11β].
  - URL (web snapshots).
  - Legacy embedded note: a "Migrate to …" button converts it to a separate note [8].
- **Preview** [7]: inline preview of PDF/EPUB/snapshot/image. Pref `showAttachmentPreview`. Reader themes apply [8].
- **Annotations** (N): annotation cards for the attachment.
- Plus Tags, Related, and Libraries and Collections.

### 5.4 Note item sections
- **Note Info** [8]: Title, Parent Item (change or set), Created, Modified, Size, Word Count, Character Count.
- The note editor occupies the pane.

---

## 6. Item types, fields and creators

- **Item types (37 regular)**:
  - Artwork, Audio Recording, Bill, Blog Post, Book, Book Section, Case.
  - Conference Paper, Dataset, Dictionary Entry, Document, E-mail, Encyclopedia Article.
  - Film, Forum Post, Hearing, Instant Message, Interview, Journal Article.
  - Letter, Magazine Article, Manuscript, Map, Newspaper Article, Patent, Podcast.
  - Preprint, Presentation, Radio Broadcast, Report, Software (`computerProgram`).
  - Standard, Statute, Thesis, TV Broadcast, Video Recording, Web Page.
- **Special types**: Note, Attachment, Annotation (annotation is item-like from [8]).
- **Fields (localized labels)**:
  - Title, Short Title, Abstract.
  - Publication, Journal Abbr, Series, Series Title, Series Text, Series Number, Volume, Issue, Edition, # of Volumes, # of Pages, Pages, Section.
  - Place, Publisher, Date, Accessed, Language.
  - DOI, ISBN, ISSN, URL.
  - Archive, Loc. in Archive, Library Catalog, Call Number, License (`rights`; "Rights" in [7]), Extra.
  - Institution, University, Report Type, Report Number.
  - Code, Code Number, Code Volume, Code Pages, Session, Legislative Body, History, Reporter, Reporter Volume, First Page, Court, Docket Number, Case Name, Name of Act, Public Law Number, Date Enacted, Date Decided, Committee, Document Number, Bill Number.
  - Assignee, Patent Number, Priority Numbers, Issue Date, References, Legal Status, Application Number, Filing Date, Country, Issuing Authority.
  - Medium (artwork/interview/general), Artwork Size, Format (video/audio), Scale, Label, Studio, Running Time, Network, Episode Number, Program Title, Genre.
  - Type (letter/manuscript/map/thesis/presentation), Website Type, Website Title, Blog Title, Forum/Listserv Title, Post Type, File Type.
  - Version, System, Company, Prog. Language, Meeting Name, Conference Name, Proceedings Title, Encyclopedia Title, Dictionary Title, Book Title, Subject.
  - Repository, Repo. Location, Archive ID, Citation Key, Identifier, Status, Authority, Organization, Number.
  - Date Added, Modified.
- **Creator types**: Author, Contributor, Editor, Translator, Series Editor, Interview With, Interviewer, Director, Scriptwriter, Producer, Cast Member, Sponsor, Cosponsor, Counsel, Inventor, Attorney/Agent, Recipient, Performer, Composer, Words By, Cartographer, Programmer, Artist, Commenter, Presenter, Guest, Podcaster, Reviewed Author, Book Author.
- **Schema updates**: the schema updates automatically. Fields stored in Extra as `key: value` are migrated into real fields when a schema update adds them (progress text: "Migrating new fields from Extra field").
- **Automatic tags**: keywords and subject headings from translators (pref `automaticTags`, default true).

---

## 7. Quick search

- **Modes** (dropdown; pref `search.quicksearch-mode`, default `fields`; per window [11β]):
  - "Title, Creator, Year". Also matches citation keys [9].
  - "All Fields & Tags".
  - "Everything" (includes full-text content and notes).
- Quoted phrases search full-text content quickly [10]. Unquoted CJK queries match the full phrase [10].
- Matching ignores accents and typographic characters [10]: "cafe" finds "café", "can't" finds "can’t", "h2o" finds "H₂O".
- Matching parents and children: by default the parents of matching children are shown in gray (context rows). "Hide Non-Matching Annotations" is in the View menu.
- **Query keywords** [11β, strings only; behavior unverified]:
  - `by` (creator).
  - `in` / `publication` / `journal`.
  - `type`, `lang`, `abstract`, `fulltext` / `text`.
  - `year`, `before`, `after` / `since`, `added`, `modified`.
  - `has` / `no` combined with notes, tags, attachments or annotations.
  - `and`, `or`, `not`.
  - Relative units: day, week, month, year.
  - Ranges: "between 2020 and 2025", "2020 to 2025", "not between …".
- The "Paste and Search" context action exists.
- Clicking the advanced search button with text in the quick-search box pre-fills an equivalent advanced search [10].

## 8. Advanced search and saved searches

- **Location**:
  - [7–9]: a separate Advanced Search window.
  - [10]: a filter panel directly above the items list; it can filter any view, persists across collection changes, and can expand, collapse or close.
  - [11β]: can also open in its own window (Shift-click) or tab (Cmd/Ctrl-click).
- **Structure**:
  - "Find [any items | top-level items | attachments | notes | annotations] matching [all | any] of the following" [10: result level]. Conditions map automatically across levels of the hierarchy.
  - **Nested condition groups** [10]: Add Condition, Add Condition Group, Remove Group, Ungroup Conditions.
  - Binding [10]: "separately" vs "in the same attachment / note / annotation" ("Match the same attachment", etc.).
  - Warnings when conditions can never match the chosen level.
  - Legacy [7–9] options: Search subcollections; Show only top-level items; Include parent and child items of matching items.
- **Conditions** (`searchConditions.js`):
  - Collection, Saved Search.
  - Date Added, Date Modified, Attachment Last Read [9].
  - Item Type, Attachment File Type (Webpage, Image, PDF, Audio, Video, Presentation, Document, Ebook).
  - Attachment Storage Type [10]: Stored File, Linked File, Web Link.
  - Tag; # of Tags, # of Notes, # of Attachments, # of Annotations [10].
  - Note, Child Note.
  - Creator, Author, Editor, Book Author.
  - Any item field (submenu "Fields:"), Any Field, "Title, Creator, Year".
  - Date-type fields; Year; numeric fields.
  - Attachment Content (full text); Annotation Text and Annotation Comment [8].
  - Annotation Type, Annotation Color, Annotation Author [10].
  - Thesis Type, Report Type, Video/Audio Recording Format, Audio File Type, Letter Type, Interview Medium, Manuscript Type, Presentation Type, Map Type, Artwork Medium, Programming Language.
  - Hidden flags saved with searches: deleted / includeDeleted, unfiled, retracted, publications, feed, noChildren, includeParentsAndChildren, recursive, joinMode, groupStart/groupEnd, resultLevel.
- **Operators**: is, is not, begins with, contains, does not contain, is less than, is greater than, is before, is after, is in the last (days/months/years); is empty / is not empty [10].
- **Text modes for Attachment Content**: Phrase; Phrase (incl. binary files); Regexp; Regexp (case-sensitive). These are from older strings and may have changed in [10] (unverified).
- **Save Search…**. Name prompt; prompts to save changes when an edited saved search is closed. Saved searches sync and act as live virtual collections.
- **Full-text index**: Settings → Advanced → Search. Background indexing was overhauled in [10]. Index statistics: Attachments indexed, Partially indexed, Not available, Notes indexed.

---

## 9. Tag selector (bottom-left)

- Lists the tags of items in the current view. "Display All Tags in This Library" shows all tags in the library.
- Filter box ("Filter Tags").
- Clicking tags filters the items list (AND across selected tags).
- Shows "N tags selected" and "Deselect All".
- **Colored tags**:
  - "Assign Color…" opens the "Choose a Tag Color and Position" dialog (Color, Position, Set Color, Remove Color).
  - Up to 9 per library (`Zotero.Tags.MAX_COLORED_TAGS = 9`).
  - Pressing number keys 1–9 toggles the tag on the selected items.
  - Colored tags sort to the top and show as swatches in item rows.
  - Synced as a library setting.
  - The colour palette includes Red, Orange, Yellow, Green, Teal, Blue, Purple, Magenta, Violet, Maroon, Gray and Black (labels in `zotero.ftl`).
- **Emoji tags**: tags that are emoji (or start with one) display as emoji in the Title cell. ©, ®, ™ are excluded [9].
- **Automatic tags**: "Show Automatic" toggle (pref `tagSelector.showAutomatic`); "Delete Automatic Tags in This Library…".
- **Tag context menu**: Assign Color…, Rename Tag… (applies to all items), Split… (by delimiter), Delete Tag….
- **Drag** items or annotations [8] onto a tag to assign it.
- **Long tags**: the sync long-tag fixer splits, edits or deletes tags of 256 characters or more. It has "Split at the … character" and "Don't Split" options. The delimiter pref is `lastLongTagDelimiter` (`;`).
- Keyboard toggle: Cmd/Ctrl-Shift-T (docs).

---

## 10. Notes

- **Kinds**:
  - Standalone notes.
  - Child (item) notes.
  - Notes in the reader context pane: the "Notes" tab lists all notes, with search and "Return to Notes List".
  - Notes open in a tab [8] by default (pref `openNoteInNewWindow` = false gives "Open notes in new windows instead of tabs"), or in a separate window.
- **Note editor features** (`note-editor.ftl`):
  - Headings 1–3, Paragraph, Monospaced.
  - Bulleted List, Numbered List, Block Quote.
  - Math Block and inline Math (LaTeX).
  - Text formatting: Bold, Italic, Underline, Strikethrough, Subscript, Superscript, Text Color, Highlight Text, Remove Color, Clear Formatting.
  - Align Left/Center/Right; Increase/Decrease Indent; Right-to-Left / Left-to-Right.
  - Insert Link (Cmd/Ctrl-K); Unlink.
  - Insert Citation / Add Citation / Edit Citation / Hide Citation; Show Item; Show on Page; Go to Page.
  - Tables: insert row above/below, column left/right; delete row/column/table.
  - Images: Copy Image, Save Image As….
  - Find and Replace (Replace, Replace All).
  - Show/Hide Annotation Colors; Show/Hide Annotation Citations.
  - Toggle Context Pane.
  - Word count [8].
  - Smart quotes (pref `note.smartQuotes`).
  - Custom CSS (pref `note.css`) and font family (pref `note.fontFamily`).
- **Embedding annotations**:
  - Drag annotations from the reader sidebar into a note, or use "Add to Note".
  - Annotations are inserted with a citation (parenthetical author–year link back to the page) and keep a link to the annotation location.
  - Image and ink annotations are inserted as images.
- **Annotation templates** (prefs):
  - `annotations.noteTemplates.title` = `<h1>{{title}}<br/>({{date}})</h1>`.
  - `annotations.noteTemplates.highlight` = `<p>{{highlight}} {{citation}} {{comment}}</p>`.
  - `annotations.noteTemplates.note` = `<p>{{citation}} {{comment}}</p>`.
  - Additional variables and templates such as tags, color and image are documented online (unverified detail).
- **Export**: notes export as Markdown or HTML ("Note Markdown" / "Note HTML" translators), with optional "Include Zotero Links".
- **Note Quick Copy**: pref `export.noteQuickCopy.setting`. Default is Markdown with app links, plus HTML without.
- **Legacy notes on attachments**: no longer supported. Use the "Migrate to …" button [8].
- Notes edited in a newer Zotero version are read-only with an update notice.
- [8]: search in long notes is much faster, and the cursor is preserved when one note is open in several editors.

---

## 11. Duplicate detection and merging

- **Detection** (`duplicates.js`):
  - Within a single library only.
  - Matches by ISBN (canonicalized to ISBN-13), DOI (case-insensitive) or normalized title.
  - When those match or are absent, also checks year (±1) and creators (at least one last name plus first initial).
  - Conflicting DOIs or ISBNs block a match.
  - [10.0.10]: titles differing only in typographic punctuation count as duplicates.
  - Items cannot be marked "not a duplicate" (per the docs).
- **Duplicate Items view**:
  - Selecting one item co-selects its set. Alt/Option-click selects a single item; Cmd/Ctrl-click deselects.
  - The item pane shows "Merge N Items":
    - Choose the master version ("Choose the version of the item to use as the master item").
    - Per-field version pickers ("Select version of {field} field").
    - Abstract section shown [10].
- **Merge rules**:
  - Top-level regular items of the same item type only, with write access.
  - Collections, tags, notes, attachments and relations from the merged items are kept. The non-master items go to the Trash with a merge relation, so word processor citations remain valid.
  - Trashed attachments are not merged [9].
  - Undoable [10].
- Merge can also be invoked anywhere via the context menu "Merge Items…".

## 12. Retracted items (Retraction Watch)

- Pref `retractions.enabled` (default true).
- Items are matched by DOI or PMID against Retraction Watch data. Matching uses DOI hash prefixes (`TYPE_DOI`/`TYPE_PMID`, plus a local cache file).
- **UI**:
  - Banner alert "An item in your database has been retracted" with "View Item(s)".
  - Red "This work has been retracted" banner in the item pane, with "Retracted on {date}", "Retraction Notice", "More details", and "Data from Retraction Watch".
  - "Retracted Items" virtual collection.
  - "Hide warning for replaced work…" for retracted-and-replaced items.
- **Citing**:
  - The citation dialog warns: "The item you are citing has been retracted. Do you still want to add it to your document?"
  - Document refresh warns: "A citation in your document has been retracted", with "Don't warn me about this item again".
- [10]: the banner is skipped during the initial sync on a new computer.

---

## 13. Attachments and files

### 13.1 Attachment kinds
- **Stored file**: copied into the `storage/` subfolder of the data directory; syncable.
- **Linked file**: points to an external path; not synced by Zotero.
- **Web link**: a URL.
- **Snapshot**: HTML saved with SingleFile via the Connector (`/connector/saveSingleFile`).
- "Embedded image" attachments in notes.
- Supported in the reader: PDF, EPUB (fixed-layout EPUBs from [9]) and HTML snapshots. Images, audio and video preview in the item pane.
- Executables cannot be opened from Zotero. Opening a file from a web link prompts for confirmation.

### 13.2 Settings → General → File Handling
- "Automatically attach associated PDFs and other files when saving items" (`downloadAssociatedFiles`).
- "Automatically retrieve metadata for PDFs and ebooks" (`autoRecognizeFiles`).
- "Automatically take snapshots when creating items from web pages" (`automaticSnapshots`).
- File handler per type: "Open PDFs using", "Open EPUBs using", "Open snapshots using". Choices are Zotero (built-in), System Default or Custom… (prefs `fileHandler.pdf/.epub/.snapshot`).
- Hidden prefs: `launchNonNativeFiles`; `fallbackLauncher.unix` = `/usr/bin/xdg-open`; `translators.attachSupplementary` / `supplementaryAsLink`.

### 13.3 File renaming
- **Configure File Renaming…** [8] dialog. [7] had "Customize Filename Format…".
  - "Library:" selector. Per-group templates [9]; group admins configure them.
  - "Automatically rename files" (`autoRenameFiles`, default true).
  - "Rename files of these types": PDF, Ebook, Image, Audio, Video (`autoRenameFiles.fileTypes`, default PDF+EPUB).
  - "Rename linked files" (`autoRenameFiles.linked`, default false).
  - "Filename Template" with live "Preview". Validation errors are shown [10].
  - "Rename Files…" / "Preview Changes…" opens a preview window listing old → new names before renaming.
  - After a template change, a prompt offers "Preview Changes…" or "Keep Existing Filenames".
- **Continuous renaming** [8]: filenames stay in sync when parent metadata changes (`autoRenameFiles.onMetadataChange`). Also triggers on item type changes [9.0.6].
- **Initial renaming**: files saved from the web (Connector, Add by Identifier, Find Full Text) are always renamed. The first stored PDF/EPUB added to an item and files recognized by Retrieve Metadata are renamed by default. Additional attachments are not renamed, to protect supplementary files.
- **Template language**:
  - The template is stored as the synced library setting `attachmentRenameTemplate`.
  - Default: `{{ firstCreator suffix=" - " }}{{ year suffix=" - " }}{{ title truncate="100" }}`.
  - Variables: `authors`, `editors`, `creators` (plus `*Count`), `firstCreator`, `itemType`, `attachmentTitle`, `year`, `accessDate` [8], and any item field.
  - Parameters: `start`, `truncate`, `prefix`, `suffix`, `case` (upper / lower / sentence / title / hyphen / snake / camel / pascal), `replaceFrom` / `replaceTo` / `regexOpts`, `match`, `max`, `name` (family-given / given-family / given / family), `name-part-separator`, `join`, `initialize` (full / given / family), `initialize-with`, `localize`, `timeZone` [8].
  - Conditionals: `{{ if }} / {{ elseif }} / {{ else }} / {{ endif }}`, with `==` and numeric `< <= > >=` comparisons.
- **Attachment titles vs filenames** [7/8]:
  - Primary attachments keep simple titles ("PDF", "Full Text PDF", "Preprint PDF", "Accepted Version", "Submitted Version", "Snapshot").
  - "Normalize Attachment Titles…" fixes old titles.
  - "Show attachment filenames in the items list" shows filenames instead.
  - Adding multiple files at once uses extension-less filenames as titles [8].

### 13.4 Find Full Text (formerly "Find Available PDF")
- Item context menu "Find Full Text". Also runs automatically when saving by identifier.
- Resolver methods, in order:
  1. DOI (publisher landing page via translators).
  2. URL field.
  3. Open-access ("oa"): Zotero's OA lookup (Unpaywall-derived data on Zotero servers; derivation per public docs, unverified in source).
  4. Custom resolvers (hidden pref `findPDFs.resolvers`, a JSON list with `url` containing `{doi}` and selector/attribute mappings).
- Also uses PMCID. Results are labelled "Open-Access PDF" or "PDF (method)". Saved files are renamed.

### 13.5 Retrieve Metadata (Recognize document)
- Runs automatically for standalone PDFs and EPUBs (`autoRecognizeFiles`), or manually from the context menu.
- Extracts identifiers (DOI, ISBN, arXiv) or uses Zotero's recognizer service to create a parent item.
- Progress window ("Metadata Retrieval"). Errors: no OCR text, no matches, file not found.
- "Undo Retrieve Metadata" restores the standalone file.

### 13.6 Linked attachment base directory
- Settings → Advanced → Files and Folders → "Linked Attachment Base Directory".
  - "Base directory: Choose…" (`baseAttachmentPath`, `saveRelativeAttachmentPath`).
  - "Revert to Absolute Paths…".
- Files inside the base directory are stored with relative paths so they resolve on several computers. The base directory cannot be inside the data directory.
- **Missing-file handling**: "File Not Found" dialog with "Locate…".
  - Auto-relink when a same-named file is found in the base directory ("File Located Automatically": Relink / Relink All / Locate Manually…).

### 13.7 Other
- Convert Linked Files to Stored Files (Tools menu).
- Drag files from the OS onto items (adds child attachments) or into empty space (adds standalone attachments; the drop target is fixed for Unfiled in [10.0.10]).
- URLs dropped from Firefox are no longer saved [8]; use the Connector.

---

## 14. Built-in reader (PDF, EPUB, snapshot)

### 14.1 Opening
- Opens in tabs by default. Pref `openReaderInNewWindow` gives "Open files in new windows instead of tabs". [11β]: a "new window" is a full main window.
- Last position is restored. Pref `reader.lastSidebarTab` remembers the sidebar tab [8].
- Opening an attachment or turning pages updates its Last Read time [9].
- Password-protected PDFs prompt for the password. Encrypted (DRM) EPUBs cannot be opened.

### 14.2 Toolbar and annotation tools
- **Sidebar toggle**: Annotations / Thumbnails (PDF) / Outline (with search).
- **Annotation tools**:

  | Tool | Formats | Shortcut |
  | --- | --- | --- |
  | Highlight Text | all | Alt/Option-1 |
  | Underline Text | all [7] | Alt/Option-2 |
  | Note (sticky) | all | Alt/Option-3 |
  | Add Text | PDF [7] | Alt/Option-4 |
  | Select Area (image annotation) | PDF | Alt/Option-5 |
  | Draw (ink, with Size) | PDF [7] | Alt/Option-6 |
  | Eraser | PDF | Alt/Option-7 |

  - Pointer/select tool: `S`. Hand tool: `H` (PDF).
  - Pref `reader.textSelectionAnnotationMode` (default `highlight`).
  - Pref `reader.autoDisableTool.{note,text,image}`, setting "Turn off note, text, and image annotation tools after each use".
- **Colors** (8; picked with "Pick a Color", keys 1–8 while a tool is active, cycle with Alt/Option-8 for PDF or Alt/Option-4 for EPUB/snapshot):

  | Name | Hex |
  | --- | --- |
  | Yellow | #ffd400 |
  | Red | #ff6666 |
  | Green | #5fb236 |
  | Blue | #2ea8e5 |
  | Purple | #a28ae5 |
  | Magenta | #e56eee |
  | Orange | #f19837 |
  | Gray | #aaaaaa |
  | Black (ink and text only) | #000000 |
- **Creating from keyboard**: select text with Find, then Ctrl+Alt/Option+1–5. Arrow keys move a selected annotation; Shift+arrows resize.
- **Annotation sidebar**:
  - Search Annotations; filter by tag, color or author.
  - Each card has a comment field ("Add comment"), tags ("Add tags…"), and a menu button.
  - Multi-select and drag into notes.
- **Annotation context menu** (`context-menu.js`):
  - Colors.
  - Add to Note.
  - Edit Annotation Text; Edit Page Number…, applied to this annotation / selected annotations / this page / this page and later pages / all pages, or Auto-Detect.
  - Copy; Copy Link (zotero://open-pdf link to the annotation); Copy Image / Save Image As… (image annotations).
  - Convert to Highlight / Convert to Underline.
  - Merge (ink annotations; unverified scope).
  - Delete.
  - Spell-check options in the annotation text box [8].
- **Thumbnails context menu**: Rotate Left / Rotate Right; Delete pages ("Delete Pages" with confirmation; writes to the PDF file).
- **Document context menu**: zoom options, Split Horizontally/Vertically, Previous/Next Page, Read Aloud from Here [9], Clear Selection, Copy Image / Save Image As… (EPUB/snapshot images [8]).
- **Find in Document** (Cmd/Ctrl-F; Cmd/Ctrl-G next, Cmd/Ctrl-Shift-G previous): Highlight all, Match case, Whole words. A result can be turned into a highlight or underline from the keyboard.
- **Split view**: horizontal or vertical. Two views of the same document scroll independently.
- **Smart reference popup** [7]: hovering over a citation or internal link previews the reference or figure.
- **Navigation**: page number box (Cmd/Ctrl-Alt-G); Back/Forward after following links; first and last page.
- **Print** (Cmd/Ctrl-P), with an "Include annotations" option. Dark styling is not applied to prints [9].

### 14.3 Appearance panel [8]
- **View settings** (per document):
  - PDF: scroll mode Vertical / Horizontal / Wrapped; spreads None / Odd / Even.
  - EPUB: flow Paginated / Scrolled; columns Single / Double.
  - Ebooks/snapshots: line height, word spacing, letter spacing, page width, "Use original font", with revert-to-default for each.
  - Ebook font family (pref `reader.ebookFontFamily`, default Georgia) and hyphenation (pref `reader.ebookHyphenate`) live in Settings → General → "Ebooks and Reading Mode".
- **Themes** (global; apply to PDF, EPUB, snapshot and the item-pane preview):
  - Built-in: Original, Snow, Sepia, Dark, Black.
  - "Add Theme": Theme Name plus Foreground and Background colours; other colours are derived. Option "Invert Images".
  - Separate themes for light and dark mode (prefs `reader.lightTheme`, `reader.darkTheme` = `dark`).
  - Scanned PDFs are recoloured where possible [8; improved 9].
- **Reading Mode**:
  - Webpage snapshots [8]: Readability-style reflow.
  - PDFs [10]: reflowable text with font, size and line spacing controls. Figures and tables are rendered as in the PDF. Highlight, underline and note annotations work and sync with the PDF view. "Reading Mode is not supported in this document" for some files.

### 14.4 Read Aloud [9]
- **Start**: headphones button in the reader toolbar, R/L, "Read Aloud from Here", or clicking in the left margin.
  - Shortcut changed in [10] to Cmd/Ctrl-Shift-L/R.
  - Works on PDF, EPUB and snapshots.
- **Controls**:
  - Play/Pause (Space).
  - Skip to Previous/Next Sentence (←/→) and Paragraph (Alt/Option-←/→).
  - Reading Speed (up to 3×, 9.0.4).
  - Voice, Language, Region (Automatic).
  - Remaining reading time.
- **Voice Mode**:
  - Local: OS voices; offline; no account; free.
  - Standard: Zotero Voices on Zotero servers. Requires an account; unlimited with a Zotero Storage subscription, otherwise 2 hours/month.
  - Premium: external TTS providers; multilingual; quota-based. "Add more time" when the quota runs out, and "Premium voice time is available again" notices.
  - First-run voice picker.
- **Annotate Sentence** (H/U, or the button). Highlights or underlines the last-heard sentence. Its popup lets you move or extend by sentence, delete, change colour, or switch between highlight and underline; the panel can be moved [10].
- **Highlight granularity** setting: paragraph / sentence (default [10]) / word (pref `reader.readAloud.highlightGranularity`).
- [10] skips in-text citations, headers, footers, tables, figures and equations, and reads across columns and pages.
- The last reading position syncs across devices.

### 14.5 Context pane (reader right pane)
- Toggle Context Pane. Two modes: "Item" (item pane for the parent) and "Notes" (notes list, search, open a note inline, new note from annotations).
- Context-pane notes can open in a new tab or window [11β].

### 14.6 Annotation storage and import/export
- Annotations are stored in the Zotero database, not in the file. They sync and are visible on iOS, Android and web.
- File → Import Annotations… moves annotations embedded in the PDF file into Zotero. Read-only annotations from other users or apps show as "Read-only".
- File → Save As… / Export PDF… writes a PDF with annotations.
- Import Ebook Annotations… reads Calibre and KOReader annotations (7.x; exact version unverified).

---

## 15. Citations and bibliographies

### 15.1 Create Bibliography dialog
Opened from the item or collection context menu, or by dragging. Options:
- Citation Style (with "Manage Styles…").
- Language.
- Display citations as Citations or Notes.
- Output Mode: Citations / Bibliography.
- Output Method: Save as RTF, Save as HTML, Copy to Clipboard, Print.
- Pref `export.bibliographySettings`.

### 15.2 Quick Copy
- Settings → Export → Quick Copy:
  - **Item Format**: any installed CSL style or export format. Default: Chicago (shortened notes-bibliography) (`export.quickCopy.setting`).
  - **Language** (for styles).
  - "Copy as HTML".
  - **Note Format**: Markdown + Rich Text/HTML, or another note export (`export.noteQuickCopy.setting`).
  - **Site-Specific Settings**: per Domain/Path (e.g., wikipedia.org) → format; Edit/+/-.
  - "Disable Quick Copy when dragging more than N items" (`export.quickCopy.dragLimit`, default 50).
- **Usage**:
  - Cmd/Ctrl-Shift-C copies bibliography entries; Cmd/Ctrl-Shift-A copies citations (keys configurable in Advanced → Shortcuts).
  - Drag items into a text box gives a bibliography; Shift-drag gives citations.
  - Edit → Copy Bibliography / Copy Citation / Copy Note / Copy Annotations.
  - Annotations and notes can be Quick-Copied [8].

### 15.3 Styles (Settings → Cite)
- **Style Manager** (redesigned [8] to make clear that styles are not "selected" there):
  - List of installed CSL styles.
  - "Get Additional Styles…": opens the style repository browser; over 10,000 styles.
  - "Add from File…".
  - Delete/Backspace removes a style.
  - "Restore Default Styles…".
- Styles also install from `.csl` links via the Connector (`/connector/installStyle`), with validation warnings for non-CSL-1.0.2 files.
- CSL 0.8 styles are supported again [10.0.2].
- **Citation Options**:
  - "Include URLs of paper articles in references" (`export.citePaperJournalArticleURL`). When off, URLs are included for journal, magazine and newspaper articles only if they have no page range.
  - Automatic journal abbreviations (`cite.automaticJournalAbbreviations`): MEDLINE abbreviations in documents.
- **Tools**: Style Editor (edit CSL with live preview and locator controls) and Style Preview (preview the selected items in all styles).
- **Locales**: CSL locales are bundled. Per-document or per-export language selection. The locale selector is disabled when a style specifies `default-locale` [9.0.6].
- Hidden pref `cite.useCiteprocRs` existed in 10.0 and was removed in main.

### 15.4 Word processor integration
- **Plugins**:
  - Microsoft Word (Windows; macOS, with the Word startup-folder install flow and banner).
  - LibreOffice (integration port pref `integration.port` = 50001).
  - Google Docs (through the Zotero Connector, endpoints `/connector/document/*`).
  - Install or reinstall from Settings → Cite → Word Processors: "Install {X} Add-in" / "Reinstall {X} Add-in" / "Manual Installation".
- **Document actions**:
  - Add/Edit Citation.
  - Add/Edit Bibliography (Edit Bibliography dialog: add uncited items, remove cited items, edit reference text).
  - Add Note (insert a Zotero note with live citations).
  - **Add Annotation** [9]: insert annotations with live citations; image and ink annotations are inserted as images; option "Include Comments".
  - Refresh.
  - Document Preferences.
  - Unlink Citations.
- **Document Preferences**:
  - Citation Style and Language.
  - Display Citations As: Footnotes / Endnotes (note styles).
  - "Store citation as bookmarks" (Word/LibreOffice interchange) vs fields.
  - "Automatically update citations": when off, pending updates are highlighted and Refresh applies them (pref `integration.autoRegenerate`).
  - "Use MEDLINE journal abbreviations".
  - "Switch to a Different Word Processor…" (export/import document).
- **Citation dialog** [8 redesign] (replaces Quick Format "red bar", classic dialog and Add Note dialog):
  - **List mode**: search across libraries by title/creator/year, citation key [9], DOI or ISBN. Sections: Selected Items, Open Documents, Cited ("in this document").
  - **Library mode**: collection browser, items table, "Add all". The collections pane is resizable [10]; + adds all selected items [10].
  - Default mode setting "Citation Dialog Mode": Last Used / List Mode / Library Mode (`integration.citationDialogMode`).
  - **Bubbles**: click or ↓ opens details: Page/locator type and value, Prefix, Suffix, "Omit Author", "Show in Library", Remove.
  - Locators can be typed inline (e.g., "history l. 10", or "10-15" after a bubble).
  - "Keep sources sorted" (Citation Settings).
  - **Citation preview pane** [10].
  - Mode buttons: Add/Edit Citation, Add Note, Add Annotations [9].
  - Accept with Cmd/Ctrl-Enter; Escape discards.
  - Hidden prefs: `useClassicAddCitationDialog` (legacy), `keepAddCitationDialogRaised`.
- **Mendeley citation import** (relinking Mendeley Desktop citations) on document open (`integration.dontPromptMendeleyImport`).
- **Retraction warnings** in documents (§12).
- Word plugin template upgrade prompts [11β].

### 15.5 RTF Scan
See §1.5.

### 15.6 Reports
- "Generate Report from Item(s)/Collection/Search…" renders an HTML report in a window (`zotero://report/...`) that can be printed or saved.
- Prefs `report.includeAllChildItems` and `report.combineChildItems`.
- Sort is controlled by `zotero://data` / report URL parameters.

---

## 16. Import and export

- **Import wizard** (File → Import…):
  - **Sources**:
    - "A file (BibTeX, RIS, Zotero RDF, etc.)".
    - "A folder of PDFs or other files": file types PDFs plus "Other files by pattern" such as `*.jpg,*.png`; "Recreate folder structure as collections".
    - "Mendeley Reference Manager (online import)": OAuth/credential login; "Download new items only"; "Relink Mendeley Desktop citations".
  - **Options**:
    - "Place imported collections and items into new collection".
    - File handling: "Copy files to the Zotero storage folder" vs "Link to files in original location".
  - Import settings are remembered [8].
  - Opening a supported file with Zotero prompts "Import into new collection" (`import.createNewCollection.fromFileOpenHandler`).
- **Import translators** (type 1 or 3, verified in `zotero/translators`):
  - BibTeX; RIS; Endnote XML; CSL JSON; MODS; Refer/BibIX; RefWorks Tagged.
  - Bibliontology RDF; generic RDF (Zotero RDF, Dublin Core, etc.).
  - MARC; MARCXML; PubMed XML; MEDLINE/nbib; Web of Science Tagged.
  - Citavi 5 XML; Primo Normalized XML; Datacite JSON; Crossref Unixref XML; Bookmarks (Netscape HTML); COinS.
  - Mendeley database import (Mendeley Desktop SQLite; errors for unreadable or in-use databases [11β strings]).
- **Export dialog** (Export Library / Collection / Items):
  - Format.
  - Translator Options: Export Notes, Export Files, Include Annotations, Include Zotero Links, Use Journal Abbreviation, Character Encoding (shown when `export.displayCharsetOption` is on).
  - Default format: Zotero RDF (`export.lastTranslator`).
- **Export translators** (type 2 or 3):
  - Zotero RDF; BibTeX; BibLaTeX; RIS; CSL JSON; CSV; Endnote XML; MODS; Refer/BibIX; RefWorks Tagged.
  - Bibliontology RDF; Unqualified Dublin Core RDF; TEI (listed in the local API format map); Wikipedia Citation Templates; Bookmarks; COinS.
  - Note Markdown; Note HTML; Evernote (type 2).
- **Export PDF(s)…**: writes PDFs with embedded annotations.
- **Mendeley online import fixes** [10.0.10].

---

## 17. Feeds (RSS/Atom)

- **Add**: File → New Feed ▸ From URL… / From OPML… (bulk import of an OPML list).
- **Feed Settings dialog**: URL; Title; "Update feed every N hour(s)"; "Remove read feed items after N day(s)"; "Remove unread feed items after N day(s)".
- **Defaults** (Settings → Advanced → Feeds):
  - Sorting: Newest items first / Oldest items first (`feeds.sortAscending`).
  - "Feed Defaults": `feeds.defaultTTL` = 1 hour; `defaultCleanupReadAfter` = 3 days; `defaultCleanupUnreadAfter` = 30 days.
- **Feed items**: read-only items with a Read/Unread state. Selecting an item marks it read (unverified timing).
  - Toggle with `` ` `` (Cmd/Ctrl-Shift-` in the docs).
  - Mark All read/unread with Cmd/Ctrl-Shift-R (`keys.toggleAllRead`).
  - "Add to My Library" / "Add to '{collection}'" uses translators to fetch full metadata and files.
  - "Show in Feed".
- **Feed context menu**: Refresh Feed, Mark Feed as Read, Edit Feed…, Unsubscribe…; Refresh All Feeds / Mark All Feeds as Read on the Feeds header.
- Feeds sync as a library setting (unverified).
- In multi-feed views, items show a Feed column and the date by default.

---

## 18. Sync

### 18.1 Settings → Account (named "Sync" until [10])
- **Data Syncing**:
  - Log In through the browser [9]: web-based login with password managers and two-factor authentication; status "Waiting for login…".
  - Create Account; About Syncing.
  - Username and Email shown [9].
  - Log Out…; Switch Accounts…, which removes local data (type-to-confirm "remove local data", then "Remove Data and Restart").
  - Before [9], the pane had username/password fields.
- **Sync**:
  - "Sync automatically" (`sync.autoSync`).
  - "Sync full-text content" (`sync.fulltext.enabled`). Shares the indexed text so other devices can search files they don't hold locally.
  - "Choose Libraries…": choose which group libraries to sync.
- **File Syncing**:
  - "Sync attachment files in My Library using": Zotero Storage or WebDAV (`sync.storage.protocol` `zotero`/`webdav`).
  - WebDAV: URL scheme http/https, URL, Username, Password, "Verify Server". The username is trimmed [10.0.10].
  - "Download files": "at sync time" or "as needed" (separately for My Library and groups).
  - "Sync attachment files in group libraries using Zotero Storage".
  - Zotero Storage terms link.
  - When switching to WebDAV, offers "Purge Attachment Files on Zotero Servers?".
- **Reset** → "Show Reset Options…" opens the Sync Reset subpane. Options:
  - "Replace Online Library": overwrites the online library with local data. Type-to-confirm "delete online library"; reports how many remote items will be deleted.
  - "Reset Data Sync History": merges local and remote data, ignoring sync history.
  - "Reset File Sync History": compares all attachment files with the storage service.
  - Older strings also include "Restore from Online Library" / "Replace Local Data".
- **Credentials**: the API key and WebDAV password are encrypted with the OS keychain [10]. Fallback is "Save Anyway" (unencrypted), plus login-manager repair.

### 18.2 Sync behavior
- Automatic sync a few seconds after changes; manual via the toolbar Sync button (key pref `keys.sync` = Y; binding unverified).
- **Status messages**: waiting, preparing, logging in, getting updated data, processing, uploading, upload accepted, syncing files (per library, with remaining count), syncing full-text content.
- **Conflict resolution window**: Local Item vs Remote Item, with Merged Item preview; "Choose this version"; "Use the local/remote version for all remaining conflicts". The same applies to files (Local File / Remote File).
  - Automatic rules: deleted-vs-modified, collection membership merges, tag merges (keep the most recent). Alerts point to the Error Console.
- **Storage**: Zotero Storage has 300 MB free (per docs). Group file sync requires Zotero Storage. WebDAV is for personal libraries only.
- **Prefs**: `sync.storage.maxDownloads` = 4, `maxUploads` = 2, `deleteDelayDays` = 30, `sync.server.compressData`.
- **Sync reminders**: set-up reminder and auto-sync-off reminder (`sync.reminder.*`).
- Synced library settings include tag colors, the file-rename template, last page index/position, and last-read times [9].
- The Connector can delay sync while saving (`/connector/delaySync`).
- [9]: external local file changes are detected without scanning all files, with fewer remote checks.

### 18.3 Groups
- Created on zotero.org (File → New Group… opens the site).
- Group libraries appear in the collections pane. Write access depends on role.
- Per-group file-renaming settings [9]. Added By / Modified By [9].
- "When copying items between libraries, include": child notes, child snapshots and imported files, annotations, child links, tags (prefs `groups.copy*`).

---

## 19. Locate and OpenURL

- Settings → General → **Locate**: "Library Lookup can find a resource online using your library's OpenURL resolver." Resolver dropdown (from a resolver directory, or Custom) and Base URL (`openURL.resolver`).
- Locate menu (item pane side navigation; §5.1): View Online, Library Lookup, open file entries, plus custom lookup engines ("Manage Lookup Engines…": enable, disable and reorder engines).
- If no resolver is set: "You must choose a resolver from the General pane".

## 20. Proxies
- Hidden prefs:
  - `proxies.autoRecognize`, `proxies.transparent`, `proxies.disableByDomain` / `disableByDomainString` (`.edu`), `proxies.showRedirectNotification`.
  - `triggerProxyAuthentication` and `proxyAuthenticationURLs` (list of publisher sites used to trigger proxy login).
- The "Proxy Recognized" dialog strings remain ("Only add proxies linked from your library…").
- Proxy configuration UI lives in the Zotero Connector. Desktop shares proxies with it via `/connector/proxies`; the desktop Proxies pane UI was removed in [7] (unverified exact version; the strings remain in `preferences.dtd`).
- [10]: the Safari connector gained proxy detection and redirection.

---

## 21. Settings panes

Built-in panes from `preferencePanes.js`: General, Account (formerly Sync), Export, Cite, Advanced, and the Sync Reset subpane. Plugin panes are added through `Zotero.PreferencePanes.register`. The window has a settings search box ("Fixed settings search" in 9.0.6).

### 21.1 General
- **Appearance and Language**:
  - Color Scheme: Automatic / Light / Dark (`browser.theme.toolbar-theme`).
  - Language: UI locale (restart).
  - Item Pane Header: None / Title / Title, Creator, Year / Bibliography Entry, with Header Citation Style and Header Language.
- **Tabs and Windows** [11β section; earlier these options sat under Reader]:
  - "Open new library tabs to": last opened collection / specific library or collection [11β].
  - "Show reader tabs as": Title - Creator - Year / Creator - Year - Title / Filename.
  - "Open files in new windows instead of tabs".
  - "Open notes in new windows instead of tabs" [8].
- **File Handling**: see §13.2.
- **File Renaming**: intro text plus "Configure File Renaming…" (§13.3).
- **Attachment Titles** [8]: "Show attachment filenames in the items list".
- **Reader**:
  - Open PDFs / EPUBs / snapshots using: Zotero / System Default / Custom….
  - "Turn off note, text, and image annotation tools after each use".
- **Ebooks and Reading Mode**: Font; "Enable automatic hyphenation"; note that other appearance options are set per document. In [7] this was "Ebook font".
- **Read Aloud** [10]: "Highlight current" paragraph / sentence / word.
- **Locate**: Resolver and Base URL.
- **Miscellaneous**:
  - "Automatically tag items with keywords and subject headings".
  - "Automatically remove items in the trash deleted more than N days ago".
- **Groups**: "When copying items between libraries, include": child notes / child snapshots and imported files / annotations / child links / tags.

### 21.2 Account
See §18.1.

### 21.3 Export
- Quick Copy: Item Format, Language, Copy as HTML, Note Format, Site-Specific Settings, drag limit. See §15.2.

### 21.4 Cite
- Style Manager; Citation Dialog ("Citation Dialog Mode") [8]; Citation Options (include URLs of paper articles).
- Tools: Style Editor, Style Preview.
- Word Processors: install or reinstall the Word and LibreOffice add-ins.

### 21.5 Advanced
Tabs: General, Files and Folders, Shortcuts, Feeds, Search, Config Editor.
- **General / Miscellaneous**:
  - "Automatically check for updated translators and styles" with "Update now" (`automaticScraperUpdates`).
  - "Report broken site translators" (`reportTranslationFailure`).
  - **Local API** [7]: "Allow other applications on this computer to communicate with Zotero" (`httpServer.localAPI.enabled`, default off). Shows "Available at http://localhost:23119/api/".
  - "Clear Write Authorizations" [10].
  - If the HTTP server is disabled: "Enable and Restart".
- **Language and Region**: "Enable bidirectional text editing utilities" (`bidi.browser.ui`).
- **Files and Folders**:
  - **Linked Attachment Base Directory**: Choose… / Revert to Absolute Paths….
  - **Data Directory Location**:
    - Data Directory path, Choose…, "Show Data Directory".
    - "Use Custom Location…" / "Revert to Default Location…" [11β labels]. A "(specified via command line)" note appears when relevant.
    - "Migrate To New Default Location…".
    - Warnings for cloud-storage folders, non-writable folders, and folders inside the installation directory.
  - **Database Maintenance**:
    - "Check Database Integrity".
    - "Reset Translators…" / "Reset Styles" / "Reset Translators and Styles".
    - Backups: `backup.numBackups` = 2, interval 1440 min. [10] dropped versioned backups and auto-compacts the database (`vacuum.*`).
- **Shortcuts** (Cmd/Ctrl-Shift + key; "Changes take effect after restart"):

  | Action | Pref | Key |
  | --- | --- | --- |
  | Create a New Item | `keys.newItem` | N |
  | Create a New Note | `keys.newNote` | O |
  | Focus Libraries Pane | `keys.library` | L |
  | Quick Search | `keys.quicksearch` | K |
  | Copy Selected Item Citations to Clipboard | `keys.copySelectedItemCitationsToClipboard` | A |
  | Copy Selected Items to Clipboard | `keys.copySelectedItemsToClipboard` | C |
  | Mark All Feed Items As Read/Unread | `keys.toggleAllRead` | R |

  - Also `keys.saveToZotero` = S (Connector), `keys.sync` = Y, `keys.toggleRead` = `` ` ``, `keys.showTabsMenu` = `;`.
- **Feeds**: Sorting; Feed Defaults (§17).
- **Search / Full-Text Cache**:
  - "Maximum characters to index per file" (`fulltext.textMaxLength`, default 500000).
  - "Maximum pages to index per file" (`fulltext.pdfMaxPages`, default 100).
  - Index Statistics.
- **Config Editor**: about:config-style editor for all prefs. Prefs set via `user.js` trigger a warning and are reverted [10.x].

### 21.6 Other notable hidden prefs
- `firstRunGuidance`.
- `streaming.enabled` (WebSocket streaming updates for sync).
- `httpServer.enabled` / `httpServer.port` = 23119 ("ZO" in ASCII).
- `zeroconf.server.enabled` = false.
- `browserRequest.timeout`.
- `purge.*`.
- `translators.RIS.import.ignoreUnknown` / `keepID`.
- `warnOnUnsafeDataDir`; `useDataDir` / `dataDir`.
- `debug.*`.
- `itemPaneHeader.*`.
- `newLibraryTabTarget` [11β].

---

## 22. Keyboard shortcuts (consolidated)

Source: support doc "Zotero Keyboard Shortcuts" plus `R_keyboard-manager.js`.

- **Library**:
  - New item: Cmd/Ctrl-Shift-N. New note: Cmd/Ctrl-Shift-O.
  - Import: Cmd/Ctrl-Shift-I. Import from Clipboard: Cmd/Ctrl-Shift-Alt/Option-I.
  - Quick search: Cmd/Ctrl-Shift-K or Cmd/Ctrl-F. Focus collections pane: Cmd/Ctrl-Shift-L.
  - Toggle tag selector: Cmd/Ctrl-Shift-T.
  - Copy bibliography: Cmd/Ctrl-Shift-C. Copy citation: Cmd/Ctrl-Shift-A.
  - Feeds: mark all read Cmd/Ctrl-Shift-R; toggle read `` ` ``.
  - +/- expand/collapse; Cmd/Ctrl-A select all/count; colored tag keys 1–9.
  - Del / Shift-Del / Cmd-Delete: see §4.3.
  - Rename collection: F2 (Windows/Linux) or Return (Mac).
  - Shift-Enter adds a creator or saves Abstract/Extra.
  - Hold Ctrl/Alt/Option to highlight containing collections.
  - Undo/Redo: Cmd/Ctrl-Z, Cmd/Ctrl-Shift-Z [10].
  - [11β]: Cmd/Ctrl-T new library tab; Cmd/Ctrl-N new window.
  - Settings: Cmd-, (Mac).
- **Tabs**:
  - Ctrl-Tab / Ctrl-Shift-Tab; Ctrl-PgUp/PgDn.
  - Mac: Cmd-Shift-[ / ]; Cmd-Option-←/→.
  - Cmd/Ctrl-1…9 jumps to a tab.
  - Cmd/Ctrl-; opens the tabs menu.
  - Cmd/Ctrl-W closes the tab.
- **Reader**:
  - Tools: Alt/Option-1…7; cycle colour with Alt/Option-8 (PDF) or Alt/Option-4 (EPUB/snapshot); colours 1–8; S pointer; H hand.
  - Create from selection: Ctrl-Alt/Option-1…5.
  - Annotations: Cmd/Ctrl-A select all; arrows move; Shift-arrows resize; Del deletes; Cmd/Ctrl-Z/Shift-Z undo/redo; Escape deselects.
  - Find: Cmd/Ctrl-F / G / Shift-G. Go to page: Cmd/Ctrl-Alt-G.
  - Back/Forward: Alt-←/→ (Windows/Linux), Cmd-←/→ or Cmd-[ / ] (Mac), Ctrl-[ / ] (Linux).
  - Zoom: Cmd/Ctrl-= / - / 0. Print: Cmd/Ctrl-P.
  - Read Aloud: Cmd/Ctrl-Shift-R/L [10] (R/L in 9.0.1); Space; ←/→ by sentence; Alt/Option-←/→ by paragraph; H/U annotate. After annotating: ←/→ move, Cmd/Ctrl-←/→ extend, 1–8 colour, Del, Enter/Esc.
- **Note editor**: Bold/Italic/Underline Cmd/Ctrl-B/I/U; Cmd/Ctrl-K link; Cmd/Ctrl-F find and replace; Cmd/Ctrl-Shift-V paste without formatting; heading shortcuts (docs say these are not fully updated).
- **Citation dialog**: ←/↓ opens bubble details; Enter adds; Tab moves between items; Cmd/Ctrl-Enter accepts; Esc discards.

---

## 23. Plugin / add-on system [7 rewrite]

- **Management**: Tools → Plugins (add-ons manager): install from an `.xpi` file, enable/disable, remove, update.
  - "Restart in Troubleshooting Mode" disables all plugins.
  - Plugins can be blocked by Zotero ("This plugin has been disabled by Zotero: {reason}").
  - Plugin-provided `zotero://` handlers are blocked when dangerous [10.0.8]; the `zotero://plugin` and `zotero://ztoolkit-debug` extensions are blocked.
  - The stable build disables plugins that don't declare support for its version.
- **Architecture**:
  - Restartless bootstrapped plugins: `manifest.json` (WebExtension-style, `applications.zotero` id / update_url / version range) plus `bootstrap.js`.
  - Hooks: `install`, `startup`, `shutdown`, `uninstall`, `onMainWindowLoad`, `onMainWindowUnload`, plus [11β] `onLibraryViewLoad` and `onLibraryViewUnload`.
  - Fluent `.ftl` localization registered per plugin.
- **APIs**:
  - `Zotero.PreferencePanes.register` (settings panes).
  - `Zotero.ItemTreeManager.registerColumn(s)` (custom columns).
  - `Zotero.ItemPaneManager.registerSection` and `registerInfoRow` (item pane sections and Info rows).
  - `Zotero.MenuManager.registerMenu` [8] targets: `main/menubar/{file,edit,view,go,tools,help}`, `main/library/item`, `main/library/collection`, `main/library/addAttachment`, `main/library/addNote`, `main/tab`, `reader/pdf`, `reader/epub`, `reader/snapshot`, `reader/menubar/*` (deprecated [11β]) and `sidenav/locate`.
  - `Zotero.Reader.registerEventListener` (reader toolbar/sidebar/context-menu render hooks; details unverified).
  - `Zotero.Notifier` observers.
  - Undo integration [10].
  - Per-window prefs (`Zotero.Prefs.getForWindow` etc.) [11β].
- **Developer tools**: Run JavaScript; Error Console; browser toolbox (devtools; profiler fixed [10]); "Instantaneous rebuilding after code changes" [10]; debug output.
- **Command-line flags**: `-debug`, `-debug-text`, `-skip-bundled-files` in [11β]; older `-ZoteroDebug*` forms still work.

## 24. zotero:// protocol (from `ZoteroProtocolHandler.mjs`)

- `zotero://select/library/items/{key}` and `zotero://select/groups/{groupID}/items/{key}`. Also collections and searches (`library/collections/{key}`, `library/searches/{key}`), and legacy `select/items/{libraryID}_{key}`. Selects the object in the library.
- `zotero://open-pdf/library/items/{key}?page=N&annotation={key}` (also `groups/{id}/…` and ZotFile-style `open-pdf/{libraryID}_{key}/{page}`). Also `zotero://open/...` with `cfi=` (EPUB CFI) and `sel=` (CSS selector, for snapshots). Opens the attachment in the reader at a location.
- `zotero://attachment/library/items/{key}[/resourcePath]`: serves attachment content (used by the reader and snapshots).
- `zotero://data/library/collection/{key}/items?sort=…&direction=…`: data export view.
- `zotero://report/…` (collection/search/items reports; html/rtf/csv modes in source).
- `zotero://debug/`: debug output.
- `zotero://pdf.js/…`: internal viewer resources.
- Blocked: `zotero://plugin`, `zotero://ztoolkit-debug`.
- Copy Link in the reader and annotation citations in notes produce `open-pdf` links. Note Markdown export includes Zotero links.

## 25. Local HTTP server (port 23119, `httpServer.port`)

### 25.1 Connector endpoints (`/connector/*`, used by the browser Connector and Google Docs)
- **Session and status**: `ping`; `getSelectedCollection` (target picker; a tag autocomplete and note field were added to the save popup [8]); `updateSession` (change collection, tags or note after saving); `delaySync`; `getClientHostnames`.
- **Saving**: `saveItems`, `saveSnapshot`, `saveSingleFile`, `saveAttachment`, `saveStandaloneAttachment`, `saveAttachmentFromResolver`, `hasAttachmentResolvers`, `getRecognizedItem`.
- **Translators**: `getTranslators`, `getTranslatorCode`; `import` (import BibTeX/RIS etc. posted from the browser).
- **Other**:
  - `installStyle` (CSL style install).
  - `proxies` (proxy list shared with the Connector).
  - `sendToBack`.
  - `document/execCommand` and `document/respond` (Google Docs integration).
  - `/integration/macWordCommand` (Mac Word plugin).
- [9.0.2] added protections against websites triggering actions or detecting Zotero.

### 25.2 Local API [7, read-only; 10 adds writes] (`/api/*`)
- Off by default. Enable with "Allow other applications on this computer to communicate with Zotero".
- Mirrors Zotero Web API v3. User ID 0 means the local user. No Atom support.
- **Endpoints** (under `users/:userID` or `groups/:groupID`):
  - `/api/` (version header).
  - `items`, `items/top`, `items/trash`, `items/:key`, `items/:key/children`.
  - `items/:key/file` (GET download, PUT/POST upload; `/api/local/uploads/:uploadKey`), `items/:key/file/view`, `items/:key/file/view/url`, `items/:key/fulltext`.
  - `collections`, `collections/top`, `collections/:key`, `collections/:key/collections`, `collections/:key/items[/top]`, `…/tags`.
  - `searches`, `searches/:key`, `searches/:key/items` (actually executes saved searches, unlike the web API).
  - `tags`, `tags/:tag`.
  - `fulltext`; `groups`, `groups/:id`; `settings`; `publications/items[/top][/tags]`.
  - Schema endpoints: `/api/schema`, `itemTypes`, `itemFields`, `itemTypeFields`, `itemTypeCreatorTypes`, `creatorFields`.
- **Query parameters**: `format` (json, keys, versions, bib, or export formats bibtex, biblatex, bookmarks, coins, csljson, csv, mods, refer, rdf_bibliontology, rdf_dc, rdf_zotero, ris, tei, wikipedia), `include`, `style`, `locale`, `linkwrap`, `q`/`qmode`, `tag`, `itemType`, `itemKey`, `since`, `sort`/`direction`, `limit`/`start`, `includeTrashed`.
- Results are unpaginated by default. No rate limit.
- **Writes** [10]: POST/PUT/PATCH/DELETE require a local API key.
  - Obtain one with POST `/api/local/authorize` `{appName}`. The user sees a modal: Allow (one-time key) / Always Allow / Deny. Keys are revoked with "Clear Write Authorizations".
  - Send the key via the `Zotero-API-Key` header, `?key=` or `Authorization: Bearer`.
  - Every response has a `Zotero-Server-ID` header. Writes must echo it back (428 if missing, 412 if mismatched).
  - Batch limit: 50 objects. Form-encoded `+` decodes as a space [10.0.6].

## 26. ZoteroBib and related services
- ZoteroBib (zbib.org) is a separate web app. The desktop client has no ZoteroBib-specific menu or setting; I found none in the locale or UI sources. Items move between them only through standard export/import or the Connector (unverified).
- Related services used by the desktop client:
  - zotero.org sync (data plus Zotero Storage) and the web library.
  - Zotero Voices (Read Aloud [9]).
  - Translation and recognition servers for Retrieve Metadata and identifier lookup.
  - Retraction Watch data feed.
  - The style repository (Get Additional Styles).
  - Find Full Text OA lookup.
  - Zotero Connector (Chrome, Firefox, Edge, Safari; Safari rebuilt in [10]).

---

## 27. Version deltas (headline features)

- **Zotero 7 (Aug 2024)**:
  - Redesign: item pane sections with side navigation, customizable header, dark mode, Compact/Comfortable density, new icon.
  - Native Apple Silicon and 64-bit Windows/ARM builds.
  - Reader 2.0: EPUB and snapshot reading/annotation; underline, ink and text annotations; smart reference popups.
  - Citation dialog suggests selected or open items.
  - Collection search filter; tabs menu; attachment previews; collections and searches go to the Trash; Libraries and Collections section.
  - Customizable file-renaming templates.
  - Accessibility work.
  - New plugin architecture.
  - Local API (read-only).
  - Settings reorganized into General / Sync / Export / Cite / Advanced.
- **Zotero 8 (22 Jan 2026)**:
  - Unified citation dialog with List and Library modes, DOI/ISBN search, typed locators.
  - Annotations in the items list (searchable, taggable, Quick Copy).
  - Reader Appearance panel with themes (replaces "Use Dark Mode for Content").
  - Note tabs; redesigned tabs menu (Cmd/Ctrl-;).
  - Continuous file renaming; "Rename File to Match Parent Item" button; Configure File Renaming dialog with bulk rename.
  - Normalize Attachment Titles; "Show attachment filenames" option.
  - Reading Mode for snapshots.
  - ARM64 Linux build.
  - Item pane: toggle button, reorderable sections, delete attachments, drag from the pane.
  - Drag to Trash; collections auto-expand on drag.
  - Relate Items; hide My Publications; Note Info section with word count.
  - Spell-check in annotation comments; copy or save images from EPUB/snapshot.
  - Connector save popup: tag autocomplete and note field.
  - `accessDate` / `timeZone` in renaming templates.
  - "Rights" field relabelled "License".
  - Dropped macOS ≤10.14 and Windows 7/8.
  - Developer: `Zotero.MenuManager`.
- **Zotero 9 (10 Apr 2026)**:
  - Read Aloud (Local, Standard and Premium voices; Annotate Sentence; synced position).
  - Recently Read collection, Last Read column, Attachment Last Read condition.
  - "Add Annotation" in word processor plugins.
  - Added By / Modified By columns (groups); per-group file renaming.
  - About 20% lower startup memory; APFS cloning on Mac.
  - Web-based login with two-factor authentication.
  - Improved RTF Scan; fixed-layout EPUB.
  - Citation Key column and search; View Online for PMID/PMCID; +/- expand one level.
- **Zotero 10 (17 Aug 2026; current 10.0.10)**:
  - In-window Advanced Search with nested groups, result levels, new annotation and count conditions, and is empty / is not empty.
  - Accent-insensitive search; fast full-text search; CJK phrase matching; faster indexing.
  - Multi-collection and multi-library selection.
  - Batch editing ("Edit Multiple Items…").
  - Undo/Redo.
  - Smarter Read Aloud with sentence highlighting setting.
  - PDF Reading Mode.
  - New Safari Connector.
  - Citation dialog: preview pane, resizable collections pane.
  - Database compaction; versioned backups dropped.
  - "Sync" pane renamed "Account".
  - Credentials encrypted with the OS keychain.
  - Local API writes.
  - Read Aloud shortcut moved to Cmd/Ctrl-Shift-L/R.
- **Zotero 11 (beta, Dec 2026)**:
  - Multiple main windows and multiple library tabs per window.
  - Tab pinning, duplicate tab, move to new window, drag tabs between windows, restore session.
  - Advanced search in its own tab or window.
  - "Tabs and Windows" settings section with new-tab target.
  - Per-window columns, section order and quick-search mode.
  - Quick-search query keywords (strings only; behavior unverified).
  - Unrelate Items; Page Count in Attachment Info.
  - Undo for annotation operations.
  - Mozilla 153 ESR platform.
  - Kebab-case command-line flags.
  - New plugin hooks `onLibraryViewLoad` and `onLibraryViewUnload`.
