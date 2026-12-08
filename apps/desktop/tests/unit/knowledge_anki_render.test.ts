import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SrsCardItem } from '../../src/bridge';
import { cardBelongsToDeckFilter, computeDeckCounts, getAllDeckPaths } from '../../src/knowledge_anki_render';
import type { AnkiSuiteState } from '../../src/knowledge_types';

const card = (id: string, over: Partial<SrsCardItem> = {}): SrsCardItem =>
  ({ id, front: 'f', back: 'b', reps: 0, state: 0, due_at_ms: 0, ...over }) as SrsCardItem;

const suite = (cards: SrsCardItem[], decks: string[] = [], cardMeta = {}): AnkiSuiteState =>
  ({ decks, cards, cardMeta }) as unknown as AnkiSuiteState;

test('cardBelongsToDeckFilter matches ALL, exact decks and child decks', () => {
  const c = card('1', { deck_id: 'Methods::Stats' });
  assert.equal(cardBelongsToDeckFilter(c, 'ALL'), true);
  assert.equal(cardBelongsToDeckFilter(c, ''), true);
  assert.equal(cardBelongsToDeckFilter(c, 'Methods'), true);
  assert.equal(cardBelongsToDeckFilter(c, 'Methods::Stats'), true);
  assert.equal(cardBelongsToDeckFilter(c, 'Meth'), false);
  assert.equal(cardBelongsToDeckFilter(c, 'Theory'), false);
});

test('cardBelongsToDeckFilter puts cards without a deck in the default deck', () => {
  const c = card('1');
  assert.equal(cardBelongsToDeckFilter(c, 'Research'), true);
  assert.equal(cardBelongsToDeckFilter(c, 'Research::Core Claims'), true);
  assert.equal(cardBelongsToDeckFilter(c, 'Methods'), false);
});

test('getAllDeckPaths adds parent decks and card decks, sorted', () => {
  const s = suite([card('1', { deck_id: 'B::C::D' })], ['A']);
  assert.deepEqual(getAllDeckPaths(s), ['A', 'B', 'B::C', 'B::C::D']);
});

test('computeDeckCounts sorts cards into new, learning and due, skipping suspended and buried', () => {
  const past = Date.now() - 60_000;
  const future = Date.now() + 86_400_000;
  const s = suite(
    [
      card('new', { deck_id: 'D' }),
      card('learn', { deck_id: 'D', reps: 2, state: 1, due_at_ms: past }),
      card('learnLater', { deck_id: 'D', reps: 2, state: 3, due_at_ms: future }),
      card('due', { deck_id: 'D', reps: 5, state: 2, due_at_ms: past }),
      card('notDue', { deck_id: 'D', reps: 5, state: 2, due_at_ms: future }),
      card('suspended', { deck_id: 'D' }),
      card('buried', { deck_id: 'D' }),
      card('other', { deck_id: 'E' }),
    ],
    [],
    { suspended: { suspended: true }, buried: { buriedUntilDay: '9999-12-31' } }
  );
  assert.deepEqual(computeDeckCounts(s, 'D'), { newCnt: 1, learnCnt: 1, dueCnt: 1, total: 7 });
  assert.equal(computeDeckCounts(s, 'ALL').total, 8);
});
