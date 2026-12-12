# Looseleaf Publisher

This lane covers Publisher on `codex/research-publisher`, based on `ec59af0`. It adds no Zotero gap-matrix rows.

## Changes

- `apps/desktop/src/main_publish_view.ts` now shows the current draft with a separate source view. Title, author, citation, format, style and editor controls have visible labels. Choosing a citation inserts it after the caret or selection and returns focus to the editor. The preview omits the unrelated library sample used by InCite.
- `apps/desktop/src/styles/looseleaf_publisher.css` and its import in `src/boot.ts` give the editor a ruled pad and the preview a paper sheet. The two areas stack in narrow dock groups. Palette, density, grain and pen settings come from the shared theme. Compiled pages keep their own colors.
- Typst, Pandoc and LaTeX save the current source. Typst can use the desktop compiler’s existing virtual `library.bib` for library citations. A handwritten bibliography stays in place. Word saves a separate DOCX using the Quick Word packager. Title, byline, headings and editable citation markers travel with the file. The open Quick Word document stays untouched.
- Each native compile belongs to one draft, library, style and set of references. Edits retire the request and any earlier PDF. The save dialog rechecks the input before writing. A native response can only supply a PDF with matching pages. The preview uses image elements with temporary Blob URLs for SVG pages.
- The HTML and inline style baselines under `apps/desktop/tests/unit` drop only this view’s counts. That removes six raw interpolations, one raw markup assignment and twelve inline styles.

## Verification

On Windows with Node 22.24.0, 26 focused tests passed from `apps/desktop` across the verification runs.

```powershell
node --import ./tests/unit/register.mjs --test --test-concurrency=1 tests/unit/publisher.test.ts tests/unit/inline_style.test.ts tests/unit/desktop_calls.test.ts tests/unit/vite_layers.test.ts
```

The eighteen Publisher cases mount the view in the existing miniature DOM and simulate file dialogs and native commands. They check the current source, actual DOCX ZIP parts in both paths, escaped content, isolated images, changed paper identities, whole-sentence edits around dotted keys, catalog refresh, out-of-order compiler results, warnings, failures and edits during export. A separate `scanSnippet` check of the module reported zero raw values or markup assignments. Type checking, the production build, visual inspection, browser tests and native compilation remain with integration.

## Export safeguards

- Publisher verifies paper IDs alongside keys after each Word dialog. The native command in `cmd_publish.rs` supplies the optional IDs to `engine_io_sync.rs` for verification in the same database transaction as citation resolution. The CLI still accepts keys alone.
- The formatter in `crates/folio-publish/src/lib.rs` uses the existing workspace XML parser to insert references before the final body section properties. Nested paragraph section breaks stay intact.
- The source save dialog and PDF export recheck the cited records, including tags and abstracts. Typst comments and raw examples no longer count as an active bibliography. Publisher preserves bracketed dotted keys, escapes LaTeX prose and emits the chosen BibLaTeX style.
- Each citation inserted from the picker keeps its paper ID through edits and redraws. If the key changes hands, compilation and export stop with instructions to delete the affected marker and choose its paper again. Manually typed keys still resolve against the current catalog.
- Typst reference detection includes quoted and indented prose, and skips nested comments. Word, Pandoc and LaTeX keep dotted keys together in citation groups. Publisher shows the current Word formatting mode and reports native dialog failures through an optional callback in `bridge.ts`.
- The three changed Rust files passed a scoped `rustfmt --check`. New native tests cover reassigned keys, section breaks and the DOCX archive output. Running those tests is part of integration.

## Scope and limits

Publisher drafts remain in memory per library. Save a file before closing Folio. The draft view shows text and headings. Use the desktop compiler for page layout and PDF export. Exported text sources can reference separate bibliography and style files. LaTeX treats the editor text as prose and requires the matching BibLaTeX style to be installed. The desktop DOCX formatter operates on an existing file, replaces supported markers and appends the library bibliography. It accepts a numeric or author–date mode. Publisher does not convert external Word files to PDF. This lane adds no storage keys or external requests.
