// Fix round 1 (F3): citing and reader findings from judges J3 and J2.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge.ts';
import type { DocExtraUserMeta } from '../../src/qiqqa_doc_extra.ts';
import { bibliographyHtmlDocument, bibliographyRtf, clipboardHtml, renderCitations } from '../../src/csl_render.ts';
import { parseCitePrefs } from '../../src/csl_style_core.ts';
import { formatBibliographyEntryHtml, formatInlineCitationCluster, renderRichScholarlyMarkdown, resolveCitekeyEntry } from '../../src/office_writer_core.ts';
import { distinctCslItems, DuplicateExportKeyError, exportDocs } from '../../src/csl_items_core.ts';
import { CAYW_PICKER_MS, caywOutcome } from '../../src/cayw_core.ts';
import { describeAutoExportScope, findCollectionByRef, parseAutoExports, suggestedExportFileName } from '../../src/auto_export_core.ts';
import { eventToChord, skipWhileTyping } from '../../src/keymap_core.ts';
import { deleteAnnotationsWithUndo, undoAnnotationDeletion, collectReaderAnnotations } from '../../src/reader_annot_core.ts';
import { colourNameOf } from '../../src/reader_zotero_palette.ts';

const HOSTILE = '<img src=x onerror=alert(1)>';

const hostileDoc = (): DocRecord =>
  ({
    id: 'evil1',
    doc_kind: 'pdf',
    title: `Title ${HOSTILE} <script>alert(2)</script>`,
    authors_display: `Zed<script>x</script>, Ann; O"Neil ${HOSTILE}, Bo`,
    year: 2020,
    venue: `Journal ${HOSTILE}`,
    citekey: 'zed2020',
    doi: '10.1/x"><script>',
    tags: [],
    abstract_text: '',
  }) as DocRecord;

const noScript = (s: string, where: string) => {
  assert.doesNotMatch(s, /<script/i, where);
  assert.doesNotMatch(s, /<img/i, where);
};

test('bibliography and grouped Quick Copy keep distinct records with the same citekey', async () => {
  const first = { ...hostileDoc(), id: 'first', citekey: 'shared', title: 'First evidence', authors_display: 'Sato, Chi' };
  const second = { ...hostileDoc(), id: 'second', citekey: 'shared', title: 'Second evidence', authors_display: 'Lee, Rei' };
  const reserved = { ...hostileDoc(), id: 'third', citekey: 'folio:first', title: 'Reserved key', authors_display: 'Patel, Davi' };
  const items = [first, second, reserved].map((doc) => ({ doc, extra: null }));
  const base = { items, styleKey: '', locale: '', bibliography: true };
  const prefs = parseCitePrefs(null);
  const bibliography = await renderCitations(base, [], [], prefs);
  assert.deepEqual(new Set(bibliography.entries.map((entry) => entry.id)), new Set(['folio:folio:first', 'folio:second', 'folio:first']));
  for (const title of ['First evidence', 'Second evidence', 'Reserved key']) {
    assert.equal(bibliography.entries.filter((entry) => entry.text.includes(title)).length, 1);
  }

  const picked = distinctCslItems(items.slice(0, 2));
  const cluster = await renderCitations({ ...base, items: picked, clusters: [picked.map(({ cslId: id }) => ({ id }))] }, [], [], prefs);
  assert.match(cluster.citations[0].text, /Sato/);
  assert.match(cluster.citations[0].text, /Lee/);
  await assert.rejects(renderCitations({ ...base, clusters: [[{ id: 'shared' }]] }, [], [], prefs), /Multiple papers use the citation key/);

  const caseDistinct = items.slice(0, 2).map((item, i) => ({ ...item, doc: { ...item.doc, citekey: i ? 'Shared' : 'shared' } }));
  const byCase = await renderCitations({ ...base, items: caseDistinct }, [], [], prefs);
  assert.ok(byCase.entries.some((entry) => entry.id === 'Shared' && entry.text.includes('Second evidence')));
  assert.ok(byCase.entries.some((entry) => entry.id === 'shared' && entry.text.includes('First evidence')));

  const json = JSON.parse(exportDocs(items, 'csljson'));
  assert.deepEqual(json.map(({ id, title }) => [id, title]), [
    ['folio:folio:first', 'First evidence'], ['folio:second', 'Second evidence'], ['folio:first', 'Reserved key'],
  ]);
  for (const format of ['bibtex', 'biblatex', 'ris'] as const) {
    assert.throws(() => exportDocs(items, format), DuplicateExportKeyError);
    assert.match(exportDocs([items[0]], format), /shared/);
  }
  assert.throws(() => exportDocs([
    { doc: first, extra: { rawBibtexOverride: '% Source note @article{pretend, title={A comment}}\n@comment{Archive metadata}\n@article{override, title = {First evidence}}' } as DocExtraUserMeta },
    { doc: { ...second, citekey: 'override' }, extra: null },
  ], 'bibtex'), /citation key “override”/);
});

test('hostile names and titles are escaped on every HTML output path', async () => {
  const docs = [hostileDoc()];
  const order = new Map([['zed2020', 1]]);
  for (const style of ['apa7', 'harvard', 'amj', 'chicago', 'ieee', 'nature', 'biblatex'] as const) {
    const cluster = formatInlineCitationCluster(['zed2020', 'missing<b>key'], style, docs, order);
    noScript(cluster, `cluster ${style}`);
    const entry = formatBibliographyEntryHtml(resolveCitekeyEntry('zed2020', docs), 1, style);
    noScript(entry, `entry ${style}`);
  }
  assert.match(formatInlineCitationCluster(['zed2020'], 'apa7', docs, order), /&lt;script&gt;/);
  // The built-in renderer (browser build) feeding the bibliography dialog, Quick Copy and InCite.
  for (const browserStyle of ['apa7', 'chicago', 'harvard', 'ieee', 'nature', 'amj']) {
    const res = await renderCitations(
      { items: [{ doc: hostileDoc(), extra: null }], styleKey: 'x', locale: '', bibliography: true },
      [],
      [],
      { ...parseCitePrefs(null), browserStyle: browserStyle as never }
    );
    assert.equal(res.engine, 'builtin');
    for (const p of [...res.citations, ...res.entries]) {
      noScript(p.html, `render ${browserStyle}`);
      noScript(clipboardHtml([p]), `clipboard ${browserStyle}`);
      noScript(bibliographyHtmlDocument(HOSTILE, [p], true), `html file ${browserStyle}`);
      // RTF is not HTML: the escaped text becomes the literal characters again, as typed.
      assert.doesNotMatch(bibliographyRtf([p], true), /&lt;/, `rtf ${browserStyle}`);
      // The plain text keeps what the user typed.
      assert.match(p.text, /Zed|1/);
    }
  }
  // Office preview: markdown with citations.
  const md = renderRichScholarlyMarkdown(`See [@zed2020] and @zed2020 ${HOSTILE}`, 'apa7', docs, []);
  noScript(md.bodyHtml, 'office body');
  noScript(md.referencesHtml, 'office refs');
  // Exports are text formats; they carry the text as is (no HTML context).
  assert.match(exportDocs([{ doc: hostileDoc(), extra: null }], 'csljson'), /Zed<script>/);
});

test('clipboard HTML carries small caps inline for word processors', () => {
  const h = clipboardHtml([{ html: 'A <span class="csl-sc">Smith</span>', text: 'A Smith' }]);
  assert.match(h, /<span class="csl-sc" style="font-variant:small-caps">Smith<\/span>/);
  assert.match(h, /^<div class="csl-entry">/);
});

test('CAYW: the picker closes before the desktop gives up, and late answers go to the clipboard', () => {
  assert.ok(CAYW_PICKER_MS < 120_000 && CAYW_PICKER_MS > 60_000);
  assert.deepEqual(caywOutcome('[@a]', true), { copy: false, message: 'Sent the citation to your editor.' });
  const late = caywOutcome('[@a]', false);
  assert.equal(late.copy, true);
  assert.match(late.message!, /stopped waiting; the citation was copied/);
  assert.equal(caywOutcome('', true).message, null, 'cancel says nothing');
  assert.equal(caywOutcome('', false).copy, false);
  const expired = caywOutcome('[@a]', false, 'expired');
  assert.equal(expired.copy, true);
  assert.match(expired.message!, /copied/);
  assert.match(caywOutcome('', false, 'expired').message!, /two minutes/);
});

test('auto-export and the pull route reach real collections (with subcollections)', () => {
  const cols = [
    { id: 'c1', name: 'Thesis', parent_id: null, deleted_at_ms: null },
    { id: 'c2', name: 'Chapter 2', parent_id: 'c1', deleted_at_ms: null },
    { id: 'c3', name: 'Chapter 2', parent_id: null, deleted_at_ms: null },
    { id: 'c4', name: 'Old', parent_id: null, deleted_at_ms: 5 },
  ];
  assert.equal(findCollectionByRef(cols, 'c2')?.id, 'c2');
  assert.equal(findCollectionByRef(cols, 'thesis')?.id, 'c1');
  assert.equal(findCollectionByRef(cols, 'Chapter 2'), null, 'ambiguous name');
  assert.equal(findCollectionByRef(cols, 'Thesis/chapter 2')?.id, 'c2');
  assert.equal(findCollectionByRef(cols, 'Old'), null, 'trashed');
  assert.equal(findCollectionByRef(cols, ''), null);
  const [ae] = parseAutoExports([
    { id: 'a', path: '/x/t.bib', format: 'bibtex', scope: { kind: 'collection', id: 'c1', name: 'Thesis', subcollections: true } },
  ]);
  assert.deepEqual(ae.scope, { kind: 'collection', id: 'c1', name: 'Thesis', subcollections: true });
  assert.equal(describeAutoExportScope(ae.scope), 'Collection “Thesis” and its subcollections');
  assert.equal(suggestedExportFileName(ae.scope, 'ris'), 'thesis.ris');
  assert.equal(parseAutoExports([{ id: 'b', path: '/y', format: 'ris', scope: { kind: 'collection', id: 'c1' } }])[0].scope.kind, 'collection');
});

test('keymap: AltGr typing is not a shortcut, and Ctrl+Shift+Z stays Redo in text fields', () => {
  const ev = (o: Partial<Parameters<typeof eventToChord>[0]>) => ({ key: 'c', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });
  assert.equal(eventToChord(ev({ key: 'ć', code: 'KeyC', ctrlKey: true, altKey: true, getModifierState: (k: string) => k === 'AltGraph' })), '');
  assert.equal(eventToChord(ev({ key: 'c', code: 'KeyC', ctrlKey: true, altKey: true, getModifierState: () => false })), 'Ctrl+Alt+C');
  assert.equal(eventToChord(ev({ key: 'AltGraph' })), '');
  assert.equal(skipWhileTyping('Ctrl+Shift+Z'), true);
  assert.equal(skipWhileTyping('Shift+L'), true);
  assert.equal(skipWhileTyping('Ctrl+Shift+C'), false);
  assert.equal(skipWhileTyping('Ctrl+K'), false);
});

const extraWith = (): DocExtraUserMeta =>
  ({
    bibType: 'article', volume: '', number: '', pages: '', publisher: '', comments: '', colour: '', dateAdded: '', dateLastRead: '', dateLastCited: '',
    highlights: [
      { id: 'h1', page: 1, rects: [{ left: 0.1, top: 0.1, width: 0.2, height: 0.02 }], color: '#ffd400', semanticLabel: '', text: 'a', comment: '', tags: [], createdAt: '' },
      { id: 'h2', page: 2, rects: [{ left: 0.1, top: 0.1, width: 0.2, height: 0.02 }], color: '#2ea8e5', semanticLabel: '', text: 'b', comment: '', tags: [], createdAt: '' },
    ],
    boxAnnotations: [{ id: 'b1', page: 1, left: 0.5, top: 0.5, width: 0.1, height: 0.1, color: '#5fb236', text: 'box', tags: [] }],
    inkStrokes: { 3: [{ color: '#000000', points: [{ x: 0, y: 0 }, { x: 0.1, y: 0.1 }] }, { color: '#ff0000', points: [{ x: 0.2, y: 0.2 }, { x: 0.3, y: 0.3 }] }] },
  }) as DocExtraUserMeta;

test('sidebar deletes can be undone, keeping marks added since', () => {
  const ex = extraWith();
  const before = collectReaderAnnotations(ex).map((a) => a.key);
  const del = deleteAnnotationsWithUndo(ex, ['hl:h1', 'box:b1', 'ink:3:0']);
  assert.equal(del.count, 3);
  assert.equal(collectReaderAnnotations(ex).length, before.length - 3);
  ex.highlights!.push({ id: 'h3', page: 4, rects: [{ left: 0.1, top: 0.1, width: 0.2, height: 0.02 }], color: '#aaaaaa', semanticLabel: '', text: 'c', comment: '', tags: [], createdAt: '' });
  assert.equal(undoAnnotationDeletion(ex, del), 3);
  assert.deepEqual(ex.highlights!.map((h) => h.id), ['h1', 'h2', 'h3']);
  assert.equal(ex.boxAnnotations![0].id, 'b1');
  assert.equal(ex.inkStrokes![3][0].color, '#000000');
  // Undo twice does not duplicate highlights or boxes.
  undoAnnotationDeletion(ex, { ...del, ink: [] });
  assert.equal(ex.highlights!.length, 3);
});

test('colour swatches are named', () => {
  assert.equal(colourNameOf('#FFD400'), 'Yellow');
  assert.equal(colourNameOf('#2ea8e5'), 'Blue');
  assert.match(colourNameOf('#fde047'), /Classic Yellow \(Key Claim\)/);
  assert.equal(colourNameOf('#808080'), 'Gray');
  assert.equal(colourNameOf('#00ff00'), 'Green');
  assert.equal(colourNameOf('#800000'), 'Dark red');
  assert.equal(colourNameOf('rgba(1,2,3,0.5)'), 'Custom colour');
});
