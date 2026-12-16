import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import { buildVaultGraphModel } from '../../src/knowledge_graph_model';
import { graphLabels, graphPin, graphPositions, renderNoteGraph } from '../../src/knowledge_graph_view';
import { emptyObsidianState } from '../../src/knowledge_seed';
import type { ObsidianVaultState, VaultNote } from '../../src/knowledge_types';
import { notePaperIndex } from '../../src/note_sources';

const note = (id: string, title: string, body: string, tags: string[] = []): VaultNote => ({
  id, title, body, citationLibraryId: 'mine', createdAt: '', updatedAt: '', pinned: false, folder: '',
  frontmatter: { tags, aliases: [], citekey: '', status: 'seedling' },
});
const doc = (id: string, title: string, citekey: string) => ({ id, title, citekey }) as DocRecord;
function render(obs: ObsidianVaultState, docs: DocRecord[], libraryId = 'mine') {
  const graph = buildVaultGraphModel(obs, docs, libraryId);
  const ctx = { docs, libraryId, onOpenDoc: () => {}, onToast: () => {} };
  return String(renderNoteGraph(graph, obs, ctx, notePaperIndex(docs, libraryId)));
}

test('map and list use the same distinct links, exact IDs, escaped full titles and active note', () => {
  const title = 'Long note with untrusted <img src=x> & "quotes"';
  const a = note('a', title, '[[Beta]] then [[Beta]] again. [source](folio://doc/b%3A2?library=mine)', ['Field']);
  const b = note('b', 'Beta', 'See [[Long]]');
  const obs = { ...emptyObsidianState(), notes: [a, b], activeNoteId: 'a' };
  const docs = [doc('b:2', 'Source <study>', 'One'), doc('other', 'Also One', 'One')];
  const out = render(obs, docs);
  assert.match(out, /Active note · <b>Long note with untrusted &lt;img src=x&gt; &amp; &quot;quotes&quot;<\/b>/);
  assert.doesNotMatch(out, /<img|<study>|Double-click/);
  assert.match(out, /data-gnode-id="note:a"[^>]*tabindex="0"[^>]*aria-current="true"/);
  assert.equal(out.match(/data-from="note:a" data-to="note:b"/g)?.length, 1);
  assert.equal(out.match(/data-graph-open="note:b"/g)?.length, 1);
  assert.match(out, /data-to="paper:b:2" data-kind="cite"/);
  assert.match(out, /data-graph-open="paper:b:2" aria-label="Open paper Source &lt;study&gt; · @One"/);
  assert.match(out, /data-graph-open="tag:field" aria-label="Filter notes by #Field"/);
  const filtered = render({ ...obs, activeTagFilter: 'Field' }, docs);
  assert.equal(filtered.match(/aria-current="true"/g)?.length, 1);
  assert.match(filtered, /Filter notes by #Field · active filter/);
  assert.equal(out.match(/<line /g)?.length, 3);
  assert.match(out, /No links in this view[\s\S]*data-graph-open="paper:other"/);
  assert.doesNotMatch(render(obs, docs, 'elsewhere'), /data-kind="cite"|uses paper/);
  assert.doesNotMatch(render(obs, [...docs, docs[0]]), /paper:b:2/);
});

test('local, unlinked and empty views show only their graph endpoints and declare the paper and tag limits', () => {
  const a = note('a', 'Alpha', '[[Beta]]', ['one', 'two', 'three', 'four', 'five', 'six']);
  const b = note('b', 'Beta', '');
  const obs = { ...emptyObsidianState(), notes: [a, b], activeNoteId: 'a', graphHops: '1' as const };
  const docs = Array.from({ length: 27 }, (_, i) => doc(String(i), 'A paper', `key${i}`));
  const local = render(obs, docs);
  assert.match(local, /Up to 24 papers/);
  assert.match(local, /first five tags/);
  assert.doesNotMatch(local, /tag:six|paper:|uses paper/);
  const orphans = render({ ...obs, graphOrphansOnly: true }, docs);
  assert.match(orphans, /No unlinked notes/);
  assert.doesNotMatch(orphans, /data-graph-open|data-gnode-id/);
  assert.match(render(emptyObsidianState(), []), /Create a note/);
});

test('diagram positions round-trip in the saved coordinate system at different aspect ratios', () => {
  for (const size of [{ width: 288, height: 350 }, { width: 1030, height: 410 }]) {
    const saved = { x: 240, y: 348 };
    const nodes = Array.from({ length: 16 }, (_, i) => ({ ...saved, pinned: i === 7 }));
    const layout = graphPositions(nodes, size);
    assert.deepEqual(graphPositions(nodes, size), layout);
    const pin = graphPin(layout[7], size);
    assert.ok(Math.abs(pin.x - saved.x) < 0.001 && Math.abs(pin.y - saved.y) < 0.001);
    layout.forEach((p, i) => {
      assert.ok(p.x >= 16 && p.x <= size.width - 16 && p.y >= 16 && p.y <= size.height - 16);
      for (const q of layout.slice(0, i)) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= 28);
    });
  }
});

test('crowded captions make room for hit targets, hide only when needed and never collide', () => {
  const size = { width: 305, height: 285 };
  const nodes = graphPositions(Array.from({ length: 22 }, () => ({ x: 410, y: 250, pinned: false })), size)
    .map((p, i) => ({ ...p, width: i % 3 === 1 ? 96 : 148, height: 25 }));
  const labels = graphLabels(nodes, size);
  const occupied = nodes.map(p => ({ x: p.x - 14, y: p.y - 14, width: 28, height: 28 }));
  assert.ok(labels.some(Boolean));
  assert.ok(labels.some(p => !p));
  labels.forEach((p, i) => {
    if (!p) return;
    const { width, height } = nodes[i];
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + width <= size.width && p.y + height <= size.height);
    for (const r of occupied) {
      assert.ok(p.x >= r.x + r.width || p.x + width <= r.x || p.y >= r.y + r.height || p.y + height <= r.y);
    }
    occupied.push({ ...p, width, height });
  });
});
