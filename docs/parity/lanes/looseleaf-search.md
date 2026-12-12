# Looseleaf library search

Home, Ctrl+F in the search tab and the results page identify the active library as the search scope. The desktop index returns ranked passages. The browser and desktop fallback scan titles, authors, abstracts and tags in the loaded records. The interface groups multiple hits for the same paper and offers keyboard buttons for papers and excerpts. A failed full-text lookup reports the fallback.

The query and hits live separately from the Library filter drawer. A newer submission or a library change invalidates older responses. Only results are redrawn while a query is pending. The narrow layout stacks the abstract pad below the paper sheet. Search has no new persistent fields, dependencies or remote requests.

Implementation spans qiqqa_dock_layout, main_doc_detail, app_state, main_native, main_workspace and the Home and Library callbacks. The command finder also exposes Publisher and the scholarly browser. Status messages for direct edits take priority over background sync confirmations. The automatic sync journal still records changes.

The browser and simulated desktop regressions in e2e/looseleaf_search.spec.ts exercise the query scope, keyboard controls, result destinations, empty search, untrusted text, duplicate index chunks, simultaneous queries and editing while results arrive. The library, clipboard, Reader and Word regression specs check the updated status and editor transitions.

## Isolation and source locations

The initial independent review caught the Rust hybrid engine ignoring the library argument. BM25 now constrains the index by library. A live ID projection from SQLite also filters deleted rows and restricts vectors before scoring. The native two-library regression covers 40 chunks of a deleted row, 52 other-library chunks, an ID containing a colon, a dense-only hit and page provenance. Grounded text uses the actual matched snippet when available. Abstract, title and record excerpts no longer borrow a PDF page.

Both views hide unknown document IDs and link page excerpts to the corresponding Reader page. The results sheet refreshes in place when the full catalog arrives. The fallback shares phrase handling and accent folding with quick search. Asking while typing flushes the pending search. Background LAN confirmations respect the same action window as the sync journal. A shell redraw preserves a one-use recovery action only if the library and message still match.
