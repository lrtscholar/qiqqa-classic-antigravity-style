// Attachments, fix round 1: files follow an edit of their item's details (template-named files
// only, linked ones after a confirm), files saved from the web are named once their record has
// its file, and highlighting inside an earlier highlight keeps the selection's own text.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import { applyItemTypeEdit, type DocExtraUserMeta } from '../../src/qiqqa_doc_extra';
import { attachmentHost, configureAttachmentHost, setAttachmentIndexForTests, type AttachmentRecord } from '../../src/attachments_core';
import { defaultFileRenamePrefs, saveFileRenamePrefs, validateFileRenamePrefs } from '../../src/attachment_prefs';
import { editRenameRows, rememberRenameStems, savingWithRename, scheduleRenameAfterEdit } from '../../src/file_rename_on_edit';
import { keepDifferentFiles, planDuplicateMerge } from '../../src/library_dupes_core';
import { resetLocalStoreForTests } from '../../src/local_store';
import { isTemplateName, pendingNameRound, planEditRenames } from '../../src/file_rename_plan';
import { rangeTextOffsets } from '../../src/snapshot_anchor';

const SRC = join(import.meta.dirname, '..', '..', 'src');

function att(over: Partial<AttachmentRecord>): AttachmentRecord {
  return {
    id: 'a1',
    library_id: 'lib',
    doc_id: 'd1',
    kind: 'stored',
    title: 'Supplement',
    file_name: 'supp.pdf',
    content_blake3: 'ab',
    ext: 'pdf',
    link_path: null,
    link_relative: false,
    mime: 'application/pdf',
    size_bytes: 100,
    source_url: '',
    highlights: [],
    added_at_ms: 1,
    modified_at_ms: 1,
    deleted_hlc: null,
    ...over,
  };
}

test('renaming after an edit is on by default and kept when saved', () => {
  assert.equal(defaultFileRenamePrefs().renameOnEdit, true);
  assert.equal(validateFileRenamePrefs({ template: '{year}', renameNewFiles: true })?.renameOnEdit, true, 'older settings get the default');
  assert.equal(validateFileRenamePrefs({ template: '{year}', renameNewFiles: true, renameOnEdit: false })?.renameOnEdit, false);
});

test('template names are recognised, numbered copies included', () => {
  assert.ok(isTemplateName('Smith - 2020 - Old title.pdf', 'Smith - 2020 - Old title', 'pdf'));
  assert.ok(isTemplateName('smith - 2020 - old title (2).PDF', 'Smith - 2020 - Old title', 'pdf'));
  assert.equal(isTemplateName('Smith - 2020 - Old title (draft).pdf', 'Smith - 2020 - Old title', 'pdf'), false);
  assert.equal(isTemplateName('my notes.pdf', 'Smith - 2020 - Old title', 'pdf'), false);
  assert.equal(isTemplateName('x.pdf', '', 'pdf'), false);
});

test('an edit renames only the files named from the old details; linked ones are marked for a confirm', () => {
  const oldStem = 'Smith - 2020 - Old title';
  const rows = planEditRenames({
    docId: 'd1',
    title: 'New title',
    primaryName: 'Smith - 2020 - Old title.pdf',
    primaryExt: 'pdf',
    extras: [
      att({ id: 's', file_name: 'Smith - 2020 - Old title (2).pdf' }),
      att({ id: 'l', kind: 'linked', file_name: 'Smith - 2020 - Old title.xlsx', ext: 'xlsx' }),
      att({ id: 'mine', file_name: 'Reviewer comments.pdf' }),
      att({ id: 'snap', kind: 'snapshot', ext: 'html', file_name: 'Smith - 2020 - Old title.html' }),
      att({ id: 'gone', file_name: 'Smith - 2020 - Old title (3).pdf', deleted_hlc: 'h' }),
    ],
    oldStem,
    newStem: 'Smith - 2020 - New title',
  });
  assert.deepEqual(
    rows.map((r) => [r.target.kind === 'attachment' ? r.target.attachment.id : 'primary', r.from, r.to, r.onDisk]),
    [
      ['primary', 'Smith - 2020 - Old title.pdf', 'Smith - 2020 - New title.pdf', false],
      ['s', 'Smith - 2020 - Old title (2).pdf', 'Smith - 2020 - New title (2).pdf', false],
      ['l', 'Smith - 2020 - Old title.xlsx', 'Smith - 2020 - New title.xlsx', true],
    ]
  );
  // Details that do not change the name (a rating, a tag) rename nothing.
  assert.deepEqual(planEditRenames({ docId: 'd1', title: 't', primaryName: 'Smith - 2020 - Old title.pdf', primaryExt: 'pdf', extras: [], oldStem, newStem: oldStem }), []);
  // A file named by hand keeps its name, and a new name never takes one already used.
  const kept = planEditRenames({
    docId: 'd1',
    title: 't',
    primaryName: 'My copy.pdf',
    primaryExt: 'pdf',
    extras: [att({ id: 'x', file_name: 'Old.pdf' }), att({ id: 'y', file_name: 'New.pdf' })],
    oldStem: 'Old',
    newStem: 'New',
  });
  assert.deepEqual(kept.map((r) => r.to), ['New (2).pdf']);
});

function docOf(over: Partial<DocRecord>): DocRecord {
  return {
    id: 'd1',
    doc_kind: 'pdf',
    title: 'Old title',
    authors_display: 'Smith, Jane',
    year: 2020,
    venue: 'Journal',
    reading_stage: '',
    rating: 0,
    is_favourite: false,
    page_or_spine_cnt: 1,
    citekey: 'smith2020',
    doi: null,
    tags: [],
    auto_tags: [],
    abstract_text: '',
    excerpt_html: '',
    portals: [],
    ...over,
  };
}

/** The app around the attachment screens, recorded: messages, Undo actions and saves. */
function fakeHost(docs: DocRecord[]) {
  const extras = new Map<string, DocExtraUserMeta>();
  const log = { toasts: [] as string[], actions: [] as { message: string; label: string; run: () => void }[], saves: 0 };
  configureAttachmentHost({
    libraryId: () => 'lib',
    docs: () => docs,
    getExtra: (d) => {
      if (!extras.has(d.id)) extras.set(d.id, { bibType: 'article', volume: '', number: '', pages: '', publisher: '', comments: '', colour: '', dateAdded: '', dateLastRead: '', dateLastCited: '', boxAnnotations: [], highlights: [], customBibFields: [] } as unknown as DocExtraUserMeta);
      return extras.get(d.id)!;
    },
    saveExtras: () => void log.saves++,
    persistDoc: async () => true,
    hydrate: async () => {},
    openInReader: () => {},
    toast: (m) => void log.toasts.push(m),
    toastAction: (message, label, run) => void log.actions.push({ message, label, run }),
    rerender: () => {},
    proxies: () => [],
  });
  return { extras, log };
}

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

test('an edit renames the template-named file once the edits settle, and Undo puts the name back', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const doc = docOf({});
  const { extras, log } = fakeHost([doc]);
  setAttachmentIndexForTests([]);
  attachmentHost().getExtra(doc);
  const ex = extras.get('d1')!;
  rememberRenameStems([doc]);
  // The primary file carries the template name of the details as loaded.
  ex.primaryFileName = 'Smith - 2020 - Old title.pdf';
  assert.deepEqual(editRenameRows(doc, 'Smith - 2020 - Old title'), [], 'no change, nothing to rename');
  // Two edits in a row (title, then year): one rename, after the edits settle.
  doc.title = 'New title';
  scheduleRenameAfterEdit(doc);
  t.mock.timers.tick(600);
  doc.year = 2021;
  scheduleRenameAfterEdit(doc);
  t.mock.timers.tick(1199);
  await settle();
  assert.equal(ex.primaryFileName, 'Smith - 2020 - Old title.pdf', 'nothing happens while edits keep coming');
  t.mock.timers.tick(1);
  await settle();
  assert.equal(ex.primaryFileName, 'Smith - 2021 - New title.pdf');
  assert.equal(log.actions.length, 1);
  assert.equal(log.actions[0].label, 'Undo');
  assert.match(log.actions[0].message, /^Renamed 1 file to match the edited details \("Smith - 2021 - New title\.pdf"\)/);
  // Undo puts the old name back and says so.
  log.actions[0].run();
  await settle();
  assert.equal(ex.primaryFileName, 'Smith - 2020 - Old title.pdf');
  assert.deepEqual(log.toasts, ['Put back the old file name.']);
  // A file named by hand never follows an edit.
  ex.primaryFileName = 'My annotated copy.pdf';
  doc.title = 'Third title';
  scheduleRenameAfterEdit(doc);
  t.mock.timers.tick(1200);
  await settle();
  assert.equal(ex.primaryFileName, 'My annotated copy.pdf');
  assert.equal(log.actions.length, 1);
});

test('editing a template field kept only in the extra details (volume) renames too, and the setting can turn it off', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const doc = docOf({ id: 'd2' });
  const { extras, log } = fakeHost([doc]);
  setAttachmentIndexForTests([]);
  const data = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, String(v)), removeItem: (k: string) => void data.delete(k), key: () => null, length: 0, clear: () => data.clear() };
  resetLocalStoreForTests();
  const template = '{author|suffix= - }{volume|suffix= - }{title}';
  assert.ok(saveFileRenamePrefs({ ...defaultFileRenamePrefs(), template }));
  try {
    attachmentHost().getExtra(doc).volume = '12';
    rememberRenameStems([doc]);
    const ex = extras.get('d2')!;
    ex.primaryFileName = 'Smith - 12 - Old title.pdf';
    ex.volume = '13';
    scheduleRenameAfterEdit(doc);
    t.mock.timers.tick(1200);
    await settle();
    assert.equal(ex.primaryFileName, 'Smith - 13 - Old title.pdf');
    assert.equal(log.actions.length, 1);
    // Turned off: an edit leaves the names alone.
    saveFileRenamePrefs({ ...defaultFileRenamePrefs(), template, renameOnEdit: false });
    ex.volume = '14';
    scheduleRenameAfterEdit(doc);
    t.mock.timers.tick(1200);
    await settle();
    assert.equal(ex.primaryFileName, 'Smith - 13 - Old title.pdf');
  } finally {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    resetLocalStoreForTests();
  }
});

test('a save of an item\'s details that worked renames its files; a failed save leaves them', async (t) => {
  // persistDocMutation (the save every edit path uses, merges included) is this wrapper around
  // the store's save; the merge's own use of it is tested in attachments_fix3.test.ts.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const doc = docOf({ id: 'd3' });
  const { extras } = fakeHost([doc]);
  setAttachmentIndexForTests([]);
  attachmentHost().getExtra(doc);
  const ex = extras.get('d3')!;
  rememberRenameStems([doc]);
  ex.primaryFileName = 'Smith - 2020 - Old title.pdf';
  let ok = false;
  const saves: [string, string[]][] = [];
  const save = savingWithRename(async (d: DocRecord, tags: string[]) => (saves.push([d.id, tags]), ok));
  doc.title = 'Failed title';
  assert.equal(await save(doc, ['x']), false);
  t.mock.timers.tick(1200);
  await settle();
  assert.equal(ex.primaryFileName, 'Smith - 2020 - Old title.pdf', 'a failed save renames nothing');
  ok = true;
  doc.title = 'Saved title';
  assert.equal(await save(doc, ['y']), true);
  t.mock.timers.tick(1200);
  await settle();
  assert.equal(ex.primaryFileName, 'Smith - 2020 - Saved title.pdf');
  assert.deepEqual(saves, [['d3', ['x']], ['d3', ['y']]]);
});

test('the item-type edit is saved like the other fields, with the BibTeX rebuilt from them', () => {
  const doc = docOf({ id: 'd4' });
  const extra = { bibType: 'article', rawBibtexOverride: '@article{old,}' } as unknown as DocExtraUserMeta;
  const saved: string[] = [];
  applyItemTypeEdit(doc, extra, 'inproceedings', (d) => void saved.push(d.id));
  assert.deepEqual(saved, ['d4']);
  assert.equal(extra.bibType, 'inproceedings');
  assert.equal(extra.rawBibtexOverride, undefined);
});

test('browser merge: a copy\'s different PDF becomes an attachment of the kept record; one that cannot be kept stays unmerged', async () => {
  const keep = docOf({ id: 'k', title: 'Kept', content_blake3: null, localPdfBytes: new Uint8Array([1]) });
  const same = docOf({ id: 's', title: 'Same file', citekey: 'same', localPdfBytes: new Uint8Array([1]) });
  const other = docOf({ id: 'o', title: 'Other file', citekey: 'other', localPdfBytes: new Uint8Array([9, 9]) });
  const epub = docOf({ id: 'e', title: 'An EPUB', doc_kind: 'epub_reflow', epubChapters: [{} as never] });
  const lost = docOf({ id: 'l', title: 'Gone', citekey: 'gone', browserStoredPdf: true });
  const noFile = docOf({ id: 'v', title: 'Reference only', doc_kind: 'vanilla' });
  const getExtra = () => ({ highlights: [], boxAnnotations: [] }) as unknown as DocExtraUserMeta;
  const plan = planDuplicateMerge(keep, [same, other, epub, lost, noFile], getExtra);
  assert.deepEqual(plan.differentFileIds, ['o', 'e', 'l']);
  const added: { keep: string; name: string; bytes: number[]; title: string }[] = [];
  const r = await keepDifferentFiles(plan, [same, other, epub, lost, noFile], {
    bytesOf: async (d) => d.localPdfBytes ?? null,
    add: async (k, name, bytes, title) => (added.push({ keep: k.id, name, bytes: [...bytes], title }), true),
    fileNameOf: (d) => `${d.title}.pdf`,
  });
  assert.deepEqual(added, [{ keep: 'k', name: 'Other file.pdf', bytes: [9, 9], title: 'File of merged copy @other' }]);
  assert.equal(r.kept, 1);
  assert.deepEqual([...r.failedIds], ['e', 'l']);
  assert.match(r.reasons.join('; '), /"An EPUB" holds an EPUB.*the PDF of "Gone" could not be read/);
  // A refused store keeps that copy out of the merge too.
  const refused = await keepDifferentFiles(plan, [other], { bytesOf: async (d) => d.localPdfBytes ?? null, add: async () => false, fileNameOf: () => 'x.pdf' });
  assert.deepEqual([...refused.failedIds], ['o']);
});

test('files saved from the web wait for their record to have its file before they are named', () => {
  const pending = new Map<string, number>([['a', 0], ['b', 0], ['c', 0]]);
  const docs: Record<string, { hasFile: boolean }> = { a: { hasFile: true }, b: { hasFile: false } };
  const named: string[] = [];
  let r = pendingNameRound(pending, (id) => docs[id], (id) => (named.push(id), true), 3);
  assert.deepEqual(named, ['a']);
  assert.deepEqual(r, { named: 1, again: true });
  assert.deepEqual([...pending], [['b', 1], ['c', 1]], 'a record without its file yet, or not loaded yet, waits');
  docs.b = { hasFile: true };
  r = pendingNameRound(pending, (id) => docs[id], (id) => (named.push(id), true), 3);
  assert.deepEqual(named, ['a', 'b']);
  r = pendingNameRound(pending, (id) => docs[id], () => true, 3);
  assert.deepEqual(r, { named: 0, again: false }, 'given up after the last round');
  // The desktop emits the attachment event when a waiting PDF is attached on bind.
  const cmd = readFileSync(join(SRC, '..', 'src-tauri', 'src', 'cmd_connector.rs'), 'utf8');
  assert.match(cmd, /bind_with_events/);
  assert.match(cmd, /app\.emit\(ev\.name, ev\.payload\)/);
});

test('a selection that starts inside an earlier highlight keeps its own offsets', () => {
  // "Hello " | <mark>"bright"</mark> | " world": the mark's text node sits between the others.
  const nodes = [{ data: 'Hello ' }, { data: 'bright' }, { data: ' world' }];
  const range = { startContainer: nodes[1], startOffset: 2, endContainer: nodes[2], endOffset: 3, intersectsNode: (n: { data: string }) => n !== nodes[0] };
  const got = rangeTextOffsets(nodes, range);
  assert.deepEqual(got && [got.start, got.end, got.text.slice(got.start, got.end)], [8, 15, 'ight wo']);
  // A boundary on an element falls back to the text nodes the range touches.
  const el = {};
  const onElement = { startContainer: el, startOffset: 0, endContainer: nodes[1], endOffset: 6, intersectsNode: (n: { data: string }) => n === nodes[1] };
  const got2 = rangeTextOffsets(nodes, onElement);
  assert.deepEqual(got2 && [got2.start, got2.end], [6, 12]);
  assert.equal(rangeTextOffsets(nodes, { ...range, endContainer: nodes[1], endOffset: 2 }), null, 'an empty selection');
  // The viewer reads the selection before anything touches the marks.
  const viewer = readFileSync(join(SRC, 'attachment_viewer.ts'), 'utf8');
  const add = viewer.slice(viewer.indexOf("'#att-hl-add'"), viewer.indexOf("frame.addEventListener('load'"));
  assert.doesNotMatch(add, /clearMarks\(/);
  assert.match(add, /const sel = selectionOffsets\(doc\);/);
});
