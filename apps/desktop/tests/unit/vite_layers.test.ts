import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// vite.config.ts puts the statically imported shell into layered chunks (shell-text → shell-core →
// shell-services → shell-reader / shell-views). A chunk that imports from a higher layer, or a
// layered module that imports a module with no layer (Rollup then places it wherever it likes),
// can create circular chunks that crash boot with "Cannot access X before initialization".

const ROOT = join(import.meta.dirname, '..', '..');
const SRC = join(ROOT, 'src');

export function parseLayers(config: string): [string, string[]][] {
  const out: [string, string[]][] = [];
  for (const m of config.matchAll(/\['(shell-[a-z]+)',\s*\[([\s\S]*?)\]\]/g)) {
    out.push([m[1], [...m[2].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1])]);
  }
  return out;
}

/** Local modules a source file loads at runtime (type-only and dynamic imports excluded). */
export function runtimeImports(source: string): string[] {
  const out = new Set<string>();
  const re = /^(import|export)\s+(?!type\b)([\s\S]*?)\s*from\s+'\.\/([a-z0-9_]+)';|^import\s+'\.\/([a-z0-9_]+)';/gm;
  for (const m of source.matchAll(re)) {
    if (m[4]) {
      out.add(m[4]);
      continue;
    }
    const body = m[2].trim();
    if (m[1] === 'import' && body.startsWith('{') && body.endsWith('}')) {
      const specs = body
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (specs.length > 0 && specs.every((s) => s.startsWith('type '))) continue;
    }
    out.add(m[3]);
  }
  return [...out];
}

test('runtimeImports skips type-only and dynamic imports', () => {
  const src = [
    "import type { A } from './a';",
    "import { type B, type C } from './b';",
    "import { d, type E } from './d';",
    "import * as f from './f';",
    "export * from './g';",
    "export type { H } from './h';",
    "import './side';",
    "const lazy = () => import('./lazy');",
  ].join('\n');
  assert.deepEqual(runtimeImports(src).sort(), ['d', 'f', 'g', 'side']);
});

test('vite layers are acyclic and cover every module a layered module imports', () => {
  const layers = parseLayers(readFileSync(join(ROOT, 'vite.config.ts'), 'utf8'));
  assert.ok(layers.length >= 4, 'expected the shell-* layers in vite.config.ts');
  const rank = new Map<string, number>();
  const problems: string[] = [];
  layers.forEach(([name, mods], i) => {
    for (const mod of mods) {
      if (rank.has(mod)) problems.push(`${mod} is listed in more than one layer (${name})`);
      rank.set(mod, i);
      if (!existsSync(join(SRC, `${mod}.ts`))) problems.push(`${name} lists ${mod}, but src/${mod}.ts does not exist`);
    }
  });
  for (const [mod, r] of rank) {
    const file = join(SRC, `${mod}.ts`);
    if (!existsSync(file)) continue;
    for (const dep of runtimeImports(readFileSync(file, 'utf8'))) {
      if (!existsSync(join(SRC, `${dep}.ts`))) continue;
      const depRank = rank.get(dep);
      if (depRank === undefined) problems.push(`${mod} (${layers[r][0]}) imports ${dep}, which has no layer`);
      else if (depRank > r) problems.push(`${mod} (${layers[r][0]}) imports ${dep} from a higher layer (${layers[depRank][0]})`);
    }
  }
  assert.deepEqual(problems, []);
});
