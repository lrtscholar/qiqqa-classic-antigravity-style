import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_MANUSCRIPT_BODY, INITIAL_NOTE_MARKDOWN, SEED_SRS_CARDS } from '../../src/data.ts';
import { countOwnCards, countOwnWords } from '../../src/home_counts.ts';
import { dropSeededTodos, loadHomeHubState } from '../../src/qiqqa_start_hub_state.ts';

test('Home word count leaves out the untouched sample note and manuscript', () => {
  assert.equal(countOwnWords(INITIAL_NOTE_MARKDOWN, INITIAL_MANUSCRIPT_BODY), 0);
  assert.equal(countOwnWords('my own three words', INITIAL_MANUSCRIPT_BODY), 4);
  assert.equal(countOwnWords(INITIAL_NOTE_MARKDOWN, 'one two'), 2);
});

test('Home due-card count leaves out the bundled sample cards', () => {
  assert.equal(countOwnCards(SEED_SRS_CARDS), 0);
  assert.equal(countOwnCards([...SEED_SRS_CARDS, { source_label: 'smith2020 p.4' }, {}]), 2);
});

test('Home starts with no to-dos and no invented focus time', () => {
  const st = loadHomeHubState();
  assert.deepEqual(st.todos, []);
  assert.equal(st.focusMinutesLoggedToday, 0);
  assert.equal(st.focusSessionsCompleted, 0);
});

test('old sample to-dos are dropped, the user\'s own and edited ones stay', () => {
  const kept = dropSeededTodos([
    { id: 'td-1', text: 'Compare three-component memory equations & retention benchmarks in @ye2022stochastic' },
    { id: 'td-3', text: 'Draft Related Work section on local-first citation graphs (@woelfle2019local)' },
    { id: 'td-2', text: 'My own rewritten task' },
    { id: 'td-99', text: 'Read Barney 1991' },
  ]);
  assert.deepEqual(
    kept.map((t) => t.id),
    ['td-2', 'td-99']
  );
});

test('a Sample library chip appears only when a sample record is shown', async () => {
  const { sampleLibraryChip } = await import('../../src/sample_library.ts');
  const { SEED_DOCUMENTS } = await import('../../src/data.ts');
  assert.match(String(sampleLibraryChip([SEED_DOCUMENTS[0].id, 'mine'])), /Sample library/);
  assert.equal(String(sampleLibraryChip(['mine-1', 'mine-2'])), '');
});
