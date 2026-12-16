import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SEED_DOCUMENTS } from '../../src/data.ts';
import { buildVaultGraphModel } from '../../src/knowledge_graph_model.ts';
import { renderObsidianMarkdownToHtml } from '../../src/knowledge_markdown.ts';
import { computeUnlinkedMentions } from '../../src/knowledge_mentions.ts';
import type { ObsidianVaultState, VaultNote } from '../../src/knowledge_types.ts';
import { notesLinkedTo } from '../../src/local_api_core.ts';
import { notePaperIndex, noteProse, wikiTargets } from '../../src/note_sources.ts';
import { buildWriterDocx } from '../../src/office_docx.ts';
import { createDefaultState } from '../../src/office_state.ts';
import type { TrackedChangeItem } from '../../src/office_types.ts';
import { renderRichScholarlyMarkdown } from '../../src/office_writer_core.ts';
import { followUntrackedEdit, recordLiveEdit, resolveLiveChange } from '../../src/office_writer_track.ts';
import { readZip } from '../../src/ooxml_zip.ts';
import { removeBulletFromCell, renameSuiteCitations } from '../../src/research_bus_core.ts';
import { officeLibraryKey } from '../../src/studio_vault_core.ts';
import { changeRange } from '../../src/writing_changes.ts';
import { changedParts, writingProposal } from '../../src/writing_versions.ts';

const libraryId = 'default';
const doc = { ...SEED_DOCUMENTS[0], id: 'primary', citekey: 'Original', title: 'Same title' };
const other = { ...doc, id: 'second', citekey: 'original' };
const updated = { ...doc, citekey: 'Expanded2025' };

test('a review preserves changes to unrelated Office fields and protects the current file’s sample labels', () => {
  const original = { libraryId, sampleContent: false, writer: { title: 'First', bodyMarkdown: 'Manuscript',
    trackedChanges: [], marginComments: [] }, calc: { cells: { A1: 3 } } };
  const latest = { ...original, sampleContent: true, writer: { ...original.writer, title: 'From another window' },
    calc: { cells: { A1: 9 } } };
  const base = JSON.stringify(original);
  const snapshot = JSON.stringify({ ...original, writer: { ...original.writer, bodyMarkdown: 'My revision' } });
  const changed = changedParts('office', base, snapshot);
  const copy = { libraryId, base, snapshot, kind: 'office' as const, changed };
  const proposal = writingProposal(copy, JSON.stringify(latest))!;
  assert.deepEqual(proposal.changes, [{ name: 'Manuscript', saved: 'Manuscript', proposed: 'My revision' }]);
  assert.deepEqual(proposal.file, { ...latest, writer: { ...latest.writer, bodyMarkdown: 'My revision' } });
  assert.equal(writingProposal(copy, JSON.stringify({ ...latest, libraryId: 'different' })), undefined);
});

test('Quick Word restores an unsaved title after reload without replacing newer paragraphs or adopting a foreign file', () => {
  const base = JSON.stringify({ libraryId, title: 'Before', blocks: [] });
  const snapshot = JSON.stringify({ libraryId, title: 'Revised', blocks: [] });
  const latest = { libraryId, title: 'Other title', blocks: [{ kind: 'paragraph', text: 'Later' }] };
  const changed = changedParts('word', snapshot, snapshot, changedParts('word', base, snapshot));
  const copy = { libraryId, base, snapshot, kind: 'word' as const, changed };
  assert.deepEqual(writingProposal(copy, JSON.stringify(latest))!.file, { ...latest, title: 'Revised' });
  assert.equal(writingProposal(copy, JSON.stringify({ ...latest, libraryId: 'different' })), undefined);
});

test('removing a captured passage cannot erase identical authored text or trim the editor’s whitespace', () => {
  const typed = '  Methods [@Original].  ';
  const spans = [{ start: 0, end: typed.length }];
  assert.equal(removeBulletFromCell(typed, typed, spans), typed);
  assert.equal(removeBulletFromCell(typed + '\n• ' + typed, typed, spans), typed);
});

function draft(previous: string, next: string) {
  const writer = createDefaultState([doc]).writer;
  Object.assign(writer, { bodyMarkdown: next, abstractText: '', citationStyle: 'ieee',
    baselineSnapshot: '', trackedChanges: [], marginComments: [] });
  recordLiveEdit(writer.trackedChanges, previous, next, 'Author', '2026-12-11', () => 'tc1');
  return writer;
}
function rename(writer: ReturnType<typeof draft>, from = doc.citekey, to = updated.citekey) {
  return renameSuiteCitations({ libraryId, writer }, officeLibraryKey(libraryId), libraryId, { from, to, docId: doc.id });
}

test('Writer, preview and DOCX track the last of two identical words across a key expansion and an ordinary edit', async () => {
  const start = 'Keep EVIDENCE here. [@Original] ends ';
  const writer = draft(start, start + 'EVIDENCE');
  const [change] = writer.trackedChanges;
  assert.equal(rename(writer), 1);
  const renamed = start.replace('Original', updated.citekey);
  assert.equal(change.offset, renamed.length);
  const line = '📖 ' + writer.bodyMarkdown;
  followUntrackedEdit(writer.trackedChanges, writer.bodyMarkdown, line);
  writer.bodyMarkdown = line;
  assert.equal(change.offset, line.lastIndexOf('EVIDENCE'));
  const preview = renderRichScholarlyMarkdown(line, 'ieee', [updated], writer.trackedChanges);
  assert.match(preview.bodyHtml, /Keep EVIDENCE here.*ends <span class="aos-ins"[^>]*>EVIDENCE<\/span>/s);
  const zip = await readZip(buildWriterDocx(writer, [updated]).bytes);
  const xml = new TextDecoder().decode(zip.get('word/document.xml'));
  assert.match(xml, /Keep EVIDENCE here.*ends .*<w:ins .*?EVIDENCE.*?<\/w:ins>/s);
  assert.equal(resolveLiveChange(writer.trackedChanges, change, 'reject', line), '📖 ' + renamed);
  assert.equal(change.status, 'rejected');
});

test('an entire pending citation follows both expansion and contraction, and rejecting a deletion restores its exact place', () => {
  const start = 'Earlier [@Original]. ';
  const writer = draft(start, start + 'Again [@Original] here.');
  assert.equal(rename(writer), 2);
  assert.equal(rename(writer, updated.citekey, 'A'), 2);
  const [insert] = writer.trackedChanges;
  assert.equal(insert.text, 'Again [@A] here.');
  assert.equal(resolveLiveChange(writer.trackedChanges, insert, 'reject', writer.bodyMarkdown), 'Earlier [@A]. ');
  const deleted = draft(start + 'Check claim.', start + 'Check.');
  assert.equal(rename(deleted), 1);
  assert.equal(resolveLiveChange(deleted.trackedChanges, deleted.trackedChanges[0], 'reject', deleted.bodyMarkdown),
    'Earlier [@Expanded2025]. Check claim.');
});

test('stale or crossing changes stay unresolved instead of deleting unrelated words or restoring at guessed offsets', () => {
  const same = 'Alert EVIDENCE again. Alert EVIDENCE again.';
  const pending = draft('Alert  again.', 'Alert EVIDENCE again.').trackedChanges[0];
  pending.offset = 999;
  for (const change of [pending, { ...pending, beforeContext: '', afterContext: '' },
    { ...pending, kind: 'delete' as const, text: 'extra', beforeContext: 'Alert ', afterContext: 'EVIDENCE' }]) {
    assert.equal(changeRange(change, same), undefined);
    assert.equal(resolveLiveChange([change], change, 'reject', same), same);
    assert.equal(change.status, 'pending');
  }
  const writer = draft('Key [@Orig].', 'Key [@Original].');
  assert.equal(rename(writer), 1);
  const [partial] = writer.trackedChanges;
  assert.equal(partial.unplaced, true);
  assert.equal(resolveLiveChange([partial], partial, 'reject', writer.bodyMarkdown), writer.bodyMarkdown);
  assert.equal(partial.status, 'pending');
});

test('manual changes use the selected position in a repeated sentence and rebase the next pending edit', () => {
  const writer = draft('Keep. Keep. ', 'Keep. Keep. Again.');
  const [later] = writer.trackedChanges;
  const manual: TrackedChangeItem = { ...later, id: 'manual', text: 'Keep. ', live: false, kind: 'delete', offset: 6 };
  const changes = [manual, later];
  const body = resolveLiveChange(changes, manual, 'accept', writer.bodyMarkdown);
  assert.equal(body, 'Keep. Again.');
  assert.equal(later.offset, 6);
  assert.equal(resolveLiveChange(changes, later, 'reject', body), 'Keep. ');
});

const note = (body: string, owner = libraryId): VaultNote => ({
  id: 'n1', title: 'Research note', folder: '', pinned: false, body, createdAt: '', updatedAt: '',
  citationLibraryId: owner, frontmatter: { citekey: doc.citekey, docId: doc.id, aliases: [], tags: [], status: 'literature' },
});
const render = (n: VaultNote, notes: VaultNote[] = [n], docs = [doc]) =>
  renderObsidianMarkdownToHtml(n.body, notes, docs, 0, n.citationLibraryId, { libraryId, note: n });

test('Notes and vault graph prefer an explicit primary id and never use an ambiguous key, a title or another library', () => {
  const owned = note('[[@Original#p=4|source]]');
  const foreign = { ...note(owned.body, 'elsewhere'), id: 'n2' };
  const index = notePaperIndex([doc, other], libraryId);
  assert.equal(index.resolve(owned, '@Original'), doc);
  assert.equal(index.resolve(foreign, '@Original'), undefined);
  assert.equal(index.resolve({}, '@Original'), undefined);
  assert.equal(index.resolve({}, '@Same title'), undefined);
  assert.equal(notePaperIndex([doc, { ...doc }], libraryId).resolve(owned), undefined);
  assert.equal(notePaperIndex([other], libraryId).resolve(owned, '@Original'), undefined);
  assert.equal(notePaperIndex([updated, other], libraryId).resolve(owned, '@Original'), updated);
  assert.match(render(owned, [owned], [doc, other]), /data-fks-open-doc="primary"/);
  assert.doesNotMatch(render(foreign), /data-fks-open-doc/);
  assert.doesNotMatch(render(owned, [owned], [other]), /data-fks-open-doc/);
  const obs = { activeNoteId: owned.id, graphShowPapers: true, graphHops: 'all', graphPositions: {}, notes: [owned, foreign] } as ObsidianVaultState;
  const graph = buildVaultGraphModel(obs, [doc, other], libraryId);
  assert.ok(graph.edges.length > 0);
  assert.ok(graph.edges.every((edge) => edge.source === 'note:n1' && edge.target === 'paper:primary'));
});

test('transclusions do not inherit the enclosing note’s library, and literal examples cannot create paper links', () => {
  const foreign = { ...note('Original [[@Original]] ^proof', 'elsewhere'), title: 'Foreign', id: 'foreign' };
  for (const ref of ['![[Foreign]]', '((proof))', '![[Foreign#^proof]]']) {
    const outer = note(ref);
    assert.doesNotMatch(render(outer, [outer, foreign]), /data-fks-open-doc/);
  }
  const examples = ['\\[[@Original]]', '`[[@Original]]`', '~~~', '[[@Original]]', '~~~', '    [[@Original]]'].join('\r\n');
  assert.equal(noteProse(examples).length, examples.length);
  assert.deepEqual(wikiTargets(examples), []);
  assert.deepEqual(wikiTargets(examples + '\n[[@Original|source]]'), ['@Original']);
  assert.doesNotMatch(render(note(examples)), /data-fks-open-doc/);
  for (const n of [foreign, note(examples)]) {
    assert.ok(!computeUnlinkedMentions(n, [n], [doc], libraryId).some((hit) => hit.kind === 'outgoing_paper'));
  }
});

test('library-linked Notes respect ownership, code, source passages and exact ids in local search', () => {
  const direct = { id: '1', title: 'Intro', markdown_cache: '[[@Original]]', source_library_id: libraryId,
    source_citekey: doc.citekey, doc_id: doc.id };
  const records = [direct, { ...direct, id: '2', source_library_id: 'foreign' },
    { ...direct, id: '3', doc_id: 'absent' },
    { id: '4', title: doc.citekey, markdown_cache: '`@Original` \\[[@Original]] a@Original' },
    { id: '5', title: 'Ambiguous', markdown_cache: '[@Original]' },
    { id: '6', title: 'Other', markdown_cache: 'Abstract [[@Original]]', source_kind: 'literature' as const }];
  assert.deepEqual(notesLinkedTo(records, doc, [doc, other], libraryId), [direct]);
  assert.deepEqual(notesLinkedTo(records, other, [doc, other], libraryId), []);
  assert.deepEqual(notesLinkedTo(records, doc, [doc], libraryId), [direct, records[4]]);
});
