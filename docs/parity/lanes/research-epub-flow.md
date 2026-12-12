# Reading EPUB paragraphs

The Windows Reader and attachment preview now preserve paragraph and heading boundaries when the source is well-formed XHTML. Search, indexing, export and saved highlight positions keep their original text coordinates. The Reader renders each block as a paragraph while retaining a single intervening space in each historical anchor. The blank space is never painted as a highlight.

| Check | Files | Result |
| --- | --- | --- |
| Block extraction, nested markup, loose HTML fallback, text lengths | crates/folio-epub/src/lib.rs and folio-app engine_desktop_docs.rs, engine_attachments.rs | 10 Rust tests passed |
| Select the second occurrence of a phrase, continue across paragraphs and erase the intended range after a chapter change | epub_reader.ts, qiqqa_reader_epub.ts, attachment_viewer.ts, research_library.spec.ts | All 10 EPUB checks passed in production Chromium with Mateo and Arthur, including the older paragraph format |
| Frontend | apps/desktop | TypeScript and production build passed |

This preserves the reading text model. The importer still falls back to a single plain text flow for malformed HTML, and does not reproduce the publisher's CSS. The test profile contains generated fixtures only.
