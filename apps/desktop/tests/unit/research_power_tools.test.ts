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
  assert.equal(extras.get('a')!.pages, '12–30');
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

test('scanLibraryBibtexIssues: casing, journal abbreviations, unclean DOIs and pinned key clashes', () => {
  const extras = new Map<string, DocExtraUserMeta>([['p', { citekeyPinned: true } as DocExtraUserMeta]]);
  const getExtra = (d: DocRecord) => {
    if (!extras.has(d.id)) extras.set(d.id, {} as DocExtraUserMeta);
    return extras.get(d.id)!;
  };
  const docs = [
    doc('caps', { title: 'TRUST IN TEAMS', venue: 'Academy of Management Review' }),
    doc('dirty', { doi: 'doi:10.5465/amr.2020.0001.', title: 'Trust in {CEO} teams' }),
    doc('p', { citekey: 'smith2020' }),
    doc('q', { citekey: 'smith2020' }),
  ];
  const findings = scanLibraryBibtexIssues(docs, getExtra, {
    caseMode: 'title',
    abbreviations: [{ full: 'Academy of Management Review', abbr: 'Acad. Manag. Rev.' }],
  });
  const codes = findings.map((f) => `${f.docId}:${f.code}`);
  assert.ok(codes.includes('caps:title_title_case'), codes.join());
  assert.ok(!codes.includes('caps:unprotected_acronyms'), codes.join());
  assert.ok(codes.includes('caps:journal_abbrev_missing'), codes.join());
  assert.ok(codes.includes('dirty:title_title_case'), codes.join());
  assert.ok(codes.some((c) => c.startsWith('dirty:doi_')), codes.join());
  const pinned = findings.find((f) => f.docId === 'p' && f.code === 'duplicate_citekey');
  const other = findings.find((f) => f.docId === 'q' && f.code === 'duplicate_citekey');
  assert.ok(pinned && !pinned.canAutoFix, 'the pinned key is never renamed');
  assert.ok(other?.canAutoFix);
  for (const f of findings) f.applyFix?.();
  assert.equal(docs[0].title, 'Trust in Teams');
  assert.equal(docs[1].doi, '10.5465/amr.2020.0001');
  assert.equal(docs[1].title, 'Trust in {CEO} Teams');
  assert.equal(docs[2].citekey, 'smith2020');
  assert.equal(docs[3].citekey, 'smith2020a');
  assert.deepEqual(
    extras.get('caps')!.customBibFields?.find((f) => f.key === 'journal_abbrev'),
    { key: 'journal_abbrev', value: 'Acad. Manag. Rev.' }
  );
});

test('scanLibraryBibtexIssues offers sentence case for an all-caps title by default', () => {
  const docs = [doc('c', { title: 'TRUST AND {NASA}: A STUDY' })];
  const findings = scanLibraryBibtexIssues(docs, () => ({}) as DocExtraUserMeta);
  const f = findings.find((x) => x.code === 'title_all_caps');
  assert.ok(f, findings.map((x) => x.code).join());
  f.applyFix?.();
  assert.equal(docs[0].title, 'Trust and {NASA}: A study');
});
