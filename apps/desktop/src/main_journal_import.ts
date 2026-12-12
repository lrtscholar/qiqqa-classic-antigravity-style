// Adds Journal Watch articles to the library. The record is created and saved first; only then
// is the open-access PDF (if the card has one) downloaded and attached, so a slow or failed
// download never loses the record, and a second click while it runs never adds it twice.

import { keepJournalFocus } from './journal_triage';
import { saveBrowserLibraryNow } from './browser_library';
import { newId } from './new_id';
import { escapeHtml, setToast, state } from './app_state';
import { desktopStep, isTauriRuntime } from './bridge';
import type { DocRecord, NativeDocumentDto } from './bridge';
import type { JournalWorkItemDto } from './journal_alerts';
import { shell } from './app_shell';
import { downloadOaPdfInBrowser, oaPdfFileName } from './oa_pdf';
import { browserAttachRefusal, describeBatch, emptyOutcome, makeInFlightGuard, outcomeAfterError, settleRecordSave, runInTurn, workKey, type JournalAddOutcome, type PdfOutcome } from './main_journal_import_core';

export { describeBatch, type JournalAddOutcome, type PdfOutcome };

const inFlight = makeInFlightGuard();

const short = (t: string) => t.slice(0, 42);

/** The library record for an article: same DOI, or same title when it has none. */
function findInLibrary(work: JournalWorkItemDto): DocRecord | undefined {
  const doi = (work.doi || '').trim().toLowerCase();
  const titleKey = work.title.trim().toLowerCase();
  return state.docs.find((d) => (doi ? (d.doi ?? '').toLowerCase() === doi : d.title.trim().toLowerCase() === titleKey));
}

/**
 * Adds one article. Missing fields stay missing: no placeholder DOI, year or venue is ever
 * invented. With `quiet`, no toast is shown (the caller reports a summary).
 */
export async function addJournalWork(work: JournalWorkItemDto, opts: { quiet?: boolean } = {}): Promise<JournalAddOutcome> {
  const out = emptyOutcome();
  const doi = (work.doi || '').trim() || null;
  const existing = findInLibrary(work);
  if (existing && !inFlight.has(workKey(work))) {
    if (!opts.quiet) shell.openDocInReader(existing.id);
    return { ...out, added: true, existed: true };
  }
  return inFlight.run(
    workKey(work),
    () => addNew(work, doi, opts, out),
    () => {
      if (!opts.quiet) setToast(`"${short(work.title)}" is already being added.`);
      return { ...out, busy: true };
    }
  );
}

async function addNew(work: JournalWorkItemDto, doi: string | null, opts: { quiet?: boolean }, out: JournalAddOutcome): Promise<JournalAddOutcome> {
  const fromDate = Number((work.published_date || '').slice(0, 4));
  const yearNum: number | null = work.year ?? (Number.isFinite(fromDate) && fromDate > 0 ? fromDate : null);
  const venue = (work.venue || '').trim();
  const oaUrl = (work.oa_url || '').trim();
  const desktop = isTauriRuntime();
  const report = opts.quiet ? () => {} : setToast;

  // 1. Create and save the record.
  let id: string;
  let savedKey: string | null = work.citekey;
  let browserNote = '';
  if (desktop) {
    const made = await desktopStep<NativeDocumentDto>(
      'create_vanilla_reference',
      {
        libraryId: state.activeLibraryId,
        title: work.title,
        authors: work.authors_display,
        year: yearNum,
        venue,
        doi,
        bibtexRaw: work.bibtex,
        abstractText: work.abstract_text || null,
      },
      `add "${short(work.title)}"`,
      report
    );
    if (!made.ok) {
      keepJournalFocus(() => shell.renderApp());
      return { ...out, reason: made.error };
    }
    id = made.value.id;
    savedKey = made.value.citekey;
    await shell.hydrateFromNativeDesktop(true);
  } else {
    id = newId('doc-jwatch');
    state.docs.unshift({
      id,
      doc_kind: 'vanilla',
      title: work.title,
      authors_display: work.authors_display,
      year: yearNum,
      venue,
      reading_stage: 'Top Priority',
      rating: 0,
      is_favourite: false,
      page_or_spine_cnt: 1,
      citekey: work.citekey,
      doi,
      tags: ['journal-watch', ...(venue ? [venue.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)] : [])],
      auto_tags: [],
      abstract_text: work.abstract_text || '',
      excerpt_html: `<p>${escapeHtml(work.abstract_text || work.title)}</p>`,
      portals: [],
    });
    const saved = await saveBrowserLibraryNow();
    if (!saved.saved) {
      browserNote = `, but NOT saved in this browser (${saved.reason}); it will be gone when this tab closes`;
      out.recordNotSaved = saved.reason || 'unknown reason';
    }
  }
  state.selectedDocId = id;
  out.added = true;
  if (oaUrl) {
    // Keep the open-access link with the record, so the PDF can be fetched again by hand.
    const ex = shell.getDocExtra({ id, venue, doc_kind: 'vanilla' } as DocRecord);
    const custom = ex.customBibFields ?? (ex.customBibFields = []);
    if (!custom.some((c) => c.key === 'url')) custom.push({ key: 'url', value: oaUrl });
    shell.saveDocExtrasToStorage();
  }
  if (!opts.quiet) keepJournalFocus(() => shell.renderApp());

  // 2. The open-access PDF, attached to the saved record.
  let pdfNote = '';
  if (oaUrl) {
    if (!opts.quiet) setToast(`Added "${short(work.title)}"${browserNote}; downloading its open-access PDF…`);
    const r = desktop ? await attachOnDesktop(id, oaUrl, work.citekey) : await attachInBrowser(id, oaUrl);
    out.pdf = r.pdf;
    out.reason = r.reason;
    if (!desktop && out.recordNotSaved && !settleRecordSave(out).recordNotSaved) {
      // The PDF's save stored the record too, so it is saved after all.
      delete out.recordNotSaved;
      browserNote = '';
    }
    pdfNote =
      r.pdf === 'attached'
        ? desktop
          ? ' with its open-access PDF'
          : ' with its open-access PDF (saved in this browser)'
        : r.pdf === 'not-saved'
          ? ` with its open-access PDF, but the PDF was NOT saved in this browser (${r.reason}); it will be gone when this tab closes`
          : `. Its open-access PDF was NOT attached (${r.reason}); the link is kept in the record`;
  }
  if (!opts.quiet) {
    const missing = [!doi ? 'DOI' : '', yearNum == null ? 'year' : '', !venue ? 'venue' : ''].filter(Boolean).join(', ');
    setToast(
      `Added "${short(work.title)}" ${savedKey ? `(@${savedKey}) ` : ''}to the library${browserNote}${pdfNote}` +
        (missing ? `. Missing: ${missing}; add them in the reference details.` : '.')
    );
    keepJournalFocus(() => shell.renderApp());
  }
  return out;
}

async function attachOnDesktop(docId: string, url: string, citekey: string): Promise<{ pdf: PdfOutcome; reason: string }> {
  const r = await desktopStep<NativeDocumentDto>(
    'attach_open_access_pdf',
    { docId, url, fileName: oaPdfFileName(citekey) },
    'attach the open-access PDF',
    () => {} // the outcome is reported in the add toast or the batch summary
  );
  if (!r.ok) return { pdf: 'failed', reason: r.error.replace(/^citations error: (http fetch error: )?/i, '') };
  await shell.hydrateFromNativeDesktop(true);
  return { pdf: 'attached', reason: '' };
}

async function attachInBrowser(docId: string, url: string): Promise<{ pdf: PdfOutcome; reason: string }> {
  const r = await downloadOaPdfInBrowser(url);
  if (!r.ok) return { pdf: 'failed', reason: r.reason };
  const doc = state.docs.find((d) => d.id === docId);
  const refused = browserAttachRefusal(doc);
  if (refused || !doc) return { pdf: 'failed', reason: refused ?? '' };
  doc.doc_kind = 'pdf';
  doc.localPdfBytes = r.bytes;
  doc.browserStoredPdf = false;
  const saved = await saveBrowserLibraryNow();
  return saved.saved ? { pdf: 'attached', reason: '' } : { pdf: 'not-saved', reason: saved.reason };
}

/** The add-one entry point the shell exposes: true when the article is in the library. */
export async function importCrossrefJournalWork(work: JournalWorkItemDto, opts: { quiet?: boolean } = {}): Promise<boolean> {
  return (await addJournalWork(work, opts)).added;
}

/** Adds several articles one after another (no parallel downloads), then reports once. */
export async function importJournalWorksInTurn(works: JournalWorkItemDto[]): Promise<JournalAddOutcome[]> {
  const results = await runInTurn(
    works,
    (w) => addJournalWork(w, { quiet: true }),
    (w, err) => outcomeAfterError(err, findInLibrary(w) !== undefined, !!(w.oa_url || '').trim()),
    (i, w) => setToast(`Adding ${i + 1} of ${works.length}: "${short(w.title)}"…`)
  );
  setToast(describeBatch(results));
  keepJournalFocus(() => shell.renderApp());
  return results;
}
