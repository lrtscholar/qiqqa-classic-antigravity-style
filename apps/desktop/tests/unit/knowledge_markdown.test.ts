import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyRawYamlFrontmatterToNote,
  computeUnlinkedMentions,
  findNoteByTarget,
  serializeNoteToMarkdownWithYaml,
} from '../../src/knowledge_markdown';
import type { VaultNote } from '../../src/knowledge_types';

function note(id: string, title: string, body: string, aliases: string[] = []): VaultNote {
  return {
    id, title, folder: '00 Inbox / Fleeting', pinned: false, body,
    frontmatter: { tags: [], aliases, status: 'seedling', citekey: '' },
    createdAt: '2026-01-01', updatedAt: '2026-01-01',
  };
}

test('YAML frontmatter survives a write and read back', () => {
  const n = note('n1', 'Causal "forests"', 'Body text');
  n.frontmatter.tags = ['methods', 'ml'];
  n.frontmatter.aliases = ['GRF'];
  n.frontmatter.status = 'evergreen';
  n.frontmatter.citekey = 'athey2019';
  const md = serializeNoteToMarkdownWithYaml(n);
  const back = note('n1', '', '');
  applyRawYamlFrontmatterToNote(back, md);
  assert.equal(back.title, 'Causal "forests"');
  assert.deepEqual(back.frontmatter.tags, ['methods', 'ml']);
  assert.deepEqual(back.frontmatter.aliases, ['GRF']);
  assert.equal(back.frontmatter.status, 'evergreen');
  assert.equal(back.frontmatter.citekey, 'athey2019');
  assert.equal(back.body, 'Body text');
});

test('text without frontmatter becomes the body and unknown statuses are ignored', () => {
  const n = note('n1', 'T', '');
  applyRawYamlFrontmatterToNote(n, 'just text');
  assert.equal(n.body, 'just text');
  applyRawYamlFrontmatterToNote(n, '---\nstatus: banana\n---\nx');
  assert.equal(n.frontmatter.status, 'seedling');
});

test('wiki-link targets match by title or id, ignoring headings and display text', () => {
  const notes = [note('z-1', 'Spaced Repetition', ''), note('z-2', 'Other', '')];
  assert.equal(findNoteByTarget(notes, 'spaced repetition#Intervals|SR')?.id, 'z-1');
  assert.equal(findNoteByTarget(notes, 'Z-2')?.id, 'z-2');
  assert.equal(findNoteByTarget(notes, '   '), undefined);
});

test('unlinked mentions skip text that is already a wiki link (a case-only difference keeps the plain link)', () => {
  const target = note('t', 'Spaced Repetition', '');
  const linked = note('a', 'A', 'See [[Spaced Repetition]] for details.');
  const unlinked = note('b', 'B', 'We rely on spaced repetition every day.');
  const hits = computeUnlinkedMentions(target, [target, linked, unlinked], []);
  const incoming = hits.filter((h) => h.kind === 'incoming_note');
  assert.deepEqual(incoming.map((h) => h.sourceNoteId), ['b']);
  assert.equal(incoming[0].replacementLink, '[[Spaced Repetition]]');
});
