import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge';
import { scanLibraryBibtexIssues } from '../../src/bib_linter';
import { computeSmartReadingQueue } from '../../src/reading_queue';
import type { DocExtraUserMeta } from '../../src/qiqqa_widgets';

const doc = (id: string, over: Partial<DocRecord> = {}): DocRecord =>
  ({
    id,
    title: 'A study of trust',
    citekey: id,
    doi: '10.1/x',
    venue: 'AMR',
    reading_stage: '',
    is_favourite: false,
    rating: 0,
    year: 2010,
    ...over,
  }) as DocRecord;

test('scanLibraryBibtexIssues flags DOI prefixes, pages, acronyms, duplicate keys and preprints', () => {
  const extras = new Map<string, DocExtraUserMeta>([['a', { pages: '12-30' } as DocExtraUserMeta]]);
  const docs = [
    doc('a', { doi: 'https://doi.org/10.1/abc', title: 'Using CEO Hubris' }),
    doc('dup', { venue: 'arXiv preprint' }),
    doc('dup', { doi: '' }),
  ];
  const findings = scanLibraryBibtexIssues(docs, (d) => extras.get(d.id) ?? ({} as DocExtraUserMeta));
  assert.deepEqual(
    findings.map((f) => `${f.docId}:${f.code}`),
    [
      'a:doi_url_prefix',
      'a:single_hyphen_pages',
      'a:unprotected_acronyms',
      'dup:duplicate_citekey',
      'dup:preprint_upgrade',
      'dup:missing_doi',
      'dup:duplicate_citekey',
    ]
  );
  for (const f of findings.filter((x) => x.docId === 'a')) f.applyFix?.();
  assert.equal(docs[0].doi, '10.1/abc');
  assert.equal(extras.get('a')!.pages, '12--30');
  assert.deepEqual(extras.get('a')!.customBibFields, [{ key: 'title_braced', value: 'Using {CEO} Hubris' }]);
});

test('computeSmartReadingQueue ranks linked, priority and favourite papers first with reasons', () => {
  const q = computeSmartReadingQueue(
    [
      doc('plain'),
      doc('todo', { citekey: 'ToDo' }),
      doc('top', { reading_stage: 'Top Priority', is_favourite: true, rating: 5, year: 2025 }),
    ],
    new Set(['todo'])
  );
  assert.deepEqual(
    q.map((x) => [x.doc.id, x.score]),
    [
      ['top', 90],
      ['todo', 68],
      ['plain', 40],
    ]
  );
  assert.deepEqual(q[2].reasons, ['Core Vault Reference']);
  assert.deepEqual(q[1].reasons, ['Linked to active To-Do']);
});
