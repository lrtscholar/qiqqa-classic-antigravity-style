// Pure parts of adding Journal Watch articles (main_journal_import.ts): the in-flight guard that
// stops a second click adding the same article twice, the one-at-a-time batch runner and the
// batch summary. No shell or DOM here, so the unit tests can drive them with stubs.

export type PdfOutcome = 'none' | 'attached' | 'failed' | 'not-saved';

export interface JournalAddOutcome {
  added: boolean;
  /** Already in the library (nothing added). */
  existed: boolean;
  /** The same article is being added by an earlier click. */
  busy: boolean;
  pdf: PdfOutcome;
  reason: string;
  /** Browser build: why the added record could NOT be saved (it is gone when the tab closes). */
  recordNotSaved?: string;
}

export const emptyOutcome = (): JournalAddOutcome => ({ added: false, existed: false, busy: false, pdf: 'none', reason: '' });

/** The guard key: DOI, or the title when there is none. */
export function workKey(work: { doi?: string | null; title: string }): string {
  const doi = (work.doi || '').trim().toLowerCase();
  return doi ? `doi:${doi}` : `title:${work.title.trim().toLowerCase()}`;
}

/**
 * Runs `add` unless the same key is already running; then `busy()` answers at once. The key is
 * released when `add` settles, whether it succeeded or threw.
 */
export function makeInFlightGuard() {
  const running = new Set<string>();
  return {
    has: (key: string) => running.has(key),
    async run<T>(key: string, add: () => Promise<T>, busy: () => T): Promise<T> {
      if (running.has(key)) return busy();
      running.add(key);
      try {
        return await add();
      } finally {
        running.delete(key);
      }
    },
  };
}

/**
 * Adds items strictly one after another (the next starts when the previous settled). A throw
 * for one item becomes that item's result via `onError`; the rest of the batch still runs.
 */
export async function runInTurn<W, R>(
  items: W[],
  addOne: (item: W, index: number) => Promise<R>,
  onError: (item: W, err: unknown) => R,
  onProgress?: (index: number, item: W) => void
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i++) {
    onProgress?.(i, items[i]);
    try {
      out.push(await addOne(items[i], i));
    } catch (err) {
      out.push(onError(items[i], err));
    }
  }
  return out;
}

/** One line for a batch of adds, including what happened to the PDFs. */
export function describeBatch(results: JournalAddOutcome[]): string {
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
  const added = results.filter((r) => r.added && !r.existed).length;
  const existed = results.filter((r) => r.existed).length;
  const busy = results.filter((r) => r.busy).length;
  const failed = results.filter((r) => !r.added && !r.busy);
  const pdfs = results.filter((r) => r.pdf !== 'none');
  const attached = pdfs.filter((r) => r.pdf === 'attached').length;
  const missed = pdfs.filter((r) => r.pdf !== 'attached');
  const notSavedPdf = pdfs.filter((r) => r.pdf === 'not-saved').length;
  const unsaved = results.filter((r) => r.added && !r.existed && r.recordNotSaved);
  const parts = [`Added ${n(added, 'article')} to the library`];
  if (unsaved.length) {
    parts.push(`${unsaved.length} of them NOT saved in this browser (${unsaved[0].recordNotSaved}); they will be gone when this tab closes`);
  }
  if (existed) parts.push(`${existed} already there`);
  if (busy) parts.push(`${busy} still being added by an earlier click`);
  if (failed.length) parts.push(`${failed.length} could NOT be added (${failed[0].reason || 'unknown reason'})`);
  if (pdfs.length) {
    parts.push(
      `open-access PDFs: ${attached} of ${pdfs.length} attached` +
        (notSavedPdf ? `; ${notSavedPdf} downloaded but NOT saved in this browser` : '') +
        (missed.length > notSavedPdf
          ? `; ${missed.length - notSavedPdf} not attached (first reason: ${missed.find((r) => r.pdf !== 'not-saved')?.reason}), their links are kept in the records`
          : '')
    );
  }
  return `${parts.join('; ')}.`;
}

/** Why a downloaded PDF must not be attached to the record as it is now, or null when it may. */
export function browserAttachRefusal(doc: { doc_kind: string; localPdfBytes?: unknown; browserStoredPdf?: boolean } | undefined): string | null {
  if (!doc) return 'the record was removed while the PDF downloaded';
  // The user may have attached a file by hand while this downloaded: theirs wins.
  if (doc.doc_kind !== 'vanilla' || doc.localPdfBytes || doc.browserStoredPdf) return 'a file was attached meanwhile; the open-access PDF was not attached';
  return null;
}

/**
 * The outcome of an add that threw. If the record is already in the library by then, it was
 * added and only the PDF step failed (when there was a link); otherwise nothing was added.
 */
export function outcomeAfterError(err: unknown, recordExists: boolean, hadPdfLink: boolean): JournalAddOutcome {
  const reason = err instanceof Error ? err.message : String(err);
  if (!recordExists) return { ...emptyOutcome(), reason };
  return { ...emptyOutcome(), added: true, pdf: hadPdfLink ? 'failed' : 'none', reason };
}

/**
 * Browser build: the record's first save failed, but a later save (with its PDF) went through, so
 * the record is saved after all. Returns the outcome with the warning dropped in that case.
 */
export function settleRecordSave(out: JournalAddOutcome): JournalAddOutcome {
  if (out.recordNotSaved && out.pdf === 'attached') {
    const { recordNotSaved: _dropped, ...rest } = out;
    return rest;
  }
  return out;
}
