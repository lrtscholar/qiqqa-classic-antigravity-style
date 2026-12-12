import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { SrsCardItem } from '../../src/bridge';
import type { VaultNote } from '../../src/knowledge_types';
import { upsertVaultNotes } from '../../src/knowledge_actions';
import { invalidateKnowledgeSuiteCache, loadSuiteState, saveSuiteState } from '../../src/knowledge_state';
import {
  BRAINSTORM_CANVAS_ID,
  addCardsToStudio,
  createResearchNote,
  adoptLegacyBrainstorm,
  adoptLegacyCards,
  adoptLegacyNotes,
  appendToActiveVaultNote,
  loadBrainstormBoard,
  pendingLegacyCardIds,
  saveBrainstormBoard,
  saveVaultNoteRecord,
  vaultNoteRecords,
} from '../../src/knowledge_legacy_bridge';
import { resetLocalStoreForTests } from '../../src/local_store';

class MemoryStorage {
  data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  clear() {
    this.data.clear();
  }
}

beforeEach(() => {
  resetLocalStoreForTests();
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  invalidateKnowledgeSuiteCache();
});

test('failed Zotero note conflict save preserves the local edit for a Keep retry', async (t) => {
  const note: VaultNote = {
    id: 'zotero-test-note',
    title: 'A linked note',
    folder: 'Zotero',
    pinned: false,
    frontmatter: { tags: [], aliases: [], status: 'seed', citekey: 'paper' },
    body: 'Locally edited body',
    createdAt: '2026-12-10',
    updatedAt: '2026-12-10',
    importHash: 'old-import',
  };
  assert.equal((await upsertVaultNotes([note])).saved, true);
  const incoming = { ...note, body: 'New Zotero body', importHash: 'new-import' };
  const fail = t.mock.method(localStorage, 'setItem', () => { throw new Error('storage is full'); });
  assert.equal((await upsertVaultNotes([incoming], undefined, { [note.id]: true })).saved, false);
  assert.equal(loadSuiteState().obsidian.notes.find((row) => row.id === note.id)?.body, note.body);

  fail.mock.restore();
  assert.equal((await upsertVaultNotes([incoming], undefined, { [note.id]: false })).saved, true);
  invalidateKnowledgeSuiteCache();
  const retained = loadSuiteState().obsidian.notes.find((row) => row.id === note.id);
  assert.equal(retained?.body, note.body);
  assert.equal(retained?.importHash, incoming.importHash);
});

const card = (id: string): SrsCardItem => ({
  id,
  deck_id: 'default',
  card_kind: 'basic',
  source_label: 'Desktop deck',
  front: `Q ${id}`,
  back: 'A',
  stability: 0,
  difficulty: 5,
  reps: 0,
});

test('desktop cards are adopted once; a card deleted later does not come back', () => {
  assert.equal(adoptLegacyCards([card('c1'), card('c2')]), 2);
  const st = loadSuiteState();
  assert.equal(st.anki.cards.find((c) => c.id === 'c1')?.deck_id, 'Default');
  st.anki.cards = st.anki.cards.filter((c) => c.id !== 'c1');
  saveSuiteState(st);
  invalidateKnowledgeSuiteCache();
  assert.equal(adoptLegacyCards([card('c1'), card('c2'), card('c3')]), 1);
  assert.deepEqual(loadSuiteState().anki.cards.map((c) => c.id).sort(), ['c2', 'c3']);
});

test('cards made elsewhere go straight into the studio with their tags', () => {
  assert.equal(addCardsToStudio([card('x')], ['smith2020']), 1);
  assert.equal(addCardsToStudio([card('x')]), 0);
  assert.deepEqual(loadSuiteState().anki.cardMeta.x.tags, ['smith2020']);
});

test('desktop notes are adopted once, empty ones skipped', () => {
  const n = adoptLegacyNotes([
    { id: 'n1', title: 'Methods log', markdown_cache: '# Methods log\nRan the pilot.' },
    { id: 'n2', title: '', markdown_cache: '  ' },
  ]);
  assert.equal(n, 1);
  assert.equal(adoptLegacyNotes([{ id: 'n1', title: 'Methods log', markdown_cache: 'changed' }]), 0);
  const notes = loadSuiteState().obsidian.notes;
  assert.equal(notes.length, 1);
  assert.equal(notes[0].nativeId, 'n1');
});

test('quotes go into the open note, or a new note when none is open', async () => {
  assert.equal(await appendToActiveVaultNote('> “A quote”', 'Quotes'), 'Quotes');
  assert.equal(await appendToActiveVaultNote('> “Another”', 'Quotes'), 'Quotes');
  const notes = loadSuiteState().obsidian.notes;
  assert.equal(notes.length, 1);
  assert.match(notes[0].body, /A quote[\s\S]*Another/);
});

test('split-pane notes save into the vault', async () => {
  const saved = await saveVaultNoteRecord({ id: '', title: 'Side notes', markdown: 'hello' });
  const base = { title: saved.title, markdown: saved.markdown_cache };
  await saveVaultNoteRecord({ id: saved.id, title: 'Side notes 2', markdown: 'hello again', base });
  assert.deepEqual(vaultNoteRecords(), [{ id: saved.id, title: 'Side notes 2', markdown_cache: 'hello again' }]);
});

test('the Brainstorm board is a vault canvas and keeps vault-only cards when moved', () => {
  saveBrainstormBoard(
    [{ id: 'a', type: 'text', x: 0, y: 0, width: 100, height: 50, text: 'Idea', kindTag: 'IDEA' }],
    []
  );
  const st = loadSuiteState();
  const board = st.obsidian.canvases.find((c) => c.id === BRAINSTORM_CANVAS_ID)!;
  board.nodes.push({ id: 'f', type: 'file', x: 5, y: 5, width: 100, height: 50, noteId: 'note-1', file: 'Lit note' });
  saveSuiteState(st);
  const loaded = loadBrainstormBoard();
  assert.equal(loaded.nodes.find((n) => n.id === 'f')?.text, '[[Lit note]]');
  saveBrainstormBoard(
    loaded.nodes.map((n) => (n.id === 'f' ? { ...n, x: 300 } : n)),
    [{ id: 'e', fromNode: 'a', toNode: 'f', label: 'supports' }]
  );
  const after = loadSuiteState().obsidian.canvases.find((c) => c.id === BRAINSTORM_CANVAS_ID)!;
  const f = after.nodes.find((n) => n.id === 'f')!;
  assert.equal(f.type, 'file');
  assert.equal(f.noteId, 'note-1');
  assert.equal(f.x, 300);
  assert.equal(after.nodes.find((n) => n.id === 'a')?.kindTag, 'IDEA');
});

test('an older desktop board is adopted once and never over a board the vault already has', () => {
  const nodes = [{ id: 'n', type: 'text' as const, x: 0, y: 0, width: 10, height: 10, text: 'Old', kindTag: 'IDEA' }];
  assert.equal(adoptLegacyBrainstorm('cv1', nodes, []), true);
  assert.equal(adoptLegacyBrainstorm('cv1', nodes, []), false);
  assert.equal(adoptLegacyBrainstorm('cv2', [{ ...nodes[0], id: 'm', text: 'Other' }], []), false);
  assert.deepEqual(loadBrainstormBoard().nodes.map((n) => n.text), ['Old']);
});

test('desktop cards keep suspension, last review, GUID, deck name and occlusion masks', () => {
  const rects = [
    { id: 'm1', x: 10, y: 10, w: 20, h: 20, label: 'Nucleus' },
    { id: 'm2', x: 50, y: 50, w: 20, h: 20, label: 'Ribosome' },
  ];
  adoptLegacyCards([
    {
      card: { ...card('s1'), deck_id: 'Biology' },
      rawDeckId: 'deck-uuid',
      suspended: true,
      lastReviewMs: 1234,
      ankiGuid: 'g-1',
    },
    {
      card: { ...card('o1'), card_kind: 'image_occlusion', deck_id: 'Biology' },
      rawDeckId: 'deck-uuid',
      occlusionRects: rects,
      activeMaskId: 'm2',
      occlusionImageDataUrl: 'data:image/png;base64,AAAA',
    },
  ]);
  const st = loadSuiteState();
  assert.equal(st.anki.cards.find((c) => c.id === 's1')?.deck_id, 'Biology');
  assert.ok(st.anki.decks.includes('Biology'));
  assert.equal(st.anki.cardMeta.s1.suspended, true);
  assert.equal(st.anki.cardMeta.s1.lastReviewMs, 1234);
  assert.equal(st.anki.cardMeta.s1.ankiGuid, 'g-1');
  assert.deepEqual(st.anki.cardMeta.o1.occlusionRects, rects);
  assert.equal(st.anki.cardMeta.o1.activeMaskId, 'm2');
  assert.equal(st.anki.cardMeta.o1.occlusionImageDataUrl, 'data:image/png;base64,AAAA');
});

test('cards are tracked by id, so cards the desktop gains later are still adopted', () => {
  adoptLegacyCards([card('a1')]);
  assert.deepEqual(pendingLegacyCardIds(['a1', 'a2']), ['a2']);
  assert.equal(adoptLegacyCards([card('a1'), card('a2')]), 1);
  assert.deepEqual(pendingLegacyCardIds(['a1', 'a2']), []);
});

test('a card an earlier build copied in gets its deck name and details filled in', () => {
  const st = loadSuiteState();
  st.anki.cards.push({ ...card('b1'), deck_id: 'deck-uuid' });
  st.anki.decks.push('deck-uuid');
  st.anki.cardMeta.b1 = {
    tags: ['bridge-sync'],
    flag: 'none',
    suspended: false,
    buriedUntilDay: null,
    createdAtMs: 1,
  };
  saveSuiteState(st);
  assert.equal(
    adoptLegacyCards([
      {
        card: { ...card('b1'), deck_id: 'Biology' },
        rawDeckId: 'deck-uuid',
        suspended: true,
        ankiGuid: 'g-b1',
      },
    ]),
    0
  );
  const after = loadSuiteState();
  assert.equal(after.anki.cards.filter((c) => c.id === 'b1').length, 1);
  assert.equal(after.anki.cards.find((c) => c.id === 'b1')?.deck_id, 'Biology');
  assert.ok(!after.anki.decks.includes('deck-uuid'));
  assert.deepEqual(after.anki.cardMeta.b1.tags, []);
  assert.equal(after.anki.cardMeta.b1.suspended, true);
  assert.equal(after.anki.cardMeta.b1.ankiGuid, 'g-b1');
});

test('Research Studio note and flashcard writes leave the shared cache unchanged on failure', () => {
  const st = loadSuiteState();
  assert.ok(createResearchNote('Existing', 'Earlier note'));
  const previous = st.obsidian;
  const deck = st.anki;
  const save = localStorage.setItem;
  try {
    localStorage.setItem = () => { throw new Error('Storage quota'); };
    assert.equal(createResearchNote('Other work', 'Not committed'), false);
    assert.throws(() => addCardsToStudio([card('research-failed')]), /could not be saved/);
    assert.equal(st.obsidian, previous);
    assert.equal(st.anki, deck);
  } finally {
    localStorage.setItem = save;
  }
  assert.ok(createResearchNote('New work', 'New material'));
  assert.notEqual(st.obsidian.activeNoteId, previous.activeNoteId);
  assert.deepEqual(st.obsidian.notes.slice(1), previous.notes);
  assert.equal(addCardsToStudio([card('research-failed')]), 1);
  assert.equal(addCardsToStudio([card('research-failed')]), 0);
});

test('split note compares the full title and body independently, including equal-length edits and deletion', () => {
  const note = saveVaultNoteRecord({ id: '', title: 'Title A', markdown: 'Value X' });
  const base = { title: note.title, markdown: note.markdown_cache };
  saveVaultNoteRecord({ id: note.id, title: 'Title B', markdown: 'Value X', base });
  const merged = saveVaultNoteRecord({ id: note.id, title: 'Title A', markdown: 'Value Y', base });
  assert.equal(merged.title, 'Title B');
  assert.equal(merged.markdown_cache, 'Value Y');
  assert.throws(() => saveVaultNoteRecord({ id: note.id, title: 'Title A', markdown: 'Value Z', base }), /changed/);
  assert.deepEqual(vaultNoteRecords(), [merged]);
  const st = loadSuiteState();
  st.obsidian.notes = [];
  assert.equal(saveSuiteState(st), true);
  assert.throws(() => saveVaultNoteRecord({ id: note.id, title: 'Title A', markdown: 'Value Z', base }), /removed/);
  assert.deepEqual(vaultNoteRecords(), []);
});

test('Brainstorm projects only changed nodes onto a fresh board and refuses incompatible moves', () => {
  const node = { id: 'first', type: 'text' as const, x: 12, y: 24, width: 100, height: 60, text: 'Cause', kindTag: 'IDEA' };
  saveBrainstormBoard([node], []);
  const first = loadBrainstormBoard();
  const second = { ...node, id: 'second', text: 'Effect' };
  saveBrainstormBoard([...first.nodes, second], [], first);
  saveBrainstormBoard([{ ...first.nodes[0], x: 34 }], [], first);
  const after = loadBrainstormBoard();
  assert.deepEqual(after.nodes.map((n) => n.id), ['first', 'second']);
  assert.equal(after.nodes[0].x, 34);
  assert.throws(() => saveBrainstormBoard([{ ...first.nodes[0], x: 56 }], [], first), /changed/);
  assert.deepEqual(loadBrainstormBoard(), after);
});
