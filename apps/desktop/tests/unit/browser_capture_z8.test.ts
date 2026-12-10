// Browser extension: the collection picker's options, offering to reopen a page through a
// learned library proxy (opt-in per proxy, on-campus switch, no loops), and EZproxy recognised
// from the Server header. Also the manifest asks for no new permission for these.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { EXT_DIR, loadExtension } from './ext_harness';

const FC = await loadExtension();

test('collection options keep tree order, indent by level and keep only a listed selection', () => {
  const got = FC.collectionOptions({
    collections: [
      { id: 'a', name: 'Thesis', level: 0 },
      { id: 'b', name: 'Chapter 1', level: 1 },
      { id: '', name: 'broken' },
      { id: 'c', name: 42 },
    ],
    selectedId: 'b',
  });
  assert.deepEqual(got.list.map((c: { id: string }) => c.id), ['a', 'b']);
  assert.equal(got.list[0].label, 'Thesis');
  assert.match(got.list[1].label, /^  ↳ Chapter 1$/);
  assert.equal(got.selectedId, 'b');
  assert.equal(FC.collectionOptions({ collections: [], selectedId: 'zzz' }).selectedId, '');
  assert.deepEqual(FC.collectionOptions(null), { list: [], selectedId: '' });
});

const RULE = { kind: 'ezproxy', proxyHost: 'ezproxy.univ.edu', loginPrefix: 'https://ezproxy.univ.edu/login?url=', hosts: ['www.jstor.org', 'onlinelibrary.wiley.com'], autoRedirect: true };

test('the proxy offer is opt-in per proxy and only for sites seen through it', () => {
  const off = Object.assign({}, RULE, { autoRedirect: false });
  assert.equal(FC.proxyOffer('https://www.jstor.org/stable/1', [off]), null);
  const o = FC.proxyOffer('https://jstor.org/stable/1?x=1', [RULE]);
  assert.equal(o.url, 'https://ezproxy.univ.edu/login?url=https://jstor.org/stable/1?x=1');
  assert.equal(FC.proxyOffer('https://www.nature.com/articles/x', [RULE]), null, 'a site never reached through the proxy');
  assert.equal(FC.proxyOffer('https://www-jstor-org.ezproxy.univ.edu/stable/1', [RULE]), null, 'already proxied');
  assert.equal(FC.proxyOffer('https://ezproxy.univ.edu/login?url=x', [RULE]), null, 'the proxy itself');
  assert.equal(FC.proxyOffer('https://www.jstor.org/stable/1', [RULE], { onCampus: true }), null, 'on campus');
  assert.equal(FC.proxyOffer('file:///x.pdf', [RULE]), null);
  const oa = { kind: 'openathens', proxyHost: 'go.openathens.net', loginPrefix: 'https://go.openathens.net/redirector/univ.edu?url=', hosts: ['www.jstor.org'], autoRedirect: true };
  assert.equal(FC.proxyOffer('https://www.jstor.org/a b', [oa]).url, `https://go.openathens.net/redirector/univ.edu?url=${encodeURIComponent('https://www.jstor.org/a%20b')}`);
});

test('a return to the publisher soon after reopening through the proxy is not offered again', () => {
  const now = 1_000_000_000;
  let reopened = FC.noteProxyReopen({}, 'WWW.JSTOR.ORG', now);
  assert.deepEqual(reopened, { 'www.jstor.org': now });
  const back = FC.proxyOffer('https://www.jstor.org/stable/1', [RULE], { reopened, now: now + 60_000 });
  assert.equal(back.bounced, true);
  assert.equal(back.url, undefined);
  const later = FC.proxyOffer('https://www.jstor.org/stable/1', [RULE], { reopened, now: now + FC.PROXY_BOUNCE_MS + 1 });
  assert.ok(later.url);
  reopened = FC.noteProxyReopen(reopened, 'onlinelibrary.wiley.com', now + FC.PROXY_BOUNCE_MS + 5);
  assert.deepEqual(Object.keys(reopened), ['onlinelibrary.wiley.com'], 'old entries are dropped');
});

test('EZproxy is learned from the Server header only for dash-rewritten hosts', () => {
  const cand = FC.hyphenProxyCandidate('www-jstor-org.ez.lib.univ.edu', []);
  assert.deepEqual(cand, { original: 'www.jstor.org', proxyHost: 'ez.lib.univ.edu' });
  assert.equal(FC.hyphenProxyCandidate('www.jstor.org', []), null);
  assert.equal(FC.hyphenProxyCandidate('www-jstor-org.ezproxy.univ.edu', []), null, 'already recognised by its name');
  assert.equal(FC.ezproxyFromHeader(cand, 'nginx'), null);
  assert.deepEqual(FC.ezproxyFromHeader(cand, 'EZproxy'), {
    kind: 'ezproxy',
    proxyHost: 'ez.lib.univ.edu',
    hyphens: true,
    loginPrefix: 'https://ez.lib.univ.edu/login?url=',
    hosts: ['www.jstor.org'],
  });
});

test('the popup has a collection picker for new saves and retargets; no new permissions', () => {
  const html = readFileSync(join(EXT_DIR, 'popup.html'), 'utf8');
  assert.match(html, /<select id="collection">/);
  assert.match(html, /<select id="rt-collection">/);
  assert.match(html, /id="proxy-campus"/);
  const manifest = JSON.parse(readFileSync(join(EXT_DIR, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage', 'alarms']);
  const popup = readFileSync(join(EXT_DIR, 'popup.js'), 'utf8');
  assert.match(popup, /\/collections`/);
  assert.match(popup, /t\.collectionId = collection/);
});
