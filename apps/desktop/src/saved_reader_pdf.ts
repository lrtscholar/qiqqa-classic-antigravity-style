import { invokeDesktopOrThrow, isTauriRuntime, studioCasUrl, type NativeDocDetailPayload } from './bridge';
import { browserCatalogId } from './browser_catalog';
import { readBrowserPdfSource } from './browser_library_store';
import { activePdfId, validPdfId } from './pdf_file_details';
import { loadPdfDocument } from './pdf_reader';

export type PdfPasswordLookup = (id: string, file: string) => string | undefined;
export const CHANGED_READER_PDF = 'The requested PDF is no longer the primary file for this paper.';

/** Open the exact saved file requested by a portal or Reader pane. A catalog
 * snapshot alone cannot guard against a promotion between opening windows. */
export async function loadSavedReaderPdf(
  library: string, docId: string, file: string, passwordFor?: PdfPasswordLookup,
) {
  if (!library || !docId || !validPdfId(file)) throw new Error('This link does not identify a saved PDF.');
  let source: Parameters<typeof loadPdfDocument>[1], title: string;
  if (isTauriRuntime()) {
    const detail = await invokeDesktopOrThrow<NativeDocDetailPayload | null>('get_document_detail', { docId });
    const doc = detail?.document;
    if (!doc || doc.id !== docId || doc.library_id !== library || doc.doc_kind !== 'pdf' || !doc.content_blake3 ||
        activePdfId({ doc_kind: doc.doc_kind, content_blake3: doc.content_blake3 }) !== file) {
      throw new Error(CHANGED_READER_PDF);
    }
    title = doc.title;
    source = { url: studioCasUrl(doc.content_blake3, 'pdf'), blake3: doc.content_blake3, ext: 'pdf' };
  } else {
    if (library !== browserCatalogId) throw new Error('The link does not match the active library.');
    const stored = await readBrowserPdfSource(docId);
    if (!stored || activePdfId(stored.saved) !== file) throw new Error(CHANGED_READER_PDF);
    title = stored.saved.title;
    source = { data: stored.bytes };
  }
  source.password = passwordFor?.(docId, file);
  const handle = await loadPdfDocument(JSON.stringify(['saved-reader', library, docId, file]), source);
  return { title, handle };
}
