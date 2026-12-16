import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBundle, shareBundle } from '../../src/bundle_archive.ts';
import type { DocRecord } from '../../src/bridge.ts';

test('portable citations avoid private locations, notes and credential-bearing addresses in both directions', () => {
  const citations = (URL: string) => {
    const doc = {
      id: 'a', title: 'Public research', doc_kind: 'pdf',
      csl: { type: 'article-journal', title: 'Public research', note: 'Internal note', archive_location: 'Home folder', URL },
    } as DocRecord;
    const portable = shareBundle({ id: 'b', title: 'Books' }, [doc], {});
    const legacy = parseBundle({ docs: [doc] }, 'Older copy');
    assert.equal(doc.csl?.URL, URL);
    assert.equal(doc.csl?.note, 'Internal note');
    return [portable.docs[0].csl, legacy.docs[0].csl];
  };
  const publicFields = { type: 'article-journal', title: 'Public research' };
  for (const link of [
    'https://user:private@example.org/paper', 'https://private@example.org/',
    'https://user%3Aprivate%40example.org/record', 'https:///user:private@example.org/',
    'https://user:private\\@example.org/', 'https://example.org%2Fprivate', 'http://broken:port/path',
    'https://example.org/document?X-Amz-Signature=private', 'https://example.org/paper#access_token=private',
    'https://example.org/paper;jsessionid=private', 'https://example.org/session/private',
    'https://example.org/%74oken/private', 'https://example.org/%xy', 'file:///private',
  ]) {
    for (const citation of citations(link)) assert.deepEqual(citation, publicFields);
  }
  for (const URL of ['https://example.org/papers/open%20access', 'http://example.org']) {
    for (const citation of citations(URL)) assert.deepEqual(citation, { ...publicFields, URL });
  }
});
