import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// The desktop CSP does not list scholarly API hosts: the webview reaches them only through the
// allow-listed Rust proxy that scholarly_fetch.ts calls (plain fetch only outside Tauri).
const HOSTS = /api\.crossref\.org|api\.openalex\.org|api\.semanticscholar\.org|export\.arxiv\.org|eutils\.ncbi\.nlm\.nih\.gov|api\.unpaywall\.org|https:\/\/doi\.org/;

test('modules that call scholarly APIs go through scholarly_fetch', () => {
  const src = join(import.meta.dirname, '../../src');
  const bad = readdirSync(src)
    .filter((f) => f.endsWith('.ts') && f !== 'scholarly_fetch.ts')
    .filter((f) => {
      const text = readFileSync(join(src, f), 'utf8');
      return /(?<![\w.])fetch\(/.test(text) && HOSTS.test(text);
    });
  assert.deepEqual(bad, [], 'use fetchScholarlyJson/fetchScholarlyText from scholarly_fetch.ts');
});

test('the desktop CSP does not open scholarly hosts to the webview', () => {
  const conf = JSON.parse(readFileSync(join(import.meta.dirname, '../../src-tauri/tauri.conf.json'), 'utf8')) as {
    app: { security: { csp: string } };
  };
  assert.equal(HOSTS.test(conf.app.security.csp), false);
});
