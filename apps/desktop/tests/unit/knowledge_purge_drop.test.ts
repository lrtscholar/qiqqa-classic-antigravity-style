import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDefaultState } from '../../src/knowledge_seed';
import { fnv1a36, purgeUntouchedSamples } from '../../src/knowledge_sample_purge';
import { canvasClipPaper, canvasNodesFromDrop } from '../../src/knowledge_canvas_drop';
import type { DocRecord } from '../../src/bridge';

test('a fresh profile has no notes, rows or cards', () => {
  const st = createDefaultState();
  assert.equal(st.obsidian.notes.length, 0);
  assert.equal(st.anki.cards.length, 0);
  assert.ok(st.notion.databases.every((d) => d.rows.length === 0));
  assert.equal(Object.keys(st.anki.reviewHistoryByDay).length, 0);
});

// One card exactly as releases up to v1.1 shipped it (test fixture only; it no longer ships).
const SAMPLE_CARD = {
  id: 'anki-seed-3',
  deck_id: 'Research::Methods & Econometrics',
  source_anchor_id: null,
  card_kind: 'basic' as const,
  source_label: 'Instrumental Variables',
  front: 'What are the two core structural assumptions required for a valid **Instrumental Variable** $Z_i$ identifying the Local Average Treatment Effect (LATE)?',
  back: '1. **Relevance + Monotonicity**: $\\mathrm{Cov}(Z_i, D_i) \\neq 0$ and $D_i(1) \\ge D_i(0)$ a.s.\n2. **Exclusion + Independence**: $(Y_i(d, z) = Y_i(d))$ and $Z_i \\perp\\!\\!\\!\\perp (Y_i(1), Y_i(0), D_i(1), D_i(0))$.',
  stability: 0,
  difficulty: 5.5,
  reps: 0,
  lapses: 0,
  state: 0,
  due_at_ms: 123,
};
const SAMPLE_META = { tags: ['iv', 'late', 'causal'], flag: 'none' as const, suspended: false, buriedUntilDay: null, createdAtMs: 1 };

function withSample() {
  const st = createDefaultState();
  st.samplesPurged = false;
  st.anki.cards.push({ ...SAMPLE_CARD });
  st.anki.cardMeta[SAMPLE_CARD.id] = { ...SAMPLE_META, tags: [...SAMPLE_META.tags] };
  return st;
}

test('a sample exactly as shipped is purged, once', () => {
  const st = withSample();
  assert.equal(purgeUntouchedSamples(st), 1);
  assert.equal(st.anki.cards.length, 0);
  assert.equal(st.samplesPurged, true);
  // Runs once: a later identical item is left alone.
  st.anki.cards.push({ ...SAMPLE_CARD });
  assert.equal(purgeUntouchedSamples(st), 0);
  assert.equal(st.anki.cards.length, 1);
});

test('any edit keeps a sample: back text, a tag, a review', () => {
  for (const edit of [
    (s: ReturnType<typeof withSample>) => (s.anki.cards[0].back += ' (my note)'),
    (s: ReturnType<typeof withSample>) => s.anki.cardMeta[SAMPLE_CARD.id].tags.push('exam'),
    (s: ReturnType<typeof withSample>) => (s.anki.cards[0].reps = 1),
  ]) {
    const st = withSample();
    edit(st);
    assert.equal(purgeUntouchedSamples(st), 0);
    assert.equal(st.anki.cards.length, 1);
  }
});

test('a note with a sample id that was saved since it was made is kept', () => {
  const st = createDefaultState();
  st.samplesPurged = false;
  st.obsidian.notes.push({ id: 'note-zettel-20a', title: 'x', folder: 'f', pinned: false, frontmatter: { tags: [], aliases: [], status: 'seedling', citekey: '' }, body: 'my own words', createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-02-01T00:00:00Z' });
  assert.equal(purgeUntouchedSamples(st), 0);
  assert.equal(st.obsidian.notes.length, 1);
  assert.equal(typeof fnv1a36('a'), 'string');
});

const doc = { id: 'd1', citekey: 'smith2020', title: 'A paper' } as unknown as DocRecord;

test('canvas drops: clips become quote cards linked to the paper', () => {
  const nodes = canvasNodesFromDrop(
    { clipsJson: JSON.stringify([{ text: 'line one\nline two', sourceLibraryId: 'a', sourceDocId: 'd1', citekey: doc.citekey, page: 4 }, { text: 'second', citekey: 'jones2019' }]) },
    [doc],
    [],
    100,
    50, 'a'
  );
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0].type, 'text');
  assert.match(nodes[0].text!, /^> line one\n> line two\n\n\[\[@smith2020#p4\]\] p\. 4/);
  assert.equal(nodes[0].docId, 'd1');
  assert.match(nodes[1].text!, /jones2019/);
  assert.equal(nodes[1].docId, undefined);
  assert.notDeepEqual([nodes[0].x, nodes[0].y], [nodes[1].x, nodes[1].y]);
});

test('canvas clips recheck library, unique ID and key after storage and never infer a legacy owner', () => {
  const original = { text: 'Evidence', sourceDocId: doc.id, sourceLibraryId: 'a', citekey: doc.citekey };
  const nodes = canvasNodesFromDrop({ clipsJson: JSON.stringify([
    original, { ...original, sourceLibraryId: 'b' }, { ...original, sourceLibraryId: undefined },
    { ...original, citekey: 'other' }, { ...original, citekey: '' },
  ]) }, [doc], [], 1, 1, 'a');
  assert.deepEqual(nodes.map((n) => n.docId), [doc.id, undefined, undefined, undefined, undefined]);
  assert.equal(nodes[1].sourceLibraryId, 'b');
  assert.doesNotMatch(nodes[1].text!, /\[\[@/);
  const stored = JSON.parse(JSON.stringify(nodes[0]));
  assert.equal(canvasClipPaper(stored, [doc], 'a'), doc);
  assert.equal(canvasClipPaper(stored, [doc], 'b'), undefined);
  assert.equal(canvasClipPaper({ ...stored, sourceLibraryId: undefined }, [doc], 'a'), undefined);
  const pdf = { ...doc, browserStoredPdf: true, browserPdfId: 'file-a' };
  const clipped = { ...stored, sourcePdfId: 'file-a', sourcePage: 1 };
  assert.equal(canvasClipPaper(clipped, [pdf], 'a'), pdf);
  assert.equal(canvasClipPaper(clipped, [{ ...pdf, browserPdfId: 'file-b' }], 'a'), undefined);
  assert.equal(canvasClipPaper({ ...clipped, sourcePdfId: '../invalid' }, [pdf], 'a'), undefined);
  const bad = canvasNodesFromDrop({ clipsJson: JSON.stringify([{ ...original, sourcePdfId: 3 }]) }, [doc], [], 1, 1, 'a');
  assert.equal(bad[0].docId, undefined);
  for (const docs of [[doc, doc], [doc, { ...doc, id: 'd2' }], [{ ...doc, citekey: 'new' }], [{ ...doc, id: 'other' }]]) {
    assert.equal(canvasClipPaper(stored, docs, 'a'), undefined);
  }
});

test('canvas drops: library rows, notes, links and text', () => {
  const papers = canvasNodesFromDrop({ docIdsJson: JSON.stringify(['d1', 'missing']) }, [doc], [], 0, 0);
  assert.equal(papers.length, 1);
  assert.equal(papers[0].type, 'link');
  assert.equal(papers[0].docId, 'd1');
  const now = '';
  const note = canvasNodesFromDrop({ noteId: 'n1' }, [], [{ id: 'n1', title: 'N', folder: '', pinned: false, frontmatter: { tags: [], aliases: [], status: 'seedling', citekey: '' }, body: '', createdAt: now, updatedAt: now }], 0, 0);
  assert.equal(note[0].type, 'file');
  assert.equal(canvasNodesFromDrop({ uriList: '# c\nhttps://example.org/a' }, [], [], 0, 0)[0].url, 'https://example.org/a');
  assert.equal(canvasNodesFromDrop({ text: 'an idea' }, [], [], 0, 0)[0].text, 'an idea');
  assert.equal(canvasNodesFromDrop({ clipsJson: 'not json' }, [], [], 0, 0).length, 0);
});
