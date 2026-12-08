import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { SafeHtml, escapeHtml, html, rawHtml, safeUrl } from '../../src/html_util';
import { booleanAttributeValues, scanSnippet, scanSources } from './html_raw_scan';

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

// ---- Ratchets on raw markup ------------------------------------------------------------------
//
// html_raw_scan.ts uses the TypeScript checker. It counts, per file:
//   raw          `${...}` values inside any HTML-looking untagged template (wherever it lives,
//                including string-returning helpers) whose value is not provably safe: not
//                escaped, not a number/boolean/enum, not SafeHtml, not a nested checked template.
//                Consts are judged by their initializer and calls to functions in src/ by what
//                they return, with each parameter as safe as the argument passed for it.
//   assignments  innerHTML / outerHTML writes and insertAdjacentHTML calls that do not go
//                through setHtml(el, html``...), fixed strings and '' clears included (clear
//                with el.replaceChildren()), so the total matches a grep of src/.
// New code builds markup with html`` and writes it with setHtml. Each file must match its
// baseline exactly: going over fails, and going under fails until the baseline is lowered
// (node --import ./tests/unit/register.mjs tests/unit/html_raw_scan.ts --write), so the
// numbers only ever go down.

const scan = scanSources(SRC);

interface Baseline {
  raw: Record<string, number>;
  assignments: Record<string, number>;
}
const baseline = JSON.parse(
  readFileSync(join(import.meta.dirname, 'html_raw_baseline.json'), 'utf8')
) as Baseline;

function ratchet(kind: keyof Baseline, advice: string): void {
  const over: string[] = [];
  const under: string[] = [];
  const files = new Set([...scan.keys(), ...Object.keys(baseline[kind])]);
  for (const file of [...files].sort()) {
    const found = scan.get(file)?.[kind] ?? [];
    const allowed = baseline[kind][file] ?? 0;
    if (found.length > allowed) {
      over.push(`${file}: ${found.length} (baseline ${allowed}). ${advice} Found: ${found.slice(0, 8).join(' | ')}`);
    } else if (found.length < allowed) {
      under.push(`${file}: ${found.length} (baseline ${allowed})`);
    }
  }
  assert.deepEqual(over, []);
  assert.deepEqual(under, [], 'counts went down: lower html_raw_baseline.json with html_raw_scan.ts --write');
}

test('no new raw interpolation in HTML templates', () => {
  ratchet('raw', 'Build this markup with html`` from html_util.');
});

test('no new raw innerHTML writes', () => {
  ratchet('assignments', 'Write markup with setHtml(el, html`...`) from html_util.');
});

test('the innerHTML write count matches a plain text search of src/', () => {
  // Every .innerHTML/.outerHTML write and insertAdjacentHTML call outside html_util.ts (which
  // implements setHtml) is a counted write, so a grep and the baseline agree.
  const grep = (dir: string): number =>
    readdirSync(dir, { withFileTypes: true }).reduce((n, e) => {
      const full = join(dir, e.name);
      if (e.isDirectory()) return n + grep(full);
      if (!e.name.endsWith('.ts') || full === join(SRC, 'html_util.ts')) return n;
      const text = readFileSync(full, 'utf8');
      return n + (text.match(/\.(?:inner|outer)HTML\s*\+?=(?!=)|\.insertAdjacentHTML\s*\(/g) ?? []).length;
    }, 0);
  const counted = Object.values(baseline.assignments).reduce((a, b) => a + b, 0);
  assert.equal(grep(SRC), counted);
});

test('html`` attribute values are never bare booleans (html`` renders true/false as nothing)', () => {
  assert.deepEqual(booleanAttributeValues(SRC), [], 'write String(flag) or flag ? "true" : "false"');
});

test('modules that render network data use html`` throughout', () => {
  for (const file of ['open_discovery.ts', 'qiqqa_web_browser.ts']) {
    const counts = scan.get(file)!;
    assert.deepEqual(counts.raw, [], file);
    assert.deepEqual(counts.assignments, [], file);
  }
});

test('the scanner flags raw values and follows helpers', () => {
  const s = (code: string) => scanSnippet(code);
  // Plain and nested templates, escaped and numeric values.
  assert.deepEqual(
    s('declare const doc: { title: string }; declare const x: string; declare const n: number; declare const el: HTMLElement; declare function escapeHtml(v: string): string;\nel.innerHTML = `<b>${doc.title}</b>${escapeHtml(x)}${n}`;'),
    { raw: ['doc.title'], assignments: ['el.innerHTML = `<b>${doc.title}</b>${escapeHtml(x)}${n}`'] }
  );
  // A string-returning helper is scanned where it is written.
  assert.deepEqual(
    s('declare const t: string;\nfunction row(): string { return `<td>${t}</td>`; }').raw,
    ['t']
  );
  // .map(...).join(...) is only safe when the callback returns safe values.
  assert.deepEqual(
    s('declare const xs: string[];\nconst a = `<ul>${xs.map((x) => `<li>${x}</li>`).join("")}</ul>`;').raw,
    ['x']
  );
  assert.deepEqual(
    s('declare const ns: number[];\nconst a = `<ul>${ns.map((x) => `<li>${x}</li>`).join("")}</ul>`;').raw,
    []
  );
  // Consts and called functions are followed; parameters take the safety of each call's argument.
  const decls =
    'declare const d: { title: string }; declare function escapeHtml(v: string): string;\n' +
    'const end = (s: string) => (s.endsWith(".") ? s : `${s}.`);\n' +
    'const safeT = escapeHtml(d.title); const rawT = d.title;\n';
  assert.deepEqual(s(decls + 'const a = `<b>${end(safeT)}</b>`;').raw, []);
  assert.deepEqual(s(decls + 'const a = `<b>${safeT}</b><i>${rawT}</i>`;').raw, ['rawT']);
  assert.deepEqual(
    s(decls + 'const a = `<b>${end(safeT)}</b>`;\nconst b = `<i>${end(d.title)}</i>`;').raw,
    ['end(d.title)']
  );
  assert.deepEqual(
    s(decls + 'const b = `<i>${end(d.title)}</i>`;\nconst a = `<b>${end(safeT)}</b>`;').raw,
    ['end(d.title)']
  );
  // A let can be reassigned, so it is judged by its type alone.
  assert.deepEqual(s(decls + 'let v = safeT;\nconst a = `<b>${v}</b>`;').raw, ['v']);
  // Every innerHTML/outerHTML write and insertAdjacentHTML call counts, fixed strings too;
  // setHtml does not.
  assert.deepEqual(
    s('declare const el: HTMLElement; declare const m: string;\nel.innerHTML = m;\nel.innerHTML = "";\nel.insertAdjacentHTML("beforeend", m);').assignments.length,
    3
  );
});
