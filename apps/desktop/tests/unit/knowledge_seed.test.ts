import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDefaultState } from '../../src/knowledge_seed';

test('sample knowledge state has unique ids and no dangling references', () => {
  const st = createDefaultState();
  const noteIds = st.obsidian.notes.map((n) => n.id);
  assert.equal(new Set(noteIds).size, noteIds.length, 'note ids are unique');
  assert.ok(noteIds.includes(st.obsidian.activeNoteId), 'the active note exists');

  const dbIds = st.notion.databases.map((d) => d.id);
  assert.equal(new Set(dbIds).size, dbIds.length, 'database ids are unique');
  for (const db of st.notion.databases) {
    const propIds = new Set(db.properties.map((p) => p.id));
    for (const row of db.rows) {
      for (const key of Object.keys(row.cells)) assert.ok(propIds.has(key), `${db.id} row ${row.id} uses known property ${key}`);
    }
  }

  const cardIds = st.anki.cards.map((c) => c.id);
  assert.equal(new Set(cardIds).size, cardIds.length, 'card ids are unique');
  for (const id of Object.keys(st.anki.cardMeta)) assert.ok(cardIds.includes(id), `card meta ${id} has a card`);
});

test('createDefaultState returns a fresh copy each time', () => {
  const a = createDefaultState();
  const b = createDefaultState();
  a.obsidian.notes.pop();
  assert.notEqual(a.obsidian.notes.length, b.obsidian.notes.length);
});
