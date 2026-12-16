// Reference look-ups for library records: one record through the review dialog, many records in
// a careful bulk pass, and (when turned on) each PDF right after it is imported.

import { setToast, state } from './app_state';
import { shell } from './app_shell';
import { resolvePaper } from './main_paper_selection';
import type { DocRecord } from './bridge';
import { userDocs } from './browser_library';
import { openReferenceLookupDialog } from './metadata_lookup_ui';
import { lookupReferenceDetails, type LookupInput } from './metadata_resolve';
import { AUTO_APPLY_THRESHOLD, proposeChanges, type CurrentDetails, type FieldChange, type MergedWork } from './metadata_resolve_core';
import { probePdf } from './pdf_text_probe';
import { loadScholarlyApiSettings } from './scholarly_api_settings';

function currentDetails(doc: DocRecord): CurrentDetails {
  const ex = shell.getDocExtra(doc);
  return {
    title: doc.title,
    authors: doc.authors_display,
    year: doc.year,
    venue: doc.venue,
    doi: doc.doi,
    abstract: doc.abstract_text,
    volume: ex.volume,
    issue: ex.number,
    pages: ex.pages,
    publisher: ex.publisher,
  };
}

async function inputFor(doc: DocRecord): Promise<LookupInput> {
  const probe = doc.doi ? null : await probePdf(doc);
  return {
    title: doc.title,
    authors: doc.authors_display,
    year: doc.year,
    doi: doc.doi,
    pdfText: probe?.text,
    pdfTitle: probe?.title,
  };
}

/** Writes the chosen fields into the record and saves it (desktop database or this browser). */
export async function applyLookedUpFields(doc: DocRecord, changes: FieldChange[], merged: MergedWork): Promise<boolean> {
  const ex = shell.getDocExtra(doc);
  for (const c of changes) {
    switch (c.field) {
      case 'title':
        doc.title = c.proposed;
        break;
      case 'authors':
        doc.authors_display = c.proposed;
        break;
      case 'year': {
        const y = Number(c.proposed);
        if (Number.isInteger(y)) doc.year = y;
        break;
      }
      case 'venue':
        doc.venue = c.proposed;
        if (merged.bibType !== 'misc' && ex.bibType === 'misc') ex.bibType = merged.bibType;
        break;
      case 'doi':
        doc.doi = c.proposed;
        break;
      case 'abstract':
        doc.abstract_text = c.proposed;
        break;
      case 'volume':
        ex.volume = c.proposed;
        break;
      case 'issue':
        ex.number = c.proposed;
        break;
      case 'pages':
        ex.pages = c.proposed;
        break;
      case 'publisher':
        ex.publisher = c.proposed;
        break;
    }
  }
  // false: the change is open in this tab but did not save (persistDocMutation already said so).
  return shell.persistDocMutation(doc);
}

/** Opens the review dialog for one record (the Properties panel's Find button). */
export function openReferenceLookup(doc: DocRecord, initialManual?: string): void {
  const source = { doc, libraryId: state.activeLibraryId };
  if (!resolvePaper(source)) return setToast('That paper is no longer available. Select it again.');
  openReferenceLookupDialog({
    initialManual,
    docTitle: doc.title,
    current: currentDetails(doc),
    buildInput: () => inputFor(doc),
    onApply: (changes, merged) => {
      if (!resolvePaper(source)) return setToast('The paper changed. Reopen the lookup before applying changes.');
      void applyLookedUpFields(doc, changes, merged).then((saved) => {
        shell.renderApp();
        if (!saved) return; // the failure toast stays up
        setToast(`Updated ${changes.length} field${changes.length === 1 ? '' : 's'} of "${doc.title.slice(0, 48)}" from ${[...new Set(changes.map((c) => (c.source === 'crossref' ? 'Crossref' : 'OpenAlex')))].join(' and ')}.`);
      });
    },
  });
}

/** True when a record lacks a DOI, authors or year, or still has its import placeholder. */
export function needsDetails(doc: DocRecord): boolean {
  return !doc.doi || !doc.authors_display.trim() || !doc.year || /^Imported .+\(\d+ KB\)\./.test(doc.abstract_text);
}

let bulkRunning = false;

/**
 * Looks up many records one after another and fills only empty fields, and only for exact DOI
 * matches or title matches scoring at least AUTO_APPLY_THRESHOLD. Everything else is left for
 * the review dialog, and the summary says how many.
 */
export async function lookupDetailsForRecords(docs: DocRecord[], label = 'records'): Promise<void> {
  if (bulkRunning) {
    setToast('A look-up is already running.');
    return;
  }
  const todo = docs.slice(0, 200);
  if (!todo.length) {
    setToast(`No ${label} are missing a DOI, authors or year.`);
    return;
  }
  bulkRunning = true;
  let filled = 0;
  let review = 0;
  let unknown = 0;
  let failed = 0;
  let notSaved = 0;
  try {
    for (let i = 0; i < todo.length; i++) {
      const doc = todo[i];
      // Crossref asks clients to keep a steady, modest request rate.
      if (i > 0) await new Promise((r) => setTimeout(r, 250));
      setToast(`Looking up details ${i + 1} of ${todo.length}: ${doc.title.slice(0, 50)}…`);
      const out = await lookupReferenceDetails(await inputFor(doc));
      if (out.status === 'unreachable') {
        failed++;
        if (failed >= 3 && filled + review + unknown === 0) break;
        continue;
      }
      if (out.status !== 'matched' || !out.merged) {
        if (out.status === 'choose') review++;
        else unknown++;
        continue;
      }
      if (out.score < AUTO_APPLY_THRESHOLD) {
        review++;
        continue;
      }
      const gaps = proposeChanges(currentDetails(doc), out.merged).filter((c) => c.fillsGap);
      if (gaps.length) {
        if (await applyLookedUpFields(doc, gaps, out.merged)) filled++;
        else notSaved++;
      }
    }
  } finally {
    bulkRunning = false;
  }
  const parts = [`Filled empty fields of ${filled} of ${todo.length} ${label}`];
  if (review) parts.push(`${review} need your choice (open Properties → Find)`);
  if (unknown) parts.push(`${unknown} not found in Crossref or OpenAlex`);
  if (notSaved) parts.push(`${notSaved} filled in this tab but NOT saved (see the earlier message)`);
  if (failed) parts.push(`${failed} could not be looked up (offline or rate-limited)`);
  setToast(`${parts.join('; ')}.`);
  shell.renderApp();
}

export function lookupDetailsForIncompleteRecords(): Promise<void> {
  return lookupDetailsForRecords(userDocs().filter(needsDetails), 'records');
}

/** Called after an import; does nothing unless "look up after import" is on. */
export function lookupAfterImport(docIds: string[]): void {
  if (!docIds.length || !loadScholarlyApiSettings().lookupOnImport) return;
  const docs = docIds.map((id) => state.docs.find((d) => d.id === id)).filter((d): d is DocRecord => Boolean(d));
  void lookupDetailsForRecords(docs.filter(needsDetails), 'imported files');
}
