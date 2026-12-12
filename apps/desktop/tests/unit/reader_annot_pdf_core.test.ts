import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra.ts';
import {
  applyPdfAnnotationImport,
  buildExportAnnotations,
  importedOriginals,
  planAnnotatedExport,
  refOfImportKey,
  keptAnnotationRects,
  pagesWithReplacedOriginals,
  withoutUntouchedOriginals,
  exportReportText,
  countKinds,
  mapPdfAnnotation,
  normToUser,
  pdfDateToIso,
  planCount,
  planPdfAnnotationImport,
  rgbToHex,
  userToNorm,
  type PageGeom,
  type PdfPageAnnots,
} from '../../src/reader_annot_pdf_core.ts';
import { collectReaderAnnotations } from '../../src/reader_annot_core.ts';

function emptyExtra(): DocExtraUserMeta {
  return {
    bibType: 'article', volume: '', number: '', pages: '', publisher: '', comments: '', colour: '',
    dateAdded: '', dateLastRead: '', dateLastCited: '', boxAnnotations: [], highlights: [], inkStrokes: {},
  };
}

let seq = 0;
const makeId = (p: string) => `${p}-${++seq}`;
const near = (a: number, b: number, tol = 0.002) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

test('page-fraction ↔ user-space mapping round-trips on every rotation and an offset CropBox', () => {
  for (const rotate of [0, 90, 180, 270, -90]) {
    const g: PageGeom = { view: [20, 30, 620, 830], rotate };
    for (const [nx, ny] of [[0, 0], [1, 1], [0.25, 0.75], [0.9, 0.1]]) {
      const [ux, uy] = normToUser(g, nx, ny);
      const [bx, by] = userToNorm(g, ux, uy);
      near(bx, nx, 1e-9);
      near(by, ny, 1e-9);
    }
  }
  // Same corners as crates/folio-pdf annot_export.rs tests.
  assert.deepEqual(normToUser({ view: [0, 0, 600, 800], rotate: 90 }, 1, 0), [0, 800]);
  assert.deepEqual(normToUser({ view: [0, 0, 600, 800], rotate: 270 }, 0, 1), [0, 800]);
});

test('maps colours, dates and each supported subtype; ignores links and unknown kinds', () => {
  assert.equal(rgbToHex([255, 212, 0]), '#ffd400');
  assert.equal(rgbToHex(null, '#000000'), '#000000');
  assert.equal(pdfDateToIso("D:20240102030405+01'00"), '2024-01-02T03:04:05Z');
  assert.equal(pdfDateToIso('garbage'), '');
  const g: PageGeom = { view: [0, 0, 600, 800], rotate: 0 };
  const hl = mapPdfAnnotation({ id: '5R', subtype: 'Squiggly', color: [0, 0, 255], quadPoints: [60, 720, 240, 720, 60, 704, 240, 704], contentsObj: { str: 'why?' }, overlaidText: ' the  quoted   words ' }, 3, g, 'now');
  assert.ok(hl && hl.kind === 'highlight');
  assert.equal(hl.item.style, 'squiggly');
  assert.equal(hl.item.text, 'the quoted words');
  assert.equal(hl.item.comment, 'why?');
  near(hl.item.rects[0].left, 0.1);
  near(hl.item.rects[0].top, 0.1);
  const note = mapPdfAnnotation({ subtype: 'Text', rect: [100, 700, 118, 718], contentsObj: { str: 'Sticky' } }, 1, g, 'now');
  assert.ok(note && note.kind === 'box' && note.item.text === 'Sticky' && note.item.width >= 0.05);
  const ft = mapPdfAnnotation({ subtype: 'FreeText', rect: [100, 600, 300, 640], contentsObj: { str: 'Typed text' } }, 1, g, 'now');
  assert.ok(ft && ft.kind === 'box' && ft.item.text === 'Typed text');
  const ink = mapPdfAnnotation({ subtype: 'Ink', color: [0, 0, 0], inkLists: [[0, 800, 600, 0], [{ x: 0, y: 0 }, { x: 600, y: 800 }]], borderStyle: { width: 1.5 } }, 2, g, 'now');
  assert.ok(ink && ink.kind === 'ink' && ink.strokes.length === 2);
  assert.deepEqual(ink.strokes[0].points, [{ x: 0, y: 0 }, { x: 1, y: 1 }]);
  assert.equal(mapPdfAnnotation({ subtype: 'Link', rect: [0, 0, 1, 1] }, 1, g, 'now'), null);
  assert.equal(mapPdfAnnotation({ subtype: 'Highlight' }, 1, g, 'now'), null, 'no geometry, no mark');
});

test('import is planned once: a second run finds only duplicates', () => {
  const g: PageGeom = { view: [0, 0, 600, 800], rotate: 0 };
  const pages: PdfPageAnnots[] = [
    { page: 1, geom: g, annots: [
      { id: '1R', subtype: 'Highlight', color: [255, 0, 0], quadPoints: [60, 720, 240, 720, 60, 704, 240, 704] },
      { id: '2R', subtype: 'Square', rect: [100, 100, 200, 200], borderStyle: { width: 2 }, contentsObj: { str: 'box' } },
      { id: '3R', subtype: 'Link', rect: [0, 0, 10, 10] },
      { id: '4R', subtype: 'Stamp', rect: [0, 0, 10, 10] },
    ] },
  ];
  const ex = emptyExtra();
  const plan = planPdfAnnotationImport(pages, ex, '2026-12-10T00:00:00Z');
  assert.equal(planCount(plan), 2);
  assert.equal(plan.unsupported, 1, 'stamps are reported; links are not annotations to import');
  assert.equal(applyPdfAnnotationImport(ex, plan, makeId), 2);
  assert.deepEqual(ex.importedPdfAnnots, ['1:1R', '1:2R']);
  const again = planPdfAnnotationImport(pages, ex, 'now');
  assert.equal(planCount(again), 0);
  assert.equal(again.duplicates, 2);
  // A copy of the same mark under another object number (e.g. a re-saved file) is still a duplicate.
  const moved = planPdfAnnotationImport([{ ...pages[0], annots: [{ ...pages[0].annots[0], id: '99R' }] }], ex, 'now');
  assert.equal(moved.duplicates, 1);
});

test('export records cover every Folio kind; box notes carry their text and tags', () => {
  const ex = emptyExtra();
  ex.highlights = [
    { id: 'a', page: 1, rects: [{ left: 0.1, top: 0.1, width: 0.2, height: 0.02 }], color: '#ffd400', semanticLabel: '', text: 'q', comment: 'c', tags: ['t'], createdAt: '2026-01-01', style: 'strike' },
    { id: 'e', page: 1, cfi: '/6', rects: [], color: '#ffd400', semanticLabel: '', text: '', comment: '', tags: [], createdAt: '' },
  ];
  ex.boxAnnotations = [{ id: 'b', page: 2, left: 0.1, top: 0.1, width: 0.2, height: 0.2, color: 'rgba(1,2,3,0.4)', text: 'Box', tags: ['x'], calloutAnchor: { x: 0, y: 0 } }];
  ex.inkStrokes = { 3: [{ color: '#000000', width: 4, points: [{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }] }] };
  const out = buildExportAnnotations(ex, 'Me');
  assert.deepEqual(countKinds(out), { strikeout: 1, square: 1, ink: 1 });
  const box = out.find((o) => o.kind === 'square')!;
  assert.equal(box.contents, 'Box\n\n#x');
  assert.equal(box.color, '#ffd400', 'non-hex colours fall back to a valid colour');
  assert.equal(out.find((o) => o.kind === 'strikeout')!.contents, 'c\n\n#t');
  assert.equal(out.find((o) => o.kind === 'ink')!.lineWidth, 3);
  assert.ok(out.every((o) => o.nm.startsWith('folio-') && o.author === 'Me'));
});

// The fixture is written by crates/folio-pdf (annot_export.rs, test `write_fixture_for_desktop_tests`):
// one Highlight, Underline, StrikeOut, Squiggly, Square and Ink on page 1 and a Highlight on page 2,
// which is rotated 90°. Every mark sits at left 0.1, top 0.1, width 0.3, height 0.02 of the page as shown.
test('round trip: the desktop exporter’s PDF re-imports with PDF.js to the same annotations', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', 'annotated_export.pdf')));
  const task = pdfjs.getDocument({ data, verbosity: 0 });
  const doc = await task.promise;
  const pages: PdfPageAnnots[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    pages.push({ page: p, geom: { view: page.view as [number, number, number, number], rotate: page.rotate }, annots: await page.getAnnotations() });
  }
  await task.destroy();
  const ex = emptyExtra();
  const plan = planPdfAnnotationImport(pages, ex, 'now');
  assert.equal(planCount(plan), 7);
  applyPdfAnnotationImport(ex, plan, makeId);
  const list = collectReaderAnnotations(ex);
  assert.deepEqual(countKinds(list), { highlight: 2, underline: 1, strike: 1, squiggly: 1, box: 1, ink: 1 });
  for (const a of list.filter((x) => x.kind !== 'ink' && x.kind !== 'box')) {
    near(a.bbox!.left, 0.1);
    near(a.bbox!.top, 0.1);
    near(a.bbox!.width, 0.3);
    near(a.bbox!.height, 0.02);
  }
  const box = list.find((a) => a.kind === 'box')!;
  near(box.bbox!.left, 0.1, 0.01);
  assert.equal(box.text, 'Note with ünïcode');
  assert.equal(list.find((a) => a.page === 2)!.kind, 'highlight', 'rotated page maps back to the same spot');
  // Marks that came from this PDF and were not changed are not written again: the copy keeps
  // the originals, so nothing is doubled (the same rule keeps them out of the print overlay).
  const untouched = planAnnotatedExport(ex, 'Folio');
  assert.equal(untouched.records.length, 0);
  assert.deepEqual(untouched.removeRefs, []);
  assert.equal(untouched.keptOriginals, 7);
  assert.equal(collectReaderAnnotations(withoutUntouchedOriginals(ex)).length, 0);
  assert.equal(pagesWithReplacedOriginals(importedOriginals(ex)).size, 0);
  assert.ok([...(ex.highlights ?? []), ...(ex.boxAnnotations ?? [])].every((x) => x.pdfSource && /^\d+:\d+R/.test(x.pdfSource.key)));
  // Edit one highlight's comment and delete the box: the edited mark is written and replaces its
  // original (by object ref); the deleted box's original is taken out.
  const edited = ex.highlights![0];
  edited.comment = 'changed';
  const boxItem = ex.boxAnnotations![0];
  ex.boxAnnotations = [];
  const after = planAnnotatedExport(ex, 'Folio');
  assert.equal(after.records.length, 1);
  assert.equal(after.records[0].contents, 'changed');
  assert.deepEqual(after.removeRefs.sort(), [refOfImportKey(edited.pdfSource!.key), refOfImportKey(boxItem.pdfSource!.key)].sort());
  assert.equal(after.keptOriginals, 5);
  // Print draws Folio's version of the edited import; the untouched ones print as the PDF has
  // them; the page with the edited and the deleted originals is printed without them.
  const overlay = withoutUntouchedOriginals(ex);
  assert.deepEqual(overlay.highlights!.map((h) => h.id), [edited.id]);
  assert.equal(overlay.boxAnnotations!.length, 0);
  const origin = importedOriginals(ex);
  const editedPage = Number(edited.pdfSource!.key.split(':')[0]);
  assert.ok(pagesWithReplacedOriginals(origin).has(editedPage));
  const pageAnnots = pages.find((p) => p.page === editedPage)!.annots;
  const kept = keptAnnotationRects(editedPage, pageAnnots, origin);
  const replacedRefs = new Set([refOfImportKey(edited.pdfSource!.key), refOfImportKey(boxItem.pdfSource!.key)]);
  assert.equal(kept.length, pageAnnots.filter((a) => !replacedRefs.has(a.id!)).length);
  // Deleting one of an ink annotation's strokes counts as an edit of that annotation.
  const inkPage = Number(Object.keys(ex.inkStrokes!).find((k) => ex.inkStrokes![Number(k)].length)!);
  const inkKey = ex.inkStrokes![inkPage][0].pdfSource!.key;
  assert.equal(importedOriginals(ex).untouched.has(inkKey), true);
  ex.inkStrokes![inkPage][0] = { ...ex.inkStrokes![inkPage][0], color: '#ff0000' };
  assert.equal(importedOriginals(ex).edited.has(inkKey), true);
  // Importing the same file again adds nothing.
  assert.equal(planCount(planPdfAnnotationImport(pages, ex, 'now')), 0);
});

test('print keeps every other annotation, and drops pop-ups and replies of a replaced original', () => {
  const origin = { untouched: new Set<string>(), edited: new Set(['2:10R']), gone: new Set(['2:20R', '3:5R']) };
  assert.deepEqual([...pagesWithReplacedOriginals(origin)].sort(), [2, 3]);
  const rect = (x: number) => [x, 10, x + 5, 20];
  const annots = [
    { id: '10R', subtype: 'Highlight', rect: rect(0) },
    { id: '11R', subtype: 'Popup', rect: rect(10), parentId: '10R' },
    { id: '20R', subtype: 'Square', rect: rect(20) },
    { id: '21R', subtype: 'Text', rect: rect(30), inReplyTo: '20R' },
    { id: '22R', subtype: 'Text', rect: rect(40), inReplyTo: '21R' },
    { id: '30R', subtype: 'FreeText', rect: [55, 30, 50, 10] },
    { id: '31R', subtype: 'Ink' },
  ];
  assert.deepEqual(keptAnnotationRects(2, annots, origin), [[50, 10, 55, 30]]);
  // On page 3 only 5R is replaced, so everything here prints.
  assert.equal(keptAnnotationRects(3, annots, origin).length, 6);
});

test('annotated export report text names kept, replaced and skipped marks', () => {
  assert.equal(exportReportText({ written: 2, skipped: 0 }, 0, '/x.pdf'), 'Saved a copy with 2 annotations written to /x.pdf.');
  const t = exportReportText({ written: 1, skipped: 1, removed: 2 }, 3, '/y.pdf');
  assert.match(t, /1 skipped: page not in the file/);
  assert.match(t, /3 imported from this PDF and unchanged/);
  assert.match(t, /2 originals you edited or deleted in Folio replaced or removed/);
});

test('legacy imports without a source tag: their originals are replaced, not doubled', () => {
  const ex = emptyExtra();
  ex.importedPdfAnnots = ['1:12R', '1:'];
  ex.highlights = [{ id: 'old', page: 1, rects: [{ left: 0.1, top: 0.1, width: 0.2, height: 0.02 }], color: '#ffd400', semanticLabel: 'Imported', text: '', comment: '', tags: [], createdAt: '' }];
  const plan = planAnnotatedExport(ex, '');
  assert.equal(plan.records.length, 1);
  assert.deepEqual(plan.removeRefs, ['12R']);
});
