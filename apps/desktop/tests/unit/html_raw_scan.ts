// Finds raw interpolations in templates assigned to innerHTML / outerHTML / insertAdjacentHTML.
// Used by html_safety.test.ts. To refresh the baseline after converting sites:
//   node --import ./tests/unit/register.mjs tests/unit/html_raw_scan.ts --write
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SAFE_EXPR = /^(escapeHtml|esc|escAttr|html|fmtNum|Number|Math\.\w+)\s*\(/;

function isSafeExpr(raw: string): boolean {
  const e = raw.trim();
  if (SAFE_EXPR.test(e)) return true;
  if (/^(['"])[^'"]*\1$/.test(e) || /^-?\d+(\.\d+)?$/.test(e)) return true;
  if (e.startsWith('`')) return true;
  if (/\.(length|size|toFixed\([^)]*\))$/.test(e)) return true;
  if (/^(idx|i|j|k|n|count|index|page|pageNum|r)$/.test(e)) return true;
  const t = e.match(/^[^?]+\?\s*([\s\S]+?)\s*:\s*([\s\S]+)$/);
  if (t && [t[1], t[2]].every((x) => /^(['"`]|\d)/.test(x.trim()) || isSafeExpr(x))) return true;
  if (/\.map\(/.test(e) && /\.join\(/.test(e)) return true;
  return false;
}

function skipString(s: string, i: number): number {
  const q = s[i];
  i++;
  while (i < s.length && s[i] !== q) {
    if (s[i] === '\\') i++;
    i++;
  }
  return i + 1;
}

/** Walks the template starting at s[i] === '`'; pushes raw expressions; returns closing index. */
function walkTemplate(s: string, i: number, raw: string[]): number {
  let j = i + 1;
  while (j < s.length) {
    const c = s[j];
    if (c === '\\') {
      j += 2;
      continue;
    }
    if (c === '`') return j;
    if (c === '$' && s[j + 1] === '{') {
      let k = j + 2;
      let depth = 1;
      const start = k;
      while (k < s.length && depth > 0) {
        const ch = s[k];
        if (ch === '`') {
          k = walkTemplate(s, k, raw) + 1;
          continue;
        }
        if (ch === "'" || ch === '"') {
          k = skipString(s, k);
          continue;
        }
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
        k++;
      }
      const expr = s.slice(start, k - 1);
      if (!isSafeExpr(expr)) raw.push(expr.replace(/\s+/g, ' ').trim());
      j = k;
      continue;
    }
    j++;
  }
  return j;
}

export function rawInterpolations(text: string): string[] {
  const raw: string[] = [];
  const re = /(?:\.innerHTML\s*\+?=|\.outerHTML\s*=|insertAdjacentHTML\([^,]+,)\s*`/g;
  for (const m of text.matchAll(re)) walkTemplate(text, m.index + m[0].length - 1, raw);
  return raw;
}

if (process.argv.includes('--write')) {
  const src = join(import.meta.dirname, '../../src');
  const counts: Record<string, number> = {};
  for (const f of readdirSync(src).filter((x) => x.endsWith('.ts')).sort()) {
    const n = rawInterpolations(readFileSync(join(src, f), 'utf8')).length;
    if (n) counts[f] = n;
  }
  writeFileSync(join(import.meta.dirname, 'html_raw_baseline.json'), JSON.stringify(counts, null, 2) + '\n');
  console.log(`${Object.values(counts).reduce((a, b) => a + b, 0)} raw interpolations in ${Object.keys(counts).length} files`);
}
