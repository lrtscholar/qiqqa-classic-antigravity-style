// Attachments, fix round 1: files follow an edit of their item's details (template-named files
// only, linked ones after a confirm), files saved from the web are named once their record has
// its file, and highlighting inside an earlier highlight keeps the selection's own text.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { AttachmentRecord } from '../../src/attachments_core';
import { defaultFileRenamePrefs, validateFileRenamePrefs } from '../../src/attachment_prefs';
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

test('the rename after an edit is wired into saving, start-up and Settings', () => {
  const actions = readFileSync(join(SRC, 'main_shell_actions.ts'), 'utf8');
  assert.match(actions, /if \(ok\) scheduleRenameAfterEdit\(doc\);/);
  const glue = readFileSync(join(SRC, 'main_attachments.ts'), 'utf8');
  assert.match(glue, /rememberRenameStems\(state\.docs\)/);
  const onEdit = readFileSync(join(SRC, 'file_rename_on_edit.ts'), 'utf8');
  assert.match(onEdit, /askConfirm\(\s*'Rename linked files on disk\?'/);
  assert.match(onEdit, /loadFileRenamePrefs\(\)\.renameOnEdit/);
  const settings = readFileSync(join(SRC, 'files_settings_ui.ts'), 'utf8');
  assert.match(settings, /id="fs-on-edit"/);
  assert.match(settings, /renameOnEdit: \(e\.target as HTMLInputElement\)\.checked/);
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
