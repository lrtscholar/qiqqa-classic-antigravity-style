import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocRecord } from '../../src/bridge.ts';
import {
  CAYW_FORMATS,
  caywCurlExamples,
  caywRenderPlan,
  docsForPicks,
  formatCayw,
  isRenderedCayw,
  pullCurlCommand,
  pullExportUrl,
  uniquePickKeys,
} from '../../src/cayw_core.ts';

test('CAYW offers formatted citation, formatted bibliography and CSL-JSON', () => {
  for (const f of ['formatted-citation', 'formatted-bibliography', 'json'] as const) {
    assert.ok(isRenderedCayw(f));
    assert.ok(CAYW_FORMATS.some((x) => x.id === f));
  }
  assert.ok(!isRenderedCayw('pandoc'));
  const a = { citekey: 'smith2020', locator: ' 12-14 ', label: 'page' };
  const b = { citekey: 'lee2019', prefix: 'see' };
  // The picker previews the keys; the answer itself is rendered by the CSL engine.
  assert.equal(formatCayw([a, b], 'formatted-citation'), '@smith2020; @lee2019');
  assert.deepEqual(caywRenderPlan([a, b], 'formatted-citation'), {
    clusters: [[{ id: 'smith2020', locator: '12-14', label: 'page' }, { id: 'lee2019' }]],
    bibliography: false,
  });
  assert.deepEqual(caywRenderPlan([a, b], 'formatted-bibliography'), { clusters: [], bibliography: true });
  assert.equal(caywRenderPlan([a], 'json'), null);
  assert.equal(caywRenderPlan([a], 'pandoc'), null);
  assert.deepEqual(uniquePickKeys([a, b, { citekey: 'smith2020' }, { citekey: ' ' }]), ['smith2020', 'lee2019']);
});

test('the papers for picks come back in pick order, once each', () => {
  const doc = (id: string, citekey: string) => ({ id, citekey }) as unknown as DocRecord;
  const docs = [doc('d1', 'smith2020'), doc('d2', ''), doc('d3', 'lee2019')];
  const got = docsForPicks(docs, [{ citekey: 'lee2019' }, { citekey: 'd2' }, { citekey: 'lee2019' }, { citekey: 'gone' }]);
  assert.deepEqual(
    got.map((d) => d.id),
    ['d3', 'd2']
  );
});

test('pull URLs for a collection, a tag or the library; the token only on request', () => {
  assert.equal(pullExportUrl({ kind: 'library' }, 'bibtex'), 'http://127.0.0.1:23119/folio/export?format=bibtex');
  assert.equal(
    pullExportUrl({ kind: 'collection', id: 'col 1', subcollections: true }, 'biblatex'),
    'http://127.0.0.1:23119/folio/export?format=biblatex&collection=col+1&subcollections=1'
  );
  assert.equal(pullExportUrl({ kind: 'smart', id: 'sc1' }, 'csljson'), 'http://127.0.0.1:23119/folio/export?format=csljson&collection=sc1');
  assert.equal(pullExportUrl({ kind: 'tag', tag: 'a&b' }, 'ris', 'tok'), 'http://127.0.0.1:23119/folio/export?format=ris&tag=a%26b&token=tok');
  const curl = pullCurlCommand({ kind: 'collection', id: 'c1', subcollections: false }, 'bibtex', 'thesis.bib');
  assert.equal(curl, 'curl -sf -H "X-Folio-Token: $FOLIO_TOKEN" "http://127.0.0.1:23119/folio/export?format=bibtex&collection=c1" -o thesis.bib');
  assert.ok(!curl.includes('token='));
  const pinned = pullExportUrl({ kind: 'collection', id: 'chapter 2', subcollections: true }, 'csljson', 'tok', 'vault:A');
  assert.equal(pinned, 'http://127.0.0.1:23119/folio/export?format=csljson&library=vault%3AA&collection=chapter+2&subcollections=1&token=tok');
  assert.match(pullCurlCommand({ kind: 'library' }, 'bibtex', 'refs.bib', 'vault:A'), /library=vault%3AA/);
  assert.ok(caywCurlExamples('tok', 'vault:A').filter((line) => line.includes('/folio/export')).every((line) => line.includes('library=vault%3AA')));
  assert.equal(new URL(pullExportUrl({ kind: 'library' }, 'bibtex', null, 'sample')).searchParams.get('library'), 'sample');
  assert.ok(pullCurlCommand({ kind: 'library' }, 'bibtex', "my file's.bib").endsWith("-o 'my files.bib'"));
});
