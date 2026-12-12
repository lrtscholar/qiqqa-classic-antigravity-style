// Sheet imports prepend new sheets. Keep the stored prefix only when the
// rest of the saved workbook exactly matches the view that was edited.
import type { SpreadsheetCellDto, SpreadsheetWorkbookDto } from './bridge';
import { asRecord } from './local_store';
import { OfficeFile } from './office_file';
import { OFFICE_WRITERS } from './office_store_lock';

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function isWorkbook(data: unknown): data is SpreadsheetWorkbookDto {
  const book = asRecord(data);
  return !!book && (book.title === undefined || typeof book.title === 'string') && Array.isArray(book.sheets) && book.sheets.length > 0 &&
    book.sheets.every((sheet) => typeof sheet?.name === 'string' && Array.isArray(sheet.cells) &&
      Number.isSafeInteger(sheet.rows) && sheet.rows >= 0 && Number.isSafeInteger(sheet.cols) && sheet.cols >= 0 &&
      sheet.cells.every((cell: SpreadsheetCellDto) =>
        Number.isSafeInteger(cell?.row) && cell.row > 0 && Number.isSafeInteger(cell?.col) && cell.col > 0 &&
        typeof cell.input === 'string' && typeof cell.display === 'string' &&
        (cell.literal === undefined || typeof cell.literal === 'boolean')));
}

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
