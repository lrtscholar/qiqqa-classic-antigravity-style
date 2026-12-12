import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import { createOrUpdateLiteratureNoteForDoc } from '../../src/knowledge_actions';
import { renameSuiteCitations } from '../../src/research_bus_core';
import { renderObsidianMarkdownToHtml } from '../../src/knowledge_markdown';
import { addClipClozeCards, appendClipsToNotionRow, appendClipsToVault, listNotionRowTargets } from '../../src/knowledge_clip_targets';
import { mergeDisplayedEdit } from '../../src/knowledge_changes';
import { notesLinkedTo } from '../../src/local_api_core';
import { saveVaultNoteRecord, upsertVaultNotes, vaultNoteRecords } from '../../src/knowledge_productivity_suites';
import { buildLibraryNote } from '../../src/zotero_layout_core';
import { invalidateKnowledgeSuiteCache, loadSuiteState, persistSuiteView, saveSuiteState } from '../../src/knowledge_state';
import { KNOWLEDGE_KEY, knowledgeRevision } from '../../src/knowledge_store_lock';
import { resetLocalStoreForTests } from '../../src/local_store';
import type { PersistedKnowledgeSuitesState as Suite } from '../../src/knowledge_types';

const paper = { libraryId: 'default', docId: 'doc-fsrs', citekey: 'ye2022stochastic', title: 'First paper' };
const unknown = { docId: null, citekey: '', title: '' };
const clip = { ...paper, contentType: 'quote', text: 'A passage for review.', page: 2 };
const store = new Map<string, string>();
const read = (): Suite => JSON.parse(store.get(KNOWLEDGE_KEY)!);
const write = (suite: Suite) => store.set(KNOWLEDGE_KEY, JSON.stringify(suite));
const send = (text: string) => appendClipsToVault(text, [paper], 1, paper.libraryId);
let full = false;

beforeEach(() => {
  store.clear();
  full = false;
  resetLocalStoreForTests();
  invalidateKnowledgeSuiteCache();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new DOMException('No space', 'QuotaExceededError');
      store.set(k, v);
    },
  };
});

const doc = { id: paper.docId, title: paper.title, citekey: paper.citekey, reading_stage: 'Read' } as DocRecord;
const current = { libraryId: paper.libraryId, isCurrent: () => true };

test('Library child drafts are untouched by clipping or refreshing the generated literature note', async () => {
  const notes = ['child-a', 'child-b'].map((id) => {
    const note = buildLibraryNote(doc, paper.libraryId, id, new Date().toISOString());
    note.body += `My own analysis in ${id}.\n`;
    return note;
  });
  assert.equal((await upsertVaultNotes(notes, notes[0].id)).saved, true);
  const drafts = () => read().obsidian.notes.filter((n) => n.id.startsWith('child-'));
  const before = drafts();
  assert.equal(before.length, 2);
  assert.equal(await createOrUpdateLiteratureNoteForDoc(doc, [], { ...current, existingOnly: true }), null);
  await send('First passage');
  assert.deepEqual(drafts(), before);
  const literature = read().obsidian.notes.find((n) => n.citationSource === 'literature');
  assert.ok(literature);
  assert.match(literature.body, /First passage/);
  const result = await createOrUpdateLiteratureNoteForDoc(doc, [{ page: 2, text: 'Second passage' }], current);
  assert.equal(result?.noteId, literature.id);
  await send('Third passage');
  assert.deepEqual(drafts(), before);
  const updated = read().obsidian.notes.find((n) => n.id === literature.id)!;
  assert.match(updated.body, /First passage/);
  assert.match(updated.body, /Second passage/);
  assert.match(updated.body, /Third passage/);
  assert.equal(read().obsidian.notes.length, 3);
});

test('a literature refresh replaces only the recorded source, preserving the entire personal section', async () => {
  await send('Kept quote @ye2022stochastic');
  const latest = read();
  const note = latest.obsidian.notes[0];
  const before = note.body.indexOf('## Personal');
  assert.ok(before > 0);
  note.body += '\nMy own words [[@ye2022stochastic]]  \n\n';
  note.title = 'A personal title';
  note.frontmatter.aliases.push('My alias');
  const untouched = note.body.slice(before);
  write(latest);
  assert.equal((await createOrUpdateLiteratureNoteForDoc(doc, [{ page: 1, text: 'Highlight' }], current))?.needsReview, false);
  const changed = read().obsidian.notes[0];
  assert.match(changed.body, /Highlight/);
  assert.ok(changed.body.endsWith(untouched));
  const change = [{ docId: paper.docId, from: paper.citekey, to: 'next' }];
  const desired = read();
  const rename = (library: string) => renameSuiteCitations({ obsidian: desired.obsidian }, KNOWLEDGE_KEY, library, change);
  assert.equal(rename('B'), 0);
  assert.equal(rename('default'), 1);
  const renamed = desired.obsidian.notes[0];
  assert.equal(renamed.title, note.title);
  assert.deepEqual(renamed.frontmatter.aliases, note.frontmatter.aliases);
  assert.equal(renamed.frontmatter.citekey, 'next');
  assert.match(renamed.body, /\|@next\]\]/);
  assert.ok(renamed.body.endsWith(untouched));
});

test('manual and automatic literature updates fail closed for edited, legacy, ambiguous and foreign sections', async () => {
  await send('Kept passage');
  const edited = read();
  const entry = edited.obsidian.notes[0];
  entry.body = 'My text\n' + entry.body;
  for (const legacy of [false, true]) {
    if (legacy) delete entry.literatureSource;
    write(edited);
    for (const silent of [true, false]) {
      const result = await createOrUpdateLiteratureNoteForDoc(doc, [], { ...current, silent, existingOnly: true });
      assert.equal(result?.needsReview, true);
      const [reviewed] = read().obsidian.notes;
      // Studio stores the proposed prefix for explicit review, leaving the user's version intact.
      assert.match(reviewed.proposedSource ?? '', /Bibliographic Provenance/);
      assert.deepEqual({ ...reviewed, proposedSource: undefined, updatedAt: entry.updatedAt },
        { ...entry, proposedSource: undefined });
    }
  }
  assert.equal(await createOrUpdateLiteratureNoteForDoc(doc, [], { libraryId: 'B', existingOnly: true }), null);
  assert.equal(await createOrUpdateLiteratureNoteForDoc(doc, [], { ...current, isCurrent: () => false }), null);
  edited.obsidian.notes.push({ ...entry, id: 'ambiguous' });
  write(edited);
  assert.equal(await createOrUpdateLiteratureNoteForDoc(doc, [], current), null);
  assert.deepEqual(read().obsidian.notes, edited.obsidian.notes);
});

test('a captured key cannot route a snapshot from another library into a matching local document', async () => {
  const body = 'Literal [[@ye2022stochastic]]';
  await appendClipsToVault(body, [{ ...paper, libraryId: 'B' }], 1, 'default');
  const captured = read().obsidian.notes[0];
  const html = renderObsidianMarkdownToHtml(captured.body, [captured], [doc], 0, undefined, { note: captured, libraryId: 'default' });
  assert.doesNotMatch(html, /data-fks-open-doc|data-folio-prov/);
  await send('Current citation');
  const local = read().obsidian.notes[0];
  const records = vaultNoteRecords();
  assert.deepEqual(notesLinkedTo(records, doc, [doc], 'default').map((n) => n.id), [local.id]);
  assert.deepEqual(notesLinkedTo(records, doc, [doc], 'other'), []);
  assert.deepEqual(notesLinkedTo(records, { ...doc, id: 'new-owner' }, [{ ...doc, id: 'new-owner' }], 'default'), []);
  assert.deepEqual(notesLinkedTo(records, { ...doc, citekey: 'renamed' }, [{ ...doc, citekey: 'renamed' }], 'default').map((n) => n.id), [local.id]);
  assert.match(renderObsidianMarkdownToHtml(local.body, [local], [doc], 0, undefined, { note: local, libraryId: 'default' }), /data-fks-open-doc/);
  assert.doesNotMatch(renderObsidianMarkdownToHtml(local.body, [local], [doc], 0, undefined, { note: local, libraryId: 'B' }), /data-fks-open-doc/);
});

test('clipboard transfers read fresh bytes and preserve peer data, whitespace and unknown extensions', async () => {
  await send('Initial excerpt');
  const stale = loadSuiteState();
  const latest = read();
  const prefix = latest.obsidian.notes[0].body + '\nWritten after the excerpt.  \n\n';
  latest.obsidian.notes[0].body = prefix;
  write({ ...latest, extra: { data: 'opaque metadata' } } as Suite);
  assert.equal((await send('Next excerpt'))?.created, false);
  assert.equal(read().obsidian.notes[0].body.startsWith(prefix), true);
  assert.deepEqual((read() as Suite & { extra: unknown }).extra, { data: 'opaque metadata' });
  assert.equal(saveSuiteState(stale), false);
  assert.match(read().obsidian.notes[0].body, /Next excerpt/);
  assert.notEqual(stale.knowledgeRevision, knowledgeRevision());
});

test('an old editor can pin a note but cannot replace or delete another window’s paragraph', async () => {
  await send('First paragraph');
  const stale = loadSuiteState();
  await send('More text');
  stale.obsidian.notes[0].pinned = true;
  assert.equal(await persistSuiteView(stale), true);
  assert.match(read().obsidian.notes[0].body, /More text/);
  assert.equal(read().obsidian.notes[0].pinned, true);
  stale.obsidian.notes[0].body = 'Older copy';
  assert.equal(await persistSuiteView(stale), false);
  stale.obsidian.notes.length = 0;
  assert.equal(await persistSuiteView(stale), false);
  assert.match(read().obsidian.notes[0].body, /More text/);
});

test('one verified source can repeat but an unattributed selection never receives that source', async () => {
  await appendClipsToVault('Two excerpts', [paper, paper], 2, 'default');
  const original = read().obsidian.notes[0];
  assert.equal(original.citationSource, 'literature');
  assert.match(original.body, /\(2\)/);
  await appendClipsToVault('Text and unowned observation', [paper, unknown], 2, 'default');
  const [collection, saved] = read().obsidian.notes;
  assert.equal(collection.citationSource, 'snapshot');
  assert.equal(collection.citationLibraryId, undefined);
  assert.equal(collection.frontmatter.docId, undefined);
  assert.deepEqual(saved, original);
  assert.equal((await addClipClozeCards([clip, { ...clip, ...unknown }]))?.deck, 'Clipboard::Mixed');
  assert.equal(read().anki.cards[0].source_anchor_id, null);
  assert.equal(read().anki.cards[1].source_anchor_id, 'doc-fsrs#page=2');
});

test('memo and card inserts preserve peer writing and refuse a removed or ambiguous target', async () => {
  const db = listNotionRowTargets()[0].dbId;
  await appendClipsToNotionRow(db, null, 'First excerpt', 'Initial row');
  const peer = read();
  const row = peer.notion.databases[0].rows[0];
  row.notesMd += '\nA new memo with trailing spaces  \n';
  row.cells.title = 'Changed title';
  write(peer);
  assert.equal(listNotionRowTargets()[0].rows[0].title, 'Changed title');
  assert.equal(await appendClipsToNotionRow(db, row.id, 'Next excerpt', ''), 'Changed title');
  await addClipClozeCards([clip]);
  assert.ok(read().notion.databases[0].rows[0].notesMd.startsWith(row.notesMd));
  const changed = read();
  changed.notion.databases[0].rows = [];
  write(changed);
  assert.equal(await appendClipsToNotionRow(db, row.id, 'Removed', ''), null);
  changed.notion.databases[0].rows = [row, row];
  write(changed);
  assert.equal(await appendClipsToNotionRow(db, row.id, 'Ambiguous', ''), null);
  assert.deepEqual(read(), changed);
});

test('quota refusal and unreadable collections cannot publish a partial export or poison the next save', async () => {
  await send('Still here');
  const cached = loadSuiteState();
  const before = read();
  full = true;
  assert.equal(await send('Rejected note'), null);
  assert.equal(await addClipClozeCards([clip]), null);
  assert.equal(await appendClipsToNotionRow(before.notion.databases[0].id, null, 'Rejected row', 'A row'), null);
  assert.equal(loadSuiteState(), cached);
  assert.equal(JSON.stringify(loadSuiteState()), JSON.stringify(before));
  assert.deepEqual(read(), before);
  full = false;
  await send('Accepted on retry');
  const next = read();
  assert.doesNotMatch(next.obsidian.notes[0].body, /Rejected/);
  assert.equal(next.anki.cards.length, 0);
  assert.equal(next.notion.databases[0].rows.length, 0);
  for (const raw of ['{', '{"obsidian":{"notes":"bad"}}', '{"notion":{"databases":[{"rows":null}]}}', '{"anki":{"cards":{}}}']) {
    store.set(KNOWLEDGE_KEY, raw);
    assert.equal(await send('Do not overwrite'), null);
    assert.equal(store.get(KNOWLEDGE_KEY), raw);
  }
});

test('Split saves and recovered excerpts never bind a foreign captured key to a local record', async () => {
  const text = 'From a foreign capture [[@ye2022stochastic]]';
  await appendClipsToVault(text, [{ ...paper, libraryId: 'B' }], 1, 'default');
  const [base] = vaultNoteRecords();
  const saved = await saveVaultNoteRecord({
    id: base.id, title: 'Changed title', markdown: base.markdown_cache + ' private writing',
    base: { title: base.title, markdown: base.markdown_cache }, displayed: base,
  });
  assert.deepEqual(saved, vaultNoteRecords()[0]);
  assert.deepEqual(notesLinkedTo([saved], doc, [doc], 'default'), []);
  const copy = await saveVaultNoteRecord({ id: '', title: 'My copy', markdown: text, unlinkedCopy: true });
  assert.deepEqual(notesLinkedTo([copy], doc, [doc], 'default'), []);
  assert.deepEqual(notesLinkedTo(vaultNoteRecords(), doc, [doc], 'default'), []);
  assert.deepEqual(read().obsidian.notes[0].capturedPapers, []);
});

test('split-pane compare uses exact text, merges independent titles and refuses removed notes', async () => {
  await send('Initial passage');
  const { id, title, body } = read().obsidian.notes[0];
  const base = { title, markdown: body };
  await send('Peer addition');
  await assert.rejects(saveVaultNoteRecord({ id, title, markdown: body + 'My draft', base }), /changed/);
  const result = await saveVaultNoteRecord({ id, title: 'Renamed', markdown: body, base });
  assert.equal(result.title, 'Renamed');
  assert.deepEqual(result, vaultNoteRecords()[0]);
  assert.equal(result.source_library_id, 'default');
  assert.equal(result.doc_id, 'doc-fsrs');
  assert.match(result.markdown_cache, /Peer addition/);
  const removed = read();
  removed.obsidian.notes = [];
  write(removed);
  await assert.rejects(saveVaultNoteRecord({ id, title, markdown: body, base }), /removed/);
  assert.equal(read().obsidian.notes.length, 0);
});

test('concurrent changes merge by stable id and refuse duplicate ids or incompatible reordering', () => {
  const rows = (...ids: string[]) => ids.map((id) => ({ id }));
  const old = rows('a', 'b', 'c');
  assert.deepEqual(mergeDisplayedEdit(old, rows('a', 'new', 'b', 'c'), rows('peer', 'a', 'b', 'c')),
    rows('peer', 'a', 'new', 'b', 'c'));
  assert.equal(mergeDisplayedEdit(old, rows('b', 'a', 'c'), rows('a', 'c', 'b')), null);
  assert.equal(mergeDisplayedEdit(old, rows('b', 'a', 'c'), rows('a', 'b', 'b')), null);
});
