// Browser extension "Save snapshot": the page is written out as one HTML file with no active
// content, absolute links, inlined images within a budget, and the page's readable styles.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { EXT_DIR, loadExtension, parseHtml } from './ext_harness';

const FC = await loadExtension();
const BASE = 'https://example.org/articles/one.html';

const PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=https://bad.example/">
<title>A &amp; B</title><base href="https://elsewhere.example/"><link rel="stylesheet" href="/s.css"><style>p { color: red }</style>
<script>alert(1)</script><meta name="citation_doi" content="https://doi.org/10.1234/ABC.5"></head>
<body onload="steal()"><h1 class="t" style="color: blue">Title &lt;x&gt;</h1>
<p>Text with <a href="/next" onclick="x()">a link</a> and <a href="javascript:alert(1)">bad</a>.</p>
<img src="/fig1.png" alt="Figure 1"><img src="https://cdn.example/fig2.jpg" alt="Figure 2"><img src="/fig1.png" alt="again">
<img srcset="/small.png 1x, /big.png 2x" alt="set">
<iframe src="https://ads.example/"></iframe><noscript><img src="/pixel.gif"></noscript><object data="x.swf"></object>
<form action="/login"><input name="q" value="v"></form><svg:x>y</svg:x>
</body></html>`;

test('image addresses are collected once each, absolute, in page order', () => {
  const doc = parseHtml(PAGE);
  assert.deepEqual(FC.snapshotImageUrls(doc, BASE), ['https://example.org/fig1.png', 'https://cdn.example/fig2.jpg', 'https://example.org/small.png', 'https://example.org/pixel.gif']);
});

test('images are inlined in order until the budget is spent; others are counted as left out', async () => {
  const sizes: Record<string, number> = { a: 400, b: 700, c: 300, d: 50, e: 10 };
  const fetchImage = async (u: string) => (u === 'e' ? { dataUrl: 'data:image/svg+xml;base64,AAAA', bytes: 10 } : u === 'x' ? null : { dataUrl: `data:image/png;base64,${u}`, bytes: sizes[u] });
  const r = await FC.inlineImages(['a', 'b', 'c', 'x', 'd', 'e'], fetchImage, { images: 800, image: 600 });
  assert.deepEqual([...r.map.keys()], ['a', 'c', 'd']);
  assert.equal(r.bytes, 750);
  assert.equal(r.skipped, 3);
});

test('the snapshot keeps the page and drops scripts, frames, handlers and active links', () => {
  const doc = parseHtml(PAGE);
  const images = new Map([['https://example.org/fig1.png', 'data:image/png;base64,QUJD']]);
  const out: string = FC.serializeSnapshot(doc, { base: BASE, images, css: 'body { margin: 0 } </style><script>' });
  assert.ok(out.startsWith('<!DOCTYPE html>'));
  assert.match(out, /<title>A &amp; B<\/title>/);
  assert.match(out, /<h1 class="t" style="color: blue">Title &lt;x&gt;<\/h1>/);
  assert.match(out, /<a href="https:\/\/example.org\/next">a link<\/a>/);
  assert.match(out, /<a>bad<\/a>/);
  assert.match(out, /<img alt="Figure 1" src="data:image\/png;base64,QUJD">/);
  assert.match(out, /<img alt="Figure 2">/, 'an image that was not inlined loses its address');
  assert.match(out, /<img alt="set">/);
  assert.match(out, /<style data-folio-snapshot-css>body \{ margin: 0 \} <\\\/style><script><\/style>/);
  assert.match(out, /<style>p \{ color: red \}<\/style>/);
  assert.match(out, /<meta charset="utf-8">/);
  for (const bad of [/<script>alert/, /<iframe/, /<noscript/, /<object/, /<base/, /<link/, /onload=/, /onclick=/, /javascript:/, /http-equiv/, /pixel\.gif/, /svg:x/]) assert.doesNotMatch(out, bad);
  assert.match(out, /<form action="https:\/\/example.org\/login"><input name="q" value="v"><\/form>/, 'forms stay as markup; Folio Studio removes them when it stores the page');
});

test('the DOI comes from the citation tags', () => {
  assert.equal(FC.snapshotDoi(parseHtml(PAGE)), '10.1234/ABC.5');
  assert.equal(FC.snapshotDoi(parseHtml('<html><head></head><body></body></html>')), '');
});

test('readable styles come from linked sheets only, and other sites are counted', () => {
  const link = { localName: 'link' };
  const doc = {
    styleSheets: [
      { ownerNode: link, cssRules: [{ cssText: 'a { x: 1 }' }, { cssText: 'b { y: 2 }' }] },
      { ownerNode: { localName: 'style' }, cssRules: [{ cssText: 'inline { }' }] },
      {
        ownerNode: link,
        get cssRules(): never {
          throw new Error('SecurityError');
        },
      },
    ],
  };
  const r = FC.readableStyleText(doc);
  assert.equal(r.css, 'a { x: 1 }\nb { y: 2 }\n');
  assert.equal(r.unreadable, 1);
});

test('the popup, content script and worker are wired for snapshots', () => {
  const popup = readFileSync(join(EXT_DIR, 'popup.html'), 'utf8');
  assert.match(popup, /id="snapshot-btn"/);
  const content = readFileSync(join(EXT_DIR, 'content.js'), 'utf8');
  assert.match(content, /msg\.type === 'FOLIO_SNAPSHOT'/);
  const worker = readFileSync(join(EXT_DIR, 'background.js'), 'utf8');
  assert.match(worker, /desktop\('saveSnapshot', body\)/);
});
