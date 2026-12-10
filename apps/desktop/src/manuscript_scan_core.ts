// Manuscript scanning (pure, unit-tested): lists the citekeys a LaTeX .aux file, a LaTeX source or a
// Markdown/Pandoc manuscript cites, and matches them against the library.

import { citeIdOf } from './csl_items_core';

export type ManuscriptKind = 'aux' | 'latex' | 'markdown';

export interface ScannedKey {
  key: string;
  count: number;
}

export interface KeyMatch {
  key: string;
  docId: string | null;
  /** True when only a case-insensitive match was found. */
  caseMismatch: boolean;
  ambiguous?: true;
}

/** Picks the parser from the file name, falling back to the content. */
export function detectManuscriptKind(fileName: string, text: string): ManuscriptKind {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (ext === 'aux') return 'aux';
  if (ext === 'tex' || ext === 'ltx') return 'latex';
  if (['md', 'markdown', 'qmd', 'rmd', 'txt', 'typ'].includes(ext)) return 'markdown';
  if (/\\(citation|abx@aux@cite)\{/.test(text)) return 'aux';
  if (/\\(documentclass|begin\{document\}|cite[a-z]*\{)/.test(text)) return 'latex';
  return 'markdown';
}

function bump(out: Map<string, number>, key: string) {
  const k = key.trim();
  if (!k || k === '*') return;
  out.set(k, (out.get(k) ?? 0) + 1);
}

function toList(m: Map<string, number>): ScannedKey[] {
  return [...m].map(([key, count]) => ({ key, count }));
}

/** Keys from a LaTeX .aux file (BibTeX \citation and biblatex \abx@aux@cite lines). */
export function parseAuxKeys(text: string): ScannedKey[] {
  const out = new Map<string, number>();
  for (const m of text.matchAll(/\\citation\{([^}]*)\}/g)) for (const k of m[1].split(',')) bump(out, k);
  // biblatex: \abx@aux@cite{<refsection>}{<key>} (current) or \abx@aux@cite{<key>} (older).
  for (const m of text.matchAll(/\\abx@aux@cite(?:\{(\d+)\})?\{([^}]*)\}/g)) bump(out, m[2]);
  return toList(out);
}

const CITE_CMD = /\\(?:[A-Za-z]*cite[A-Za-z]*|nocite)\*?((?:\s*(?:\[[^\]]*\]|\([^)]*\)))*)\s*\{([^}]*)\}/g;

/** Keys from LaTeX source (\cite, \citep, \parencite, \autocite, \textcite, \nocite and friends). */
export function parseLatexKeys(text: string): ScannedKey[] {
  const out = new Map<string, number>();
  const noComments = text.replace(/(^|[^\\])%.*$/gm, '$1');
  for (const m of noComments.matchAll(CITE_CMD)) for (const k of m[2].split(',')) bump(out, k);
  // Multicite commands: \autocites[..][..]{a}[..][..]{b}
  for (const m of noComments.matchAll(/\\[A-Za-z]*cites\*?((?:\s*(?:\[[^\]]*\]|\([^)]*\)))*\s*\{[^}]*\})+/g)) {
    const keys = [...m[0].matchAll(/\{([^}]*)\}/g)].slice(1).map((x) => x[1]);
    for (const group of keys) for (const k of group.split(',')) bump(out, k);
  }
  return toList(out);
}

/** Keys from Markdown with Pandoc citations ([@a; @b, p. 3], @a in text, -@a, @{key}). */
export function parseMarkdownKeys(text: string): ScannedKey[] {
  const out = new Map<string, number>();
  const stripped = text
    .replace(/^(```|~~~)[\s\S]*?^\1\s*$/gm, '')
    .replace(/`[^`\n]*`/g, '')
    // Link targets such as mailto: and URLs hold @ that are not citations.
    .replace(/\]\([^)]*\)/g, ']')
    .replace(/<[^>\s]+@[^>\s]+>/g, '');
  for (const m of stripped.matchAll(/(^|[^A-Za-z0-9_.@])-?@(?:\{([^}]+)\}|([A-Za-z0-9_][A-Za-z0-9_:.#$%&+?<>~/-]*))/g)) {
    const key = (m[2] ?? m[3] ?? '').replace(/[.:,;?!/~#$%&+<>-]+$/, '');
    bump(out, key);
  }
  return toList(out);
}

export function scanManuscriptKeys(text: string, fileName = ''): { kind: ManuscriptKind; keys: ScannedKey[] } {
  const kind = detectManuscriptKind(fileName, text);
  const keys = kind === 'aux' ? parseAuxKeys(text) : kind === 'latex' ? parseLatexKeys(text) : parseMarkdownKeys(text);
  return { kind, keys };
}

/** Matches scanned keys to library records by citekey (exact first, then ignoring case). */
export function matchKeysToLibrary(keys: ScannedKey[], docs: { id: string; citekey: string }[]): KeyMatch[] {
  const exact = new Map<string, string | null>();
  const folded = new Map<string, string | null>();
  for (const d of docs) {
    const k = citeIdOf(d);
    exact.set(k, exact.has(k) ? null : d.id);
    const lower = k.toLowerCase();
    folded.set(lower, folded.has(lower) ? null : d.id);
  }
  return keys.map(({ key }) => {
    const hit = exact.get(key);
    if (hit !== undefined) return hit === null
      ? { key, docId: null, caseMismatch: false, ambiguous: true }
      : { key, docId: hit, caseMismatch: false };
    const loose = folded.get(key.toLowerCase());
    if (loose === null) return { key, docId: null, caseMismatch: false, ambiguous: true };
    return { key, docId: loose ?? null, caseMismatch: !!loose };
  });
}

/** A tag name for the cited set, e.g. "cited: thesis.aux". */
export function citedTagName(fileName: string): string {
  const base = (fileName.split(/[\\/]/).pop() || 'manuscript').trim();
  return `cited: ${base}`.slice(0, 80);
}
