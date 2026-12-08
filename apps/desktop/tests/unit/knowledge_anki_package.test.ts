import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ankiConnectPort,
  ANKICONNECT_ACTIONS,
  ankiNoteMissing,
  describePush,
  pushPlanToAnki,
  describeMerge,
  markExported,
  markSent,
  planAnkiSend,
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
  assert.deepEqual(first, { added: 2, updated: 0, unchanged: 0, conflicts: 0, conflictCards: [] });
  assert.ok(st.decks.includes('Bio::Cells'));
  const q = st.cards.find((c) => c.front === 'Q')!;
  assert.equal(q.back, 'A');
  assert.deepEqual(st.cardMeta[q.id].ankiExtraFields, [['Source', 'Smith <i>2020</i>']]);
  assert.equal(q.deck_id, 'Default');
  // Same note again, edited in Anki (matched by note id), plus an unchanged one.
  const again = mergeAnkiNotes(st, [
    { guid: '', deck: 'Bio::Cells', cloze: true, front: '{{c1::ATP}} synthase', back: '', tags: ['bio'], ankiNoteId: 7, modifiedS: 20 },
    { guid: 'g2', deck: '', cloze: false, front: 'Q', back: 'A', tags: [], extraFields: [['Source', 'Smith 2020']] },
  ], 'pull', 2000);
  assert.deepEqual(again, { added: 0, updated: 1, unchanged: 1, conflicts: 0, conflictCards: [] });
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

test('a pull and send round trip keeps Anki HTML, images and extra fields, and sends nothing unchanged', () => {
  const st = emptyAnkiState();
  const info = {
    noteId: 42,
    modelName: 'Basic (with source)',
    tags: [],
    mod: 100,
    fields: {
      Front: { value: '<b>Cell</b> diagram <img src="cell.png">', order: 0 },
      Back: { value: 'Mitochondria<br>make ATP', order: 1 },
      Source: { value: 'Alberts p. 12', order: 2 },
    },
  };
  mergeAnkiNotes(st, noteInfosToPackageNotes([info], 'Bio'), 'pull', 1);
  const card = st.cards[0];
  assert.equal(card.back, 'Mitochondria\nmake ATP');
  // Unchanged since the pull: nothing to send.
  let plan = planAnkiSend(st.cards, st.cardMeta);
  assert.equal(plan.update.length + plan.add.length, 0);
  assert.equal(plan.unchanged, 1);
  // Pulling the same note again does not grow the back with the extra field.
  mergeAnkiNotes(st, noteInfosToPackageNotes([info], 'Bio'), 'pull', 2);
  assert.equal(st.cards[0].back, 'Mitochondria\nmake ATP');
  // Edit only the back: the front goes back as Anki's own HTML (image kept), only two fields sent.
  card.back = 'Mitochondria make ATP by oxidative phosphorylation';
  plan = planAnkiSend(st.cards, st.cardMeta);
  assert.equal(plan.update.length, 1);
  assert.deepEqual(plan.update[0].fields, {
    Front: '<b>Cell</b> diagram <img src="cell.png">',
    Back: 'Mitochondria make ATP by oxidative phosphorylation',
  });
  markSent(st.cardMeta[card.id], card, 42, plan.update[0].fields);
  assert.equal(planAnkiSend(st.cards, st.cardMeta).unchanged, 1);
});

test('a card edited both here and in Anki keeps the Folio version on pull', () => {
  const st = emptyAnkiState();
  const note = (back: string, mod: number) =>
    noteInfosToPackageNotes([{ noteId: 7, modelName: 'Basic', tags: [], mod, fields: { Front: { value: 'Q', order: 0 }, Back: { value: back, order: 1 } } }], 'D');
  mergeAnkiNotes(st, note('A', 1), 'pull', 1);
  st.cards[0].back = 'A, edited in Folio';
  const r = mergeAnkiNotes(st, note('A, edited in Anki', 2), 'pull', 2);
  assert.equal(r.conflicts, 1);
  assert.equal(st.cards[0].back, 'A, edited in Folio');
});

test('occlusion snapshots are capped at 1600px on the long side', async () => {
  const { snapshotSize } = await import('../../src/snapshot_size');
  assert.deepEqual(snapshotSize(1000, 1300), { width: 1000, height: 1300 });
  assert.deepEqual(snapshotSize(1958, 2534), { width: 1236, height: 1600 });
});

test('a card exported to .apkg and edited here is not overwritten by re-importing that deck', () => {
  const anki = emptyAnkiState();
  anki.cards.push({
    id: 'x1',
    deck_id: 'Default',
    card_kind: 'basic',
    source_label: 'Folio',
    front: 'Old question',
    back: 'Answer',
    stability: 0,
    difficulty: 5,
    reps: 0,
    lapses: 0,
    state: 0,
    due_at_ms: 0,
  });
  anki.cardMeta.x1 = {
    tags: [],
    flag: 'none',
    suspended: false,
    buriedUntilDay: null,
    createdAtMs: 0,
  };
  const { notes } = cardsToAnkiNotes(anki.cards, anki.cardMeta);
  markExported(anki.cardMeta.x1, anki.cards[0], notes[0]);
  anki.cards[0].front = 'New question';
  const res = mergeAnkiNotes(anki, notes, 'deck.apkg');
  assert.equal(res.conflicts, 1);
  assert.equal(anki.cards[0].front, 'New question');
  assert.match(describeMerge(res, 'Imported deck.apkg'), /"New question"/);
  // An edit made only in Anki is taken.
  const fresh = emptyAnkiState();
  fresh.cards.push({ ...anki.cards[0], front: 'Old question' });
  fresh.cardMeta.x1 = {
    tags: [],
    flag: 'none',
    suspended: false,
    buriedUntilDay: null,
    createdAtMs: 0,
  };
  markExported(fresh.cardMeta.x1, fresh.cards[0], notes[0]);
  const edited = [{ ...notes[0], back: 'Better answer' }];
  assert.equal(mergeAnkiNotes(fresh, edited, 'deck.apkg').updated, 1);
  assert.equal(fresh.cards[0].back, 'Better answer');
});

test('a linked card with no record of its last sync that differs is kept and named as a conflict', () => {
  const anki = emptyAnkiState();
  anki.cards.push({
    id: 'y1',
    deck_id: 'Default',
    card_kind: 'basic',
    source_label: 'Folio',
    front: 'Mine',
    back: 'A',
    stability: 0,
    difficulty: 5,
    reps: 0,
    lapses: 0,
    state: 0,
    due_at_ms: 0,
  });
  anki.cardMeta.y1 = {
    tags: [],
    flag: 'none',
    suspended: false,
    buriedUntilDay: null,
    createdAtMs: 0,
    ankiGuid: 'g-y1',
  };
  const res = mergeAnkiNotes(
    anki,
    [
      {
        guid: 'g-y1',
        deck: 'Default',
        cloze: false,
        front: 'Theirs',
        back: 'A',
        tags: [],
      },
    ],
    'x'
  );
  assert.equal(res.conflicts, 1);
  assert.deepEqual(res.conflictCards, ['Mine']);
  assert.equal(anki.cards[0].front, 'Mine');
});

test('a tag change alone is sent to Anki', () => {
  const anki = emptyAnkiState();
  anki.cards.push({
    id: 't1',
    deck_id: 'Default',
    card_kind: 'basic',
    source_label: 'Folio',
    front: 'Q',
    back: 'A',
    stability: 0,
    difficulty: 5,
    reps: 0,
    lapses: 0,
    state: 0,
    due_at_ms: 0,
  });
  anki.cardMeta.t1 = {
    tags: ['old'],
    flag: 'none',
    suspended: false,
    buriedUntilDay: null,
    createdAtMs: 0,
  };
  const first = planAnkiSend(anki.cards, anki.cardMeta);
  markSent(anki.cardMeta.t1, anki.cards[0], 99, first.add[0].fields);
  assert.equal(planAnkiSend(anki.cards, anki.cardMeta).unchanged, 1);
  anki.cardMeta.t1.tags = ['old', 'new tag'];
  const plan = planAnkiSend(anki.cards, anki.cardMeta);
  assert.equal(plan.update.length, 1);
  assert.deepEqual(plan.update[0].note.tags, ['old', 'new_tag']);
});

test('only a note Anki no longer has is re-added after a failed update', () => {
  assert.equal(ankiNoteMissing([{}]), true);
  assert.equal(ankiNoteMissing([]), true);
  assert.equal(ankiNoteMissing([null]), true);
  assert.equal(ankiNoteMissing([{ noteId: 42, fields: {} }]), false);
});

function linkedCard(id: string, front: string) {
  const anki = emptyAnkiState();
  anki.cards.push({ id, deck_id: 'Default', card_kind: 'basic', source_label: 'Folio', front, back: 'A', stability: 0, difficulty: 5, reps: 0, lapses: 0, state: 0, due_at_ms: 0 });
  anki.cardMeta[id] = { tags: [], flag: 'none', suspended: false, buriedUntilDay: null, createdAtMs: 0 };
  const first = planAnkiSend(anki.cards, anki.cardMeta);
  markSent(anki.cardMeta[id], anki.cards[0], 500, first.add[0].fields);
  anki.cards[0].front = `${front} (edited)`;
  return anki;
}

function fakeAnki(handlers: Record<string, (params: Record<string, unknown> | undefined) => unknown>) {
  const calls: string[] = [];
  const call = async <T,>(action: string, params?: Record<string, unknown>): Promise<T> => {
    calls.push(action);
    const h = handlers[action];
    if (!h) throw new Error(`unexpected ${action}`);
    return h(params) as T;
  };
  return { calls, call };
}

test('push: a changed linked card is updated in place, fields and tags', async () => {
  const anki = linkedCard('p1', 'Q');
  const plan = planAnkiSend(anki.cards, anki.cardMeta);
  const { calls, call } = fakeAnki({ updateNoteFields: () => null, updateNoteTags: () => null });
  const res = await pushPlanToAnki(plan, call, (id) => anki.cardMeta[id]);
  assert.equal(res.updated, 1);
  assert.deepEqual(calls, ['updateNoteFields', 'updateNoteTags']);
  assert.equal(planAnkiSend(anki.cards, anki.cardMeta).unchanged, 1);
});

test('push: a note Anki deleted is added again; a refused update keeps its link', async () => {
  const gone = linkedCard('p2', 'Gone');
  const fake = fakeAnki({
    updateNoteFields: () => {
      throw new Error('note was not found');
    },
    notesInfo: () => [{}],
    createDeck: () => 1,
    addNotes: () => [777],
  });
  const res = await pushPlanToAnki(planAnkiSend(gone.cards, gone.cardMeta), fake.call, (id) => gone.cardMeta[id]);
  assert.equal(res.readded, 1);
  assert.equal(gone.cardMeta.p2.ankiNoteId, 777);

  const busy = linkedCard('p3', 'Busy');
  const fake2 = fakeAnki({
    updateNoteFields: () => {
      throw new Error('note is open in the browser');
    },
    notesInfo: () => [{ noteId: 500, fields: {} }],
  });
  const res2 = await pushPlanToAnki(planAnkiSend(busy.cards, busy.cardMeta), fake2.call, (id) => busy.cardMeta[id]);
  assert.equal(res2.readded + res2.added, 0);
  assert.equal(res2.failed.length, 1);
  assert.equal(busy.cardMeta.p3.ankiNoteId, 500);
  assert.ok(!fake2.calls.includes('addNotes'));
});

test('push: a failed note check or a failed tag update is reported and the rest still go', async () => {
  const anki = linkedCard('p4', 'Check');
  anki.cards.push({ id: 'new1', deck_id: 'Default', card_kind: 'basic', source_label: 'Folio', front: 'New', back: 'B', stability: 0, difficulty: 5, reps: 0, lapses: 0, state: 0, due_at_ms: 0 });
  const plan = planAnkiSend(anki.cards, anki.cardMeta);
  const fake = fakeAnki({
    updateNoteFields: () => {
      throw new Error('busy');
    },
    notesInfo: () => {
      throw new Error('timeout');
    },
    createDeck: () => 1,
    addNotes: () => [901],
  });
  const res = await pushPlanToAnki(plan, fake.call, (id) => (anki.cardMeta[id] ??= { tags: [], flag: 'none', suspended: false, buriedUntilDay: null, createdAtMs: 0 }));
  assert.equal(res.failed.length, 1);
  assert.equal(res.added, 1);

  const tags = linkedCard('p5', 'Tags');
  const tplan = planAnkiSend(tags.cards, tags.cardMeta);
  const fake2 = fakeAnki({
    updateNoteFields: () => null,
    updateNoteTags: () => {
      throw new Error('no such action');
    },
  });
  const tres = await pushPlanToAnki(tplan, fake2.call, (id) => tags.cardMeta[id]);
  assert.equal(tres.updated, 1);
  assert.equal(tres.tagsNotUpdated.length, 1);
  assert.match(describePush(tres, tplan), /tags were not/);
  assert.equal(planAnkiSend(tags.cards, tags.cardMeta).update.length, 1);
});

test('the browser build and the desktop proxy allow the same AnkiConnect actions', async () => {
  const { readFileSync } = await import('node:fs');
  const rust = readFileSync(new URL('../../src-tauri/src/cmd_srs.rs', import.meta.url), 'utf8');
  const block = rust.match(/const ANKICONNECT_ACTIONS: &\[&str\] = &\[([\s\S]*?)\];/)?.[1] ?? '';
  const actions = [...block.matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...actions].sort(), [...ANKICONNECT_ACTIONS].sort());
});
