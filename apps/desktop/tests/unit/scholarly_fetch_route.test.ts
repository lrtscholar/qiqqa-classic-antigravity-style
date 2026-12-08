import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const SRC = join(import.meta.dirname, '../../src');
const SCHOLARLY_HOSTS = /api\.crossref\.org|api\.openalex\.org|api\.semanticscholar\.org|export\.arxiv\.org|eutils\.ncbi\.nlm\.nih\.gov|api\.unpaywall\.org|doi\.org/;

test('scholarly APIs are called only through scholarly_fetch (the desktop proxy checks every host)', () => {
  const offenders: string[] = [];
  for (const f of readdirSync(SRC).filter((n) => n.endsWith('.ts') && n !== 'scholarly_fetch.ts')) {
    const text = readFileSync(join(SRC, f), 'utf8');
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (!/\bfetch\(/.test(line)) return;
      // The URL is often built a few lines above the call.
      const window = lines.slice(Math.max(0, i - 6), i + 3).join('\n');
      if (SCHOLARLY_HOSTS.test(window)) offenders.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});

test('the desktop CSP lets the webview reach no outside web host', () => {
  const conf = JSON.parse(readFileSync(join(import.meta.dirname, '../../src-tauri/tauri.conf.json'), 'utf8'));
  const csp: string = conf.app.security.csp;
  const connect = /connect-src ([^;]*)/.exec(csp)?.[1] ?? '';
  const outside = connect.split(/\s+/).filter((s) => /^https?:\/\//.test(s) && !/^https?:\/\/(127\.0\.0\.1|localhost|studio-pdf\.localhost)(:|$|\/)/.test(s));
  assert.deepEqual(outside, [], 'scholarly APIs go through the allow-listed Rust proxy, not the webview');
});
