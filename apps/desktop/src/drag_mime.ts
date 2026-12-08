// Shared drag-and-drop data types, so panes can accept each other's items without importing each other.

/** JSON array of library document ids (dragged from Library rows). */
export const DOC_IDS_MIME = 'application/x-folio-doc-ids+json';
/** JSON array of Clipboard Manager clips ({ id, text, note, sourceDocId, citekey, title, page, ... }). */
export const CLIPS_MIME = 'application/x-folio-clips+json';
