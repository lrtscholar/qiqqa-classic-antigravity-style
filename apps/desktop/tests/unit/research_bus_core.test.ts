import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildResearchSnapshot,
  diffResearchSnapshots,
  matrixColumnForLabel,
  parseProvenanceUrl,
  provenanceUrl,
  removeBulletFromCell,
  rewriteCitekeyAcrossPayloads,
  rewriteCitekeyInText,
} from '../../src/research_bus_core.ts';

const doc = (over: Partial<{ citekey: string; tags: string[]; reading_stage: string }> = {}) => ({
  id: 'd1',
  citekey: 'smith2020',
  tags: ['econ'],
  reading_stage: 'To Read',
  ...over,
});

test('diff emits highlight, box, tag, stage and citekey events with provenance', () => {
  const hl = { id: 'h1', page: 3, text: 'We find X', semanticLabel: 'Result / Data', color: '#fcd34d', comment: '', rects: [{ left: 0.1, top: 0.2, width: 0.3, height: 0.04 }] };
  const prev = buildResearchSnapshot([doc()], () => ({ highlights: [], boxAnnotations: [] }));
  const next = buildResearchSnapshot([doc({ citekey: 'smith2020b', tags: ['econ', 'iv'], reading_stage: 'Read' })], () => ({
    highlights: [hl],
    boxAnnotations: [{ id: 'b1', page: 2, left: 0.1, top: 0.1, width: 0.2, height: 0.2, text: 'figure' }],
  }));
  const ev = diffResearchSnapshots(prev, next);
  const types = ev.map((e) => e.type).sort();
  assert.deepEqual(types, ['box.added', 'doc.citekey', 'doc.stage', 'doc.tags', 'highlight.added']);
  const added = ev.find((e) => e.type === 'highlight.added');
  assert.ok(added && added.type === 'highlight.added');
  assert.deepEqual(added.prov.rect, { x: 0.1, y: 0.2, w: 0.3, h: 0.04 });
  assert.equal(added.prov.page, 3);

  const removed = diffResearchSnapshots(next, buildResearchSnapshot([doc({ citekey: 'smith2020b', tags: ['econ', 'iv'], reading_stage: 'Read' })], () => ({ highlights: [], boxAnnotations: [] })));
  assert.deepEqual(removed.map((e) => e.type).sort(), ['box.removed', 'highlight.removed']);
});

test('newly imported documents do not emit a storm of events', () => {
  const next = buildResearchSnapshot([doc()], () => ({ highlights: [{ id: 'h', page: 1, text: 't', semanticLabel: '', color: '', comment: '' }] }));
  assert.deepEqual(diffResearchSnapshots({}, next), []);
});

test('a primary change never retracts or duplicates Matrix lines for archived highlights', () => {
  const snapshot = (file: string, mark: string, stage = 'Read') => buildResearchSnapshot(
    [{ ...doc({ reading_stage: stage }), browserStoredPdf: true, browserPdfId: file }],
    () => ({ highlights: mark ? [{ id: mark, page: 1, text: mark, semanticLabel: 'Evidence', color: '', comment: '' }] : [],
      boxAnnotations: mark ? [{ id: mark, page: 2, left: 0, top: 0, width: 1, height: 1, text: mark }] : [] }),
  );
  const first = snapshot('file-a', 'a');
  const second = snapshot('file-b', 'b');
  assert.deepEqual(diffResearchSnapshots(first, second), []);
  assert.deepEqual(diffResearchSnapshots(second, first), []);
  assert.deepEqual(diffResearchSnapshots(first, snapshot('file-b', '', 'Review')).map((event) => event.type), ['doc.stage']);
  const events = diffResearchSnapshots(first, snapshot('file-a', ''));
  assert.deepEqual(events.map((e) => e.type), ['highlight.removed', 'box.removed']);
  for (const event of events) {
    assert.ok('prov' in event);
    const url = provenanceUrl(event.prov);
    assert.equal(parseProvenanceUrl(url)?.pdfId, 'file-a');
    assert.equal(parseProvenanceUrl(url + '&pdf=file-b'), null);
  }
  assert.equal(parseProvenanceUrl('folio://doc/d1?pdf=__proto__'), null);
  assert.equal(parseProvenanceUrl('folio://doc/d1?library=default')?.documentOnly, true);
});

test('provenance links round-trip page, bounding box and annotation id', () => {
  const url = provenanceUrl({ docId: 'doc 1', citekey: 'k', page: 7, rect: { x: 0.1, y: 0.25, w: 0.5, h: 0.05 }, annotationId: 'h9' });
  assert.match(url, /^folio:\/\/doc\/doc%201\?/);
  const p = parseProvenanceUrl(url)!;
  assert.equal(p.docId, 'doc 1');
  assert.equal(p.page, 7);
  assert.deepEqual(p.rect, { x: 0.1, y: 0.25, w: 0.5, h: 0.05 });
  assert.equal(p.annotationId, 'h9');
  assert.equal(parseProvenanceUrl('https://example.org'), null);
});

test('citekey rewrite handles Pandoc, WikiLinks and LaTeX without touching JSON or longer keys', () => {
  const src = 'See [@smith2020; @lee2019], [[@smith2020]] and @smith2020b. \\citep[p. 4]{lee2019,smith2020} {"citekey":"smith2020"} email@smith2020.org';
  const r = rewriteCitekeyInText(src, 'smith2020', 'smith2020a');
  assert.equal(
    r.text,
    'See [@smith2020a; @lee2019], [[@smith2020a]] and @smith2020b. \\citep[p. 4]{lee2019,smith2020a} {"citekey":"smith2020"} email@smith2020.org'
  );
  assert.equal(r.count, 3);
  const nested = '\\citep[\\emph{See}][p. 9]{smith2020 ,  SMITH2020 ,smith2020 extra}';
  assert.equal(rewriteCitekeyInText(nested, 'smith2020', 'smith2020a').text,
    '\\citep[\\emph{See}][p. 9]{smith2020a ,  smith2020a ,smith2020 extra}');
});

test('payload rewrite only returns changed, still-valid JSON entries', () => {
  const payloads = {
    folio_office_stats_lab_v1: JSON.stringify({ body: 'As shown by @smith2020 and \\cite{smith2020}.' }),
    'folio_office_stats_lab_v1:default': JSON.stringify({ libraryId: 'default',
      writer: { bodyMarkdown: 'As shown by @smith2020 and \\cite{smith2020}.' } }),
    folio_other: JSON.stringify({ x: 'nothing here' }),
  };
  const { changed, total } = rewriteCitekeyAcrossPayloads(payloads, 'smith2020', 'smith2021');
  assert.deepEqual(Object.keys(changed), ['folio_office_stats_lab_v1:default']);
  assert.equal(total, 2);
  assert.equal(JSON.parse(changed['folio_office_stats_lab_v1:default']).writer.bodyMarkdown, 'As shown by @smith2021 and \\cite{smith2021}.');
});

test('semantic colours map onto Synthesis Matrix columns', () => {
  assert.equal(matrixColumnForLabel('Methodology'), 'methodology');
  assert.equal(matrixColumnForLabel('Result / Data'), 'metric');
  assert.equal(matrixColumnForLabel('Critique / Caveat'), 'limitations');
  assert.equal(matrixColumnForLabel('Dataset / Code'), 'dataset');
  assert.equal(matrixColumnForLabel('Definition'), null);
  assert.equal(removeBulletFromCell('first\n• second\n• third', 'second'), 'first\n• third');
});
