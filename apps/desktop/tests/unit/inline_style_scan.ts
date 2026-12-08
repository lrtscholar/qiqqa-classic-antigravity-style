// Counts inline style attributes per module: `style="..."` / `style='...'` in markup and
// setAttribute('style', ...). Each one keeps the desktop CSP from dropping
// style-src 'unsafe-inline'. Styles set from code through the CSSOM (el.style.x = ...,
// el.style.cssText = ...) are not governed by the CSP and are not counted.
//
// Refresh the baseline after removing some:
//   node --import ./tests/unit/register.mjs tests/unit/inline_style_scan.ts --write

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ATTR = /(?<![\w-])style\s*=\s*["']|setAttribute\(\s*['"]style['"]/g;

export function inlineStyleCounts(srcDir: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of readdirSync(srcDir).sort()) {
    if (!f.endsWith('.ts')) continue;
    const n = (readFileSync(join(srcDir, f), 'utf8').match(ATTR) ?? []).length;
    if (n) out[f] = n;
  }
  return out;
}

if (process.argv.includes('--write')) {
  const counts = inlineStyleCounts(join(import.meta.dirname, '../../src'));
  writeFileSync(join(import.meta.dirname, 'inline_style_baseline.json'), JSON.stringify(counts, null, 2) + '\n');
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(`inline style attributes: ${total} in ${Object.keys(counts).length} files`);
}
