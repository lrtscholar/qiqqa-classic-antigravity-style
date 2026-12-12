# Looseleaf library search

Home, Ctrl+F in the search tab and the results page identify the active library as the search scope. The desktop index returns ranked passages. The browser and desktop fallback scan titles, authors, abstracts and tags in the loaded records. The interface groups multiple hits for the same paper and offers keyboard buttons for papers and excerpts. A failed full-text lookup reports the fallback.

The query and hits live separately from the Library filter drawer. A newer submission or a library change invalidates older responses. Only results are redrawn while a query is pending. The narrow layout stacks the abstract pad below the paper sheet. Search has no new persistent fields, dependencies or remote requests.

Implementation spans qiqqa_dock_layout, main_doc_detail, app_state, main_native, main_workspace and the Home and Library callbacks. The command finder also exposes Publisher and the scholarly browser. Status messages for direct edits take priority over background sync confirmations. The automatic sync journal still records changes.

The browser and simulated desktop regressions in e2e/looseleaf_search.spec.ts exercise the query scope, keyboard controls, result destinations, empty search, untrusted text, duplicate index chunks, simultaneous queries and editing while results arrive. The library, clipboard, Reader and Word regression specs check the updated status and editor transitions.
