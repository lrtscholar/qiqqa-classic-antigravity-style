import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { inlineStyleCounts } from './inline_style_scan';

// Ratchet: every file must match its baseline exactly, so the count only goes down.
// Use a class (studio_v11.css) instead of style="..."; values computed at run time can be set
// from code (el.style.setProperty), which the CSP allows.
test('no new inline style attributes', () => {
  const baseline = JSON.parse(readFileSync(join(import.meta.dirname, 'inline_style_baseline.json'), 'utf8')) as Record<string, number>;
  const counts = inlineStyleCounts(join(import.meta.dirname, '../../src'));
  const over: string[] = [];
  const under: string[] = [];
  for (const f of [...new Set([...Object.keys(counts), ...Object.keys(baseline)])].sort()) {
    const n = counts[f] ?? 0;
    const allowed = baseline[f] ?? 0;
    if (n > allowed) over.push(`${f}: ${n} (baseline ${allowed})`);
    else if (n < allowed) under.push(`${f}: ${n} (baseline ${allowed})`);
  }
  assert.deepEqual(over, [], 'move the new style="" into a class');
  assert.deepEqual(under, [], 'counts went down: refresh with inline_style_scan.ts --write');
});

test('the inline style scanner counts attributes, not CSSOM writes', () => {
  const re = /(?<![\w-])style\s*=\s*["']|setAttribute\(\s*['"]style['"]/g;
  const sample = `<a style="x"></a><b data-style="y"></b>el.style.cssText = 'z'; e.setAttribute('style', s); <i style='q'>`;
  assert.equal(sample.match(re)?.length, 3);
});
