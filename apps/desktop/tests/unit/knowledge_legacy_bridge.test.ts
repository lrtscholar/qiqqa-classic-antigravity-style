import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { SrsCardItem } from '../../src/bridge';
import { invalidateKnowledgeSuiteCache, loadSuiteState, saveSuiteState } from '../../src/knowledge_state';
import {
  BRAINSTORM_CANVAS_ID,
  addCardsToStudio,
  adoptLegacyBrainstorm,
  adoptLegacyCards,
  adoptLegacyNotes,
  appendToActiveVaultNote,
  loadBrainstormBoard,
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
    { id: 'n2', title: 'Empty', markdown_cache: '  ' },
  ]);
  assert.equal(n, 1);
  assert.equal(adoptLegacyNotes([{ id: 'n1', title: 'Methods log', markdown_cache: 'changed' }]), 0);
  const notes = loadSuiteState().obsidian.notes;
  assert.equal(notes.length, 1);
  assert.equal(notes[0].nativeId, 'n1');
});

test('quotes go into the open note, or a new note when none is open', () => {
  assert.equal(appendToActiveVaultNote('> “A quote”', 'Quotes'), 'Quotes');
  assert.equal(appendToActiveVaultNote('> “Another”', 'Quotes'), 'Quotes');
  const notes = loadSuiteState().obsidian.notes;
  assert.equal(notes.length, 1);
  assert.match(notes[0].body, /A quote[\s\S]*Another/);
});

test('split-pane notes save into the vault', () => {
  const saved = saveVaultNoteRecord({ id: '', title: 'Side notes', markdown: 'hello' });
  saveVaultNoteRecord({ id: saved.id, title: 'Side notes 2', markdown: 'hello again' });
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
