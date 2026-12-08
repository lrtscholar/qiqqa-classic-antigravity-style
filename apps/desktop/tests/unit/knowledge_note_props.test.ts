import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addNoteProp, coercePropValue, setNotePropType } from '../../src/knowledge_note_props';
import { applyRawYamlFrontmatterToNote, executeDataviewQueryHtml, serializeNoteToMarkdownWithYaml } from '../../src/knowledge_markdown';
import type { VaultNote } from '../../src/knowledge_types';

const blank = (): VaultNote => ({
  id: 'n', title: 'T', body: 'b', folder: 'f', pinned: false, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z',
  frontmatter: { tags: [], aliases: [], status: 'seedling', citekey: '' },
});

test('typed properties: add, coerce on type change, reject reserved and duplicate keys', () => {
  const n = blank();
  assert.equal(addNoteProp(n, 'sample size', 'number'), null);
  assert.equal(n.frontmatter.props!.sample_size, 0);
  assert.match(addNoteProp(n, 'Tags', 'text')!, /built-in/);
  assert.match(addNoteProp(n, 'SAMPLE_SIZE', 'text')!, /already exists/);
  assert.match(addNoteProp(n, '123', 'text')!, /start with a letter/);
  n.frontmatter.props!.sample_size = 240;
  setNotePropType(n, 'sample_size', 'text');
  assert.equal(n.frontmatter.props!.sample_size, '240');
  assert.deepEqual(coercePropValue('a, b ,', 'list'), ['a', 'b']);
  assert.equal(coercePropValue('yes', 'checkbox'), true);
  assert.equal(coercePropValue('not a date', 'date'), '');
});

test('properties round-trip through YAML and keep the chosen type', () => {
  const n = blank();
  addNoteProp(n, 'method', 'list');
  n.frontmatter.props!.method = ['survey', 'interview "pilot"'];
  addNoteProp(n, 'reviewed', 'checkbox');
  n.frontmatter.props!.reviewed = true;
  addNoteProp(n, 'due', 'date');
  n.frontmatter.props!.due = '2026-03-01';
  addNoteProp(n, 'code', 'text');
  n.frontmatter.props!.code = '42';
  const yaml = serializeNoteToMarkdownWithYaml(n);
  assert.match(yaml, /method: \["survey", "interview \\"pilot\\""\]/);
  assert.match(yaml, /code: "42"/);
  const back = blank();
  back.frontmatter.propTypes = { code: 'text' };
  applyRawYamlFrontmatterToNote(back, yaml);
  assert.deepEqual(back.frontmatter.props, { method: ['survey', 'interview "pilot"'], reviewed: true, due: '2026-03-01', code: '42' });
  assert.equal(back.frontmatter.propTypes!.code, 'text');
  // Deleting a key in YAML removes the property.
  applyRawYamlFrontmatterToNote(back, yaml.replace(/^reviewed: true\n/m, ''));
  assert.ok(!('reviewed' in back.frontmatter.props!));
});

test('Dataview can query custom properties', () => {
  const a = blank();
  a.title = 'Alpha';
  addNoteProp(a, 'n_obs', 'number');
  a.frontmatter.props!.n_obs = 300;
  const b = { ...blank(), id: 'm', title: 'Beta', frontmatter: { tags: [], aliases: [], status: 'seedling' as const, citekey: '', props: { n_obs: 20 } } };
  const out = executeDataviewQueryHtml('TABLE n_obs FROM "" WHERE n_obs > 100', [a, b], []);
  assert.match(out, /Alpha/);
  assert.doesNotMatch(out, /Beta/);
});
