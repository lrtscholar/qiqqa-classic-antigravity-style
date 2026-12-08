import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// A promise failure dropped with `.catch(() => {})` (or `undefined` / `null`) hides failures from the
// user. Each one must say on the two lines above it why dropping it is safe, or report the error.
test('every swallowed promise failure explains itself', () => {
  const dir = join(import.meta.dirname, '../../src');
  const offenders: string[] = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
    const lines = readFileSync(join(dir, f), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/\.catch\(\s*\(\)\s*=>\s*(\{\s*\}|undefined|null|void 0)\s*\)/.test(line)) return;
      const above = lines.slice(Math.max(0, i - 2), i).join('\n');
      if (!/\/\/|\/\*/.test(above)) offenders.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, [], `Report these failures or explain why they are safe to drop:\n${offenders.join('\n')}`);
});
