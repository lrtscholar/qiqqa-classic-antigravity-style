import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { SafeHtml, escapeHtml, html, rawHtml, safeUrl } from '../../src/html_util';
import { rawInterpolations } from './html_raw_scan';

const SRC = join(import.meta.dirname, '../../src');
const sources = readdirSync(SRC)
  .filter((f) => f.endsWith('.ts'))
  .map((f) => ({ file: f, text: readFileSync(join(SRC, f), 'utf8') }));

test('html`` escapes text and attribute values', () => {
  const evil = `"><img src=x onerror=alert(1)>'\``;
  const out = html`<a title="${evil}" data-x='${evil}'>${evil}</a>`.toString();
  assert.equal(out.includes('<img'), false);
  assert.equal(out.includes('"><'), false);
  assert.equal(out.match(/'/g)?.length, 2, 'only the template’s own quotes survive');
  assert.equal(escapeHtml(`&<>"'\``), '&amp;&lt;&gt;&quot;&#39;&#96;');
  // A citekey with an apostrophe stays inside a single-quoted attribute.
  assert.equal(html`<b data-k='${"O'Brien2020"}'>`.toString(), "<b data-k='O&#39;Brien2020'>");
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(42), '42');
});

test('html`` nests safe markup, joins arrays and drops empty values', () => {
  const items = ['a<b', 'c'].map((x) => html`<li>${x}</li>`);
  const out = html`<ul>${items}</ul>${null}${undefined}${false}${true && html`<p>ok</p>`}`;
  assert.equal(out.toString(), '<ul><li>a&lt;b</li><li>c</li></ul><p>ok</p>');
  assert.equal(html`${0} ${12.5} ${Number.NaN} ${Infinity}`.toString(), '0 12.5  ');
  // A string that looks like markup is still text.
  assert.equal(html`${'<b>x</b>'}`.toString(), '&lt;b&gt;x&lt;/b&gt;');
  assert.equal(html`${rawHtml('<b>x</b>')}`.toString(), '<b>x</b>');
});

test('SafeHtml cannot be minted outside html_util', () => {
  assert.throws(() => new SafeHtml('<script>', Symbol('SafeHtml')));
});

test('safeUrl keeps web links and blocks script URLs', () => {
  for (const ok of ['https://doi.org/10.1/x', 'http://example.org/a?b=c', 'mailto:a@b.org', '/local/path', '#anchor', 'page.html']) {
    assert.equal(safeUrl(ok), ok, ok);
  }
  for (const bad of [
    'javascript:alert(1)',
    ' JavaScript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'vbscript:msgbox',
    'data:text/html,<script>alert(1)</script>',
    'data:image/svg+xml,<svg onload=alert(1)>',
    'file:///etc/passwd',
    '//evil.example/x',
    'tauri://localhost/x',
  ]) {
    assert.equal(safeUrl(bad), '', JSON.stringify(bad));
    assert.equal(safeUrl(bad, true), '', JSON.stringify(bad));
  }
  assert.equal(safeUrl('data:image/png;base64,iVBOR'), '');
  assert.equal(safeUrl('data:image/png;base64,iVBOR', true), 'data:image/png;base64,iVBOR');
  assert.equal(safeUrl('blob:http://x/1', true), 'blob:http://x/1');
  assert.equal(safeUrl(null), '');
});

test('every module uses the one escapeHtml from html_util', () => {
  const copies = sources
    .filter(({ file, text }) => file !== 'html_util.ts' && /function escapeHtml\s*\(/.test(text))
    .map(({ file }) => file);
  assert.deepEqual(copies, [], 'import escapeHtml from ./html_util instead of defining it');
});

test('href and src values from data go through safeUrl', () => {
  const bad: string[] = [];
  for (const { file, text } of sources) {
    for (const m of text.matchAll(/(?<![\w-])(href|src)="\$\{([^}]*)\}/g)) {
      const expr = m[2].trim();
      // Constants written in the code (ALL_CAPS) are fine.
      if (/safeUrl\(/.test(expr) || /^[A-Z][A-Z0-9_]*$/.test(expr)) continue;
      bad.push(`${file}: ${m[0]}`);
    }
  }
  assert.deepEqual(bad, [], 'wrap URLs with safeUrl(...) so javascript: links cannot run');
});

// ---- Ratchet on raw interpolation in innerHTML templates -------------------------------------
//
// A "raw" interpolation is a `${...}` inside a template assigned to innerHTML / outerHTML /
// insertAdjacentHTML that is not obviously safe (escapeHtml(...), a literal, a number, a
// nested template that is checked on its own). New code should build markup with html``,
// which escapes everything. Each file may have at most its baseline count; convert sites
// and lower the number in html_raw_baseline.json, never raise it.

test('no new raw interpolation in innerHTML templates', () => {
  const baseline = JSON.parse(
    readFileSync(join(import.meta.dirname, 'html_raw_baseline.json'), 'utf8')
  ) as Record<string, number>;
  const over: string[] = [];
  for (const { file, text } of sources) {
    const raw = rawInterpolations(text);
    const allowed = baseline[file] ?? 0;
    if (raw.length > allowed) {
      over.push(
        `${file}: ${raw.length} raw interpolations (baseline ${allowed}). Build this markup with html\`\` from html_util. Raw: ${raw.slice(0, 8).join(' | ')}`
      );
    }
  }
  assert.deepEqual(over, []);
});

test('modules that render network data use html`` throughout', () => {
  for (const file of ['open_discovery.ts', 'qiqqa_web_browser.ts']) {
    const text = sources.find((s) => s.file === file)!.text;
    assert.equal(/\.innerHTML\s*\+?=\s*`/.test(text), false, `${file} must build markup with html\`\``);
    assert.equal(rawInterpolations(text).length, 0, file);
  }
});

test('the scanner flags a raw interpolation', () => {
  assert.deepEqual(rawInterpolations('el.innerHTML = `<b>${doc.title}</b>${escapeHtml(x)}${n}`;'), ['doc.title']);
  assert.deepEqual(rawInterpolations('el.innerHTML = `${a ? `<i>${b}</i>` : \'\'}`;'), ['b']);
});
