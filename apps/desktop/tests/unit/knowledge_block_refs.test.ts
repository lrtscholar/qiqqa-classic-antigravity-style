import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blockCandidates, ensureBlockId, findBlock, listAnchoredBlocks, notesReferencingBlocksOf, stripBlockAnchor } from '../../src/knowledge_block_refs';
import { renderObsidianMarkdownToHtml } from '../../src/knowledge_markdown';
import type { VaultNote } from '../../src/knowledge_types';

const note = (id: string, title: string, body: string): VaultNote => ({
  id, title, body, folder: 'f', pinned: false, createdAt: '', updatedAt: '',
  frontmatter: { tags: [], aliases: [], status: 'seedling', citekey: '' },
});

test('anchors are parsed, created once and found across the vault', () => {
  assert.deepEqual(stripBlockAnchor('A claim ^abc123'), { text: 'A claim', id: 'abc123' });
  assert.deepEqual(stripBlockAnchor('No anchor here^x'), { text: 'No anchor here^x' });
  const a = note('a', 'Source', '# Title\n\n- Trust lowers monitoring costs\n```\ncode\n```');
  const notes = [a];
  assert.equal(ensureBlockId(a, 1, notes), undefined, 'blank lines are not blocks');
  assert.equal(ensureBlockId(a, 3, notes), undefined, 'code fences are not blocks');
  const id = ensureBlockId(a, 2, notes, () => 0.5)!;
  assert.match(a.body, new RegExp(`- Trust lowers monitoring costs \\^${id}$`, 'm'));
  assert.equal(ensureBlockId(a, 2, notes), id, 'an existing anchor is reused');
  assert.deepEqual(listAnchoredBlocks(notes).map((b) => b.text), ['Trust lowers monitoring costs']);
  assert.equal(findBlock(notes, id)?.noteId, 'a');
});

test('((ref)), [[Note#^id]] and ![[Note#^id]] render the block and link back', () => {
  const src = note('a', 'Source', 'Trust lowers **monitoring** costs ^blk1');
  const user = note('b', 'User', 'See ((blk1)) and [[Source#^blk1|that claim]].\n\n![[Source#^blk1]]\n\nMissing ((nope))');
  const htmlOut = renderObsidianMarkdownToHtml(user.body, [src, user], []);
  assert.match(htmlOut, /class="fks-blockref" href="#" data-fks-open-note="a" data-fks-block="blk1"[^>]*>Trust lowers <strong>monitoring<\/strong> costs<\/a>/);
  assert.match(htmlOut, /data-fks-open-note="a" data-fks-block="blk1">that claim<\/a>/);
  assert.match(htmlOut, /fks-transclude-block/);
  assert.match(htmlOut, /fks-blockref is-missing/);
  const srcHtml = renderObsidianMarkdownToHtml(src.body, [src], []);
  assert.match(srcHtml, /id="fks-blk-blk1"/);
  assert.doesNotMatch(srcHtml, /\^blk1</, 'the anchor text is hidden');
  assert.deepEqual(notesReferencingBlocksOf(src, [src, user]).map((n) => n.id), ['b']);
});

test('a self-referencing block does not recurse forever', () => {
  const a = note('a', 'Loop', 'I cite ((self)) ^self');
  assert.ok(renderObsidianMarkdownToHtml(a.body, [a], []).length > 0);
});

test('block picker lists anchored blocks first and skips the current note', () => {
  const a = note('a', 'A', 'plain trust line\nanchored trust ^t1');
  const b = note('b', 'B', 'trust in b');
  const hits = blockCandidates([a, b], 'trust', 'b');
  assert.equal(hits[0].id, 't1');
  assert.ok(hits.every((h) => h.noteId === 'a'));
});
