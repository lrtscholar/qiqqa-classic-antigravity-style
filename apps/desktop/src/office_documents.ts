// Quick Word blocks have no persistent IDs. Only rebase an open editor
// over a verified suffix of new blocks. Sheet imports prepend new sheets.
// Ambiguous replacements, removals and edits stay available for review.
import type { SpreadsheetCellDto, SpreadsheetWorkbookDto, WordDocumentModelDto } from './bridge';
import { asRecord } from './local_store';
import { OfficeFile } from './office_file';
import { OFFICE_WRITERS } from './office_store_lock';

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function isWordDocument(data: unknown): data is WordDocumentModelDto {
  const doc = asRecord(data);
  return !!doc && (doc.title === undefined || typeof doc.title === 'string') && Array.isArray(doc.blocks) && doc.blocks.every((block) => {
    if (block?.kind === 'table') {
      return Array.isArray(block.rows) && block.rows.every((row: unknown) =>
        Array.isArray(row) && row.every((cell) => typeof cell === 'string'));
    }
    return typeof block?.text === 'string' && ['heading', 'paragraph', 'quote', 'bullet'].includes(block.kind);
  });
}

export function isWorkbook(data: unknown): data is SpreadsheetWorkbookDto {
  const book = asRecord(data);
  return !!book && (book.title === undefined || typeof book.title === 'string') && Array.isArray(book.sheets) && book.sheets.length > 0 &&
    book.sheets.every((sheet) => typeof sheet?.name === 'string' && Array.isArray(sheet.cells) &&
      sheet.cells.every((cell: SpreadsheetCellDto) =>
        Number.isInteger(cell?.row) && Number.isInteger(cell?.col) && typeof cell.input === 'string' && typeof cell.display === 'string' &&
        (cell.literal === undefined || typeof cell.literal === 'boolean')));
}

export const wordFile = new OfficeFile<WordDocumentModelDto>({
  store: OFFICE_WRITERS.word,
  label: 'Word',
  decode: (data) => isWordDocument(data) ? { ...data, title: data.title ?? '' } : null,
  merge: (base, draft, saved) => {
    const n = base.blocks.length;
    if (!equal(base, { ...saved, blocks: saved.blocks.slice(0, n) })) return null;
    return { ...draft, blocks: [...draft.blocks, ...saved.blocks.slice(n)] };
  },
});

export const workbookFile = new OfficeFile<SpreadsheetWorkbookDto>({
  store: OFFICE_WRITERS.workbook,
  label: 'Sheet',
  decode: (data) => isWorkbook(data) ? { ...data, title: data.title ?? '' } : null,
  merge: (base, draft, saved) => {
    const added = saved.sheets.length - base.sheets.length;
    if (added < 0 || !equal(base, { ...saved, sheets: saved.sheets.slice(added) })) return null;
    const sheets = [...saved.sheets.slice(0, added), ...draft.sheets];
    if (new Set(sheets.map((sheet) => sheet.name.toLowerCase())).size !== sheets.length) return null;
    return { ...draft, sheets };
  },
});
