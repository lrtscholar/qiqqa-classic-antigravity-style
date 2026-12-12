// Zotero-style item columns for the library table: item type, date, publisher, journal
// abbreviation, language, extra, date modified, notes, attachment, volume, issue, pages, place,
// edition, short title, accessed, annotations, retraction flag and last read. Text for each cell
// and a sort key (numbers sort as numbers, text naturally: "2" before "10").

import type { DocRecord } from './bridge';
import { fieldText, itemDateSortKey, itemOf, itemTypeLabel, type CslItem } from './csl_item';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { retractionStatus } from './retraction_check';
import { attachmentBytes, attachmentCount, formatBytes } from './attachments_core';

export type ItemColumnId =
  | 'itemtype'
  | 'date'
  | 'publisher'
  | 'journalabbr'
  | 'language'
  | 'extra'
  | 'modified'
  | 'notes'
  | 'attachment'
  | 'volume'
  | 'issue'
  | 'bibpages'
  | 'place'
  | 'edition'
  | 'shorttitle'
  | 'accessed'
  | 'annotations'
  | 'retracted'
  | 'lastread'
  | 'attcount'
  | 'attsize';

export const ITEM_COLUMNS: { id: ItemColumnId; label: string }[] = [
  { id: 'itemtype', label: 'Item type' },
  { id: 'date', label: 'Date' },
  { id: 'publisher', label: 'Publisher' },
  { id: 'journalabbr', label: 'Journal abbr' },
  { id: 'language', label: 'Language' },
  { id: 'extra', label: 'Extra' },
  { id: 'modified', label: 'Date modified' },
  { id: 'notes', label: 'Notes' },
  { id: 'attachment', label: 'Attachment' },
  { id: 'volume', label: 'Volume' },
  { id: 'issue', label: 'Issue' },
  { id: 'bibpages', label: 'Pages' },
  { id: 'place', label: 'Place' },
  { id: 'edition', label: 'Edition' },
  { id: 'shorttitle', label: 'Short title' },
  { id: 'accessed', label: 'Accessed' },
  { id: 'annotations', label: 'Annotations' },
  { id: 'retracted', label: 'Retracted' },
  { id: 'lastread', label: 'Last read' },
  { id: 'attcount', label: 'Files' },
  { id: 'attsize', label: 'Files size' },
];

export const ITEM_COLUMN_IDS = new Set<string>(ITEM_COLUMNS.map((c) => c.id));

const FIELD_OF: Partial<Record<ItemColumnId, string>> = {
  publisher: 'publisher',
  journalabbr: 'container-title-short',
  language: 'language',
  extra: 'note',
  volume: 'volume',
  issue: 'issue',
  bibpages: 'page',
  place: 'publisher-place',
  edition: 'edition',
  shorttitle: 'title-short',
  accessed: 'accessed',
};

let notesCounter: (docId: string) => number = () => 0;

/** Sets how the Notes column counts a record's notes (the shell knows where notes live). */
export function setNotesCounter(fn: (docId: string) => number): void {
  notesCounter = fn;
}

export function annotationCount(ex: DocExtraUserMeta): number {
  return (ex.highlights?.length ?? 0) + (ex.boxAnnotations?.length ?? 0);
}

function stamp(ms: number | undefined): string {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The text shown in a cell. */
export function itemColumnText(id: ItemColumnId, d: DocRecord, ex: DocExtraUserMeta, item: CslItem = itemOf(d, ex)): string {
  const f = FIELD_OF[id];
  if (f) return fieldText(item, f);
  switch (id) {
    case 'itemtype':
      return itemTypeLabel(item.type);
    case 'date':
      return fieldText(item, 'issued');
    case 'modified':
      return stamp(d.modified_at_ms);
    case 'notes': {
      const n = notesCounter(d.id);
      return n ? String(n) : '';
    }
    case 'attachment':
      return d.doc_kind === 'vanilla' ? '' : d.doc_kind.startsWith('epub') ? 'EPUB' : 'PDF';
    case 'annotations': {
      const n = annotationCount(ex);
      return n ? String(n) : '';
    }
    case 'retracted': {
      const s = retractionStatus(d.doi);
      return s === 'retracted' ? 'Retracted' : s === 'concern' ? 'Concern' : '';
    }
    case 'lastread':
      return ex.dateLastRead || '';
    case 'attcount': {
      const n = attachmentCount(d);
      return n ? String(n) : '';
    }
    case 'attsize':
      return formatBytes(attachmentBytes(d));
    default:
      return '';
  }
}

/** Sort key: a number for counts and flags, a sortable string for dates, else the text. */
export function itemColumnSortKey(id: ItemColumnId, d: DocRecord, ex: DocExtraUserMeta): string | number {
  switch (id) {
    case 'date':
      return itemDateSortKey(itemOf(d, ex).issued);
    case 'accessed':
      return itemDateSortKey(itemOf(d, ex).accessed);
    case 'modified':
      return d.modified_at_ms ?? 0;
    case 'notes':
      return notesCounter(d.id);
    case 'annotations':
      return annotationCount(ex);
    case 'retracted': {
      const s = retractionStatus(d.doi);
      return s === 'retracted' ? 2 : s === 'concern' ? 1 : 0;
    }
    case 'attachment':
      return d.doc_kind === 'vanilla' ? 0 : 1;
    case 'attcount':
      return attachmentCount(d);
    case 'attsize':
      return attachmentBytes(d);
    default:
      return itemColumnText(id, d, ex);
  }
}
