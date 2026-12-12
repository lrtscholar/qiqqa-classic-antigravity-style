// Imports bibliography records (BibTeX, RIS, CSL-JSON, PubMed .nbib, EndNote XML) from a dropped
// or picked file or a paste. Records already in the library (same DOI, else same title, year and
// first author) are skipped; fields a file does not carry stay empty. Desktop records go to the vault database.

import { setToast, state } from './app_state';
import { desktopStep, isTauriRuntime, type DocRecord, type NativeDocumentDto } from './bridge';
import { shell } from './app_shell';
import { saveBrowserLibraryNow } from './browser_library';
import {
  BIB_FILE_EXTENSIONS,
  BIB_FORMAT_LABELS,
  parseBibliographyText,
  type ParsedBibRecord,
} from './bib_formats';
import { expandKeyPattern, uniqueKey } from './citekey_pattern';
import { normTitle, sameWorkWithoutDoi } from './library_dupes_core';
import { escapeHtml } from './html_util';
import { newId } from './new_id';
import { recordResearchActivityPulse } from './focus_productivity';
import { cslToBibtex, recordToCsl } from './csl_formats';
import { displayFieldsOf } from './csl_item';
import { describeImport, type ImportOutcome } from './library_import_core';

export { describeImport, type ImportOutcome };

export function isBibliographyFileName(name: string): boolean {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return BIB_FILE_EXTENSIONS.includes(ext);
}


function tagsFor(r: ParsedBibRecord): string[] {
  const kw = (r.keywords ?? [])
    .map((k) => k.trim().replace(/\s+/g, ' '))
    .filter((k) => k.length > 0 && k.length <= 40)
    .slice(0, 8);
  return Array.from(new Set(['imported', ...kw]));
}

function saveBibliographyExtras(id: string, r: ParsedBibRecord): void {
  // Volume, issue, pages and publisher live in the extra details on both builds.
  const ex = shell.getDocExtra({ id, venue: r.venue, doc_kind: 'vanilla' } as DocRecord);
  ex.bibType = r.entryType && /^(article|book|incollection|inproceedings|phdthesis|techreport|misc)$/.test(r.entryType) ? r.entryType : ex.bibType;
  if (r.volume) ex.volume = r.volume;
  if (r.issue) ex.number = r.issue;
  if (r.pages) ex.pages = r.pages;
  if (r.publisher) ex.publisher = r.publisher;
  const custom = ex.customBibFields ?? (ex.customBibFields = []);
  for (const [key, val] of [['isbn', r.isbn], ['pmid', r.pmid], ['url', r.url]] as const) {
    if (val && !custom.some((c) => c.key === key)) custom.push({ key, value: val });
  }
}

type CapturedReferenceOutcome =
  | { status: 'saved' | 'duplicate'; docId: string }
  | { status: 'failed'; message: string };

/** Uses the native session's pinned library to resolve or save a parsed browser record. */
export async function importCapturedReference(
  sessionId: string,
  key: string,
  record: ParsedBibRecord,
): Promise<CapturedReferenceOutcome> {
  const csl = recordToCsl(record);
  const result = await desktopStep<{ status: 'saved' | 'duplicate'; docId: string }>(
    'connector_save_raw_reference',
    { sessionId, key, reference: {
      title: record.title,
      authors: record.authors,
      year: record.year,
      venue: record.venue || displayFieldsOf(csl).venue,
      doi: record.doi,
      abstractText: record.abstract_text,
      citekey: record.citekey ?? null,
      suggestedCitekey: expandKeyPattern('[auth][year][veryshorttitle]', {
        authors: record.authors.join('; '), year: record.year, title: record.title, venue: record.venue,
      }),
      csl,
      keywords: record.keywords ?? [],
      tags: tagsFor(record),
    } },
    'save the browser reference',
    () => {}
  );
  if (!result.ok) return { status: 'failed', message: result.error };
  if (result.value.status === 'saved') {
    saveBibliographyExtras(result.value.docId, record);
    shell.saveDocExtrasToStorage();
    recordResearchActivityPulse(1);
  }
  return result.value;
}

/** Adds records to the active library; returns counts so callers can combine files. */
export async function importParsedRecords(records: ParsedBibRecord[]): Promise<ImportOutcome> {
  const out: ImportOutcome = { added: 0, skipped: 0, failed: 0, lastId: null };
  const documents = state.docs;
  const usedKeys = new Set(documents.map((d) => (d.citekey || '').toLowerCase()).filter(Boolean));
  const dois = new Set(documents.map((d) => (d.doi ?? '').toLowerCase()).filter(Boolean));
  const byTitle = new Map<string, Pick<DocRecord, 'title' | 'year' | 'authors_display'>[]>();
  const rememberTitle = (d: Pick<DocRecord, 'title' | 'year' | 'authors_display'>) => {
    const k = normTitle(d.title);
    (byTitle.get(k) ?? byTitle.set(k, []).get(k)!).push(d);
  };
  documents.forEach(rememberTitle);
  const desktop = isTauriRuntime();
  for (const r of records) {
    const doi = r.doi.toLowerCase();
    if ((doi && dois.has(doi)) || (!doi && (byTitle.get(normTitle(r.title)) ?? []).some((d) => sameWorkWithoutDoi(d, r)))) {
      out.skipped += 1;
      continue;
    }
    const authors = r.authors.join('; ');
    const wanted = r.citekey && /^[A-Za-z0-9_:.-]+$/.test(r.citekey) && !usedKeys.has(r.citekey.toLowerCase()) ? r.citekey : '';
    const citekey = wanted
      ? uniqueKey(wanted, usedKeys)
      : uniqueKey(expandKeyPattern('[auth][year][veryshorttitle]', { authors, year: r.year, title: r.title, venue: r.venue }), usedKeys);
    const tags = tagsFor(r);
    let id: string;
    if (desktop) {
      // The structured item data (type, creators with roles, full date, every field) from the file.
      const item = recordToCsl(r);
      const made = await desktopStep<NativeDocumentDto>(
        'create_vanilla_reference',
        {
          libraryId: state.activeLibraryId,
          title: r.title,
          authors,
          year: r.year,
          venue: r.venue,
          doi: r.doi || null,
          // Written from the item data, so case protection and markup in every field are kept.
          bibtexRaw: cslToBibtex(item, citekey, { keywords: r.keywords }),
          abstractText: r.abstract_text || null,
        },
        `add "${r.title.slice(0, 40)}"`,
        () => {}
      );
      if (!made.ok) {
        out.failed += 1;
        continue;
      }
      id = made.value.id;
      // Failures of the follow-up steps are counted and reported once with the import result.
      let stepError: string | null = null;
      if (tags.length) {
        const tagged = await desktopStep('update_document_meta', { docId: id, readingStage: 'Unread', rating: 0, isFavourite: false, addTags: tags }, 'tag the record', () => {});
        if (!tagged.ok) stepError = tagged.error;
      }
      const saved = await desktopStep('update_document_csl', { docId: id, cslJson: item, authorsDisplay: authors, year: r.year, venue: r.venue || displayFieldsOf(item).venue }, 'save the item data', () => {});
      if (!saved.ok) stepError ??= saved.error;
      if (stepError !== null) {
        out.incomplete = (out.incomplete ?? 0) + 1;
        out.incompleteError ??= stepError;
      }
    } else {
      id = newId('ref');
      const doc: DocRecord = {
        id,
        doc_kind: 'vanilla',
        title: r.title,
        authors_display: authors,
        year: r.year,
        venue: r.venue,
        reading_stage: 'Unread',
        rating: 0,
        is_favourite: false,
        page_or_spine_cnt: 0,
        citekey,
        doi: r.doi || null,
        tags,
        auto_tags: [],
        abstract_text: r.abstract_text,
        excerpt_html: `<p>${escapeHtml(r.abstract_text || r.title)}</p>`,
        portals: [],
        csl: recordToCsl(r),
        modified_at_ms: Date.now(),
      };
      state.docs.unshift(doc);
    }
    saveBibliographyExtras(id, r);
    if (doi) dois.add(doi);
    rememberTitle({ title: r.title, year: r.year, authors_display: authors });
    out.added += 1;
    out.lastId = id;
  }
  if (out.added) {
    const details = shell.saveDocExtrasToStorage();
    if (desktop) {
      await shell.hydrateFromNativeDesktop(true);
    } else {
      const saved = await saveBrowserLibraryNow();
      if (!saved.saved) out.browserSaveError = saved.reason;
    }
    if (!await details) out.detailsUnsaved = true;
    recordResearchActivityPulse(out.added);
  }
  return out;
}


/** Parses one bibliography file's text and imports it. */
export async function importBibliographyFileText(text: string, fileName: string): Promise<ImportOutcome & { format: string | null; parsed: number }> {
  const { format, records } = parseBibliographyText(text, fileName);
  if (!format || records.length === 0) return { added: 0, skipped: 0, failed: 0, lastId: null, format: format ? BIB_FORMAT_LABELS[format] : null, parsed: 0 };
  const res = await importParsedRecords(records);
  return { ...res, format: BIB_FORMAT_LABELS[format], parsed: records.length };
}

/** Imports dropped/picked bibliography files and reports one combined result. */
export async function importBibliographyFiles(
  files: { name: string; text: () => Promise<string> }[],
  opts: { alreadyAdded?: number; alreadyFormat?: string } = {}
): Promise<ImportOutcome> {
  const total: ImportOutcome = { added: opts.alreadyAdded ?? 0, skipped: 0, failed: 0, lastId: null };
  const unreadable: string[] = [];
  const formats = new Set<string>(opts.alreadyFormat ? [opts.alreadyFormat] : []);
  for (const f of files) {
    let text: string;
    try {
      text = await f.text();
    } catch {
      unreadable.push(f.name);
      continue;
    }
    const res = await importBibliographyFileText(text, f.name);
    if (!res.format || res.parsed === 0) {
      unreadable.push(f.name);
      continue;
    }
    formats.add(res.format);
    total.added += res.added;
    total.skipped += res.skipped;
    total.failed += res.failed;
    if (res.added) total.browserSaveError = res.browserSaveError;
    if (res.detailsUnsaved) total.detailsUnsaved = true;
    if (res.incomplete) {
      total.incomplete = (total.incomplete ?? 0) + res.incomplete;
      total.incompleteError ??= res.incompleteError;
    }
    total.lastId = res.lastId ?? total.lastId;
  }
  const what = formats.size ? Array.from(formats).join(' + ') : 'the files';
  const bad = unreadable.length
    ? ` No references found in ${unreadable.slice(0, 3).join(', ')}${unreadable.length > 3 ? '…' : ''} (expected BibTeX, RIS, CSL-JSON, PubMed .nbib or EndNote XML).`
    : '';
  setToast((formats.size ? describeImport(total, what) : '') + bad);
  if (total.lastId) state.selectedDocId = total.lastId;
  shell.renderApp();
  return total;
}
