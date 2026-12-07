// Fails when any npm package that ships in the app (non-dev entries of package-lock.json)
// has a licence outside the permissive allow-list. Run: npm run check:licenses
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ALLOWED = new Set(['MIT', 'Apache-2.0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Zlib', 'CC0-1.0', 'Unlicense', 'BlueOak-1.0.0']);

/** True when an SPDX expression is satisfiable with allowed licences (OR picks any; AND needs all). */
export function spdxAllowed(expr) {
  if (!expr) return false;
  const clean = expr.replace(/[()]/g, ' ').trim();
  return clean
    .split(/\s+OR\s+/)
    .some((alt) => alt.split(/\s+AND\s+/).every((id) => ALLOWED.has(id.trim())));
}

const lockPath = fileURLToPath(new URL('../package-lock.json', import.meta.url));
const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
const bad = [];
let checked = 0;
for (const [path, meta] of Object.entries(lock.packages ?? {})) {
  if (!path || meta.dev || meta.devOptional) continue;
  checked += 1;
  if (!spdxAllowed(meta.license)) bad.push(`${path.replace(/^.*node_modules\//, '')}: ${meta.license ?? 'no licence field'}`);
}
if (bad.length) {
  console.error(`Licence check failed for ${bad.length} shipped npm package(s):\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`Licence check passed: ${checked} shipped npm packages, all permissive.`);
