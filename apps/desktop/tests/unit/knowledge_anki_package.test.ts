import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ankiConnectPort,
  ankiHtmlToText,
  cardsToAnkiNotes,
  mergeAnkiNotes,
  noteInfosToPackageNotes,
  textToAnkiHtml,
} from '../../src/knowledge_anki_package';
import { emptyAnkiState } from '../../src/knowledge_seed';

test('Anki field HTML becomes plain text and back', () => {
  assert.equal(ankiHtmlToText('a<br>b&nbsp;&amp; <b>c</b><div>d</div>'), 'a\nb & c\nd');
  assert.equal(ankiHtmlToText('<img src="fig 1.png"> [sound:x.mp3] &#955;'), '[image: fig 1.png] [sound: x.mp3] λ');
  assert.equal(ankiHtmlToText(textToAnkiHtml('x < y & z\nnext')), 'x < y & z\nnext');
  assert.equal(textToAnkiHtml('<script>'), '&lt;script&gt;');
});

test('cards become notes; occlusion cards are counted, not exported', () => {
  const st = emptyAnkiState();
  st.cards = [
    { id: 'a', deck_id: 'Methods', card_kind: 'basic', source_label: '', front: 'Q', back: 'A\nB', stability: 0, difficulty: 5, reps: 0 },
    { id: 'b', card_kind: 'cloze', source_label: '', front: '{{c1::x}}', back: '', stability: 0, difficulty: 5, reps: 0 },
    { id: 'c', card_kind: 'image_occlusion', source_label: '', front: 'img', back: '', stability: 0, difficulty: 5, reps: 0 },
  ];
  st.cardMeta.a = { tags: ['two words'], flag: 'none', suspended: false, buriedUntilDay: null, createdAtMs: 0, ankiGuid: 'G-a' };
  const { notes, skippedOcclusion } = cardsToAnkiNotes(st.cards, st.cardMeta);
  assert.equal(skippedOcclusion, 1);
  assert.deepEqual(
    notes.map((n) => [n.guid, n.deck, n.cloze, n.back, n.tags]),
    [
      ['G-a', 'Methods', false, 'A<br>B', ['two_words']],
      ['b', 'Default', true, '', []],
    ]
  );
});

test('merging adds new notes and updates the card that came from the same note', () => {
  const st = emptyAnkiState();
  const first = mergeAnkiNotes(st, [
    { guid: 'g1', deck: 'Bio::Cells', cloze: true, front: '{{c1::ATP}}', back: '', tags: ['bio'], ankiNoteId: 7, modifiedS: 10 },
    { guid: 'g2', deck: '', cloze: false, front: 'Q', back: 'A', tags: [], extraFields: [['Source', 'Smith <i>2020</i>']] },
    { guid: 'g3', deck: '', cloze: false, front: '', back: '', tags: [] },
  ], 'deck.apkg', 1000);
  assert.deepEqual(first, { added: 2, updated: 0, unchanged: 0 });
  assert.ok(st.decks.includes('Bio::Cells'));
  const q = st.cards.find((c) => c.front === 'Q')!;
  assert.equal(q.back, 'A\n\nSource: Smith 2020');
  assert.equal(q.deck_id, 'Default');
  // Same note again, edited in Anki (matched by note id), plus an unchanged one.
  const again = mergeAnkiNotes(st, [
    { guid: '', deck: 'Bio::Cells', cloze: true, front: '{{c1::ATP}} synthase', back: '', tags: ['bio'], ankiNoteId: 7, modifiedS: 20 },
    { guid: 'g2', deck: '', cloze: false, front: 'Q', back: 'A', tags: [], extraFields: [['Source', 'Smith 2020']] },
  ], 'pull', 2000);
  assert.deepEqual(again, { added: 0, updated: 1, unchanged: 1 });
  const cl = st.cards.find((c) => c.card_kind === 'cloze')!;
  assert.equal(cl.front, '{{c1::ATP}} synthase');
  assert.equal(st.cardMeta[cl.id].ankiMod, 20);
  assert.equal(st.cards.length, 2);
});

test('AnkiConnect notesInfo maps Basic and Cloze fields', () => {
  const notes = noteInfosToPackageNotes(
    [
      { noteId: 1, modelName: 'Basic', tags: ['t'], fields: { Back: { value: 'B', order: 1 }, Front: { value: 'F', order: 0 } } },
      { noteId: 2, modelName: 'Cloze', tags: [], fields: { Text: { value: '{{c1::x}}', order: 0 }, 'Back Extra': { value: 'E', order: 1 } } },
    ],
    'Deck'
  );
  assert.deepEqual(notes.map((n) => [n.front, n.back, n.cloze, n.ankiNoteId]), [['F', 'B', false, 1], ['{{c1::x}}', 'E', true, 2]]);
});

test('AnkiConnect address must be this computer', () => {
  assert.equal(ankiConnectPort('http://127.0.0.1:8765'), 8765);
  assert.equal(ankiConnectPort('http://localhost:9000'), 9000);
  assert.equal(ankiConnectPort('http://example.com:8765'), null);
  assert.equal(ankiConnectPort(''), 8765);
});
