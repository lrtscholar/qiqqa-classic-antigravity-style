import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOfficeDraft, draftEntries, draftSection } from '../../src/office_draft';
import { OFFICE_WRITERS } from '../../src/office_store_lock';
import { buildStudioBundle, isSyncableSuiteKey, OFFICE_DRAFT_FORMAT, validateStudioBundle } from '../../src/studio_vault_core';

async function draft(entries: Record<string, string>) {
  return { ...await buildStudioBundle(entries), format: OFFICE_DRAFT_FORMAT };
}

test('Word drafts require a checksum and cannot enter the full vault restore', async () => {
  const key = OFFICE_WRITERS.word.key;
  const raw = JSON.stringify({ title: 'Discussion', blocks: [{ kind: 'paragraph', text: 'Unpublished' }] });
  const file = await draft({ [key]: raw });
  assert.equal((await validateStudioBundle(file)).ok, false);
  assert.equal((await parseOfficeDraft(file))?.draft?.writer.key, key);
  assert.equal((await parseOfficeDraft(await buildStudioBundle({ [key]: raw })))?.draft?.writer.key, key);
  assert.equal(isSyncableSuiteKey('folio_office_previous/' + OFFICE_WRITERS.word.name), false);
  for (const invalid of [
    { ...file, sha256: undefined },
    { ...file, version: 3 },
    { ...file, entries: { [key]: raw + ' ' } },
    await draft({ [key]: raw, folio_clip_stack_v1: '{}' }),
    await draft({ [key]: '{}' }),
    await draft({ folio_clip_stack_v1: raw }),
    await draft({ [OFFICE_WRITERS.workbook.key]: raw }),
  ]) {
    const checked = await parseOfficeDraft(invalid);
    assert.ok(checked?.errors.length);
    assert.equal(checked.draft, undefined);
  }
  assert.equal(await parseOfficeDraft(await buildStudioBundle({ folio_clip_stack_v1: '{}' })), undefined);
});

test('the lab offers one tool by default and leaves independent Calc and analysis edits intact', async () => {
  const key = OFFICE_WRITERS.lab.key;
  const data = {
    version: 1, activeSubSuite: 'writer', writer: { bodyMarkdown: 'My version' },
    calc: { cells: { '1:1': '9' } }, slides: { slides: [] }, prismaStats: { title: 'Original' },
  };
  const saved = { ...data, calc: { cells: { '1:1': '12' } }, writer: { bodyMarkdown: 'Current' }, prismaStats: { title: 'Latest' } };
  const raw = JSON.stringify(saved);
  const parsed = await parseOfficeDraft(await draft({ [key]: JSON.stringify(data) }));
  assert.ok(parsed?.draft);
  const part = draftSection(parsed.draft, raw);
  assert.equal(part, 'writer');
  assert.equal(draftEntries(parsed.draft, raw, 'missing'), null);
  assert.equal(draftEntries(parsed.draft, 'broken', part), null);
  assert.deepEqual(JSON.parse(draftEntries(parsed.draft, raw, part)![key]), { ...saved, writer: data.writer });
  assert.deepEqual(JSON.parse(draftEntries(parsed.draft, raw, 'all')![key]), data);
});

test('a Sheet download retains text mode and cannot masquerade as a manuscript', async () => {
  const key = OFFICE_WRITERS.workbook.key;
  const entry = JSON.stringify({ title: 'Notes', sheets: [{ name: 'Evidence', rows: 1, cols: 1,
    cells: [{ row: 1, col: 1, input: '=9', display: '=9', literal: true }] }] });
  const result = await parseOfficeDraft(await draft({ [key]: entry }));
  assert.ok(result?.draft);
  assert.deepEqual(draftEntries(result.draft), { [key]: entry });
  assert.ok((await parseOfficeDraft(await draft({ [OFFICE_WRITERS.word.key]: entry })))?.errors.length);
});
