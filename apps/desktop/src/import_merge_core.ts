// Re-importing without losing the user's edits (pure, unit-tested). An imported note or
// annotation keeps a hash of the values it was imported with. On the next import it is replaced
// only while its values still have that hash (nobody edited it in Folio). When only Folio's copy
// changed (Zotero's still has the hash) Folio's copy stays quietly; when both changed, or there
// is no hash to tell, Folio's copy is kept and reported as a conflict until the user picks
// "Use Zotero's version" or "Keep Folio's".

/** JSON with every object's keys sorted, so equal values always give the same text. */
function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/** A stable 64-bit hash (two FNV-1a passes with different seeds) of a value, as hex. */
export function stableHash(v: unknown): string {
  const text = canonicalJson(v);
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x01000193 ^ 0x2f) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/** `kept`: only Folio changed it since the last import, so Folio's copy stays (not a conflict). */
export type MergeOutcome = 'added' | 'updated' | 'unchanged' | 'kept' | 'conflict';

/** Why a conflict's Folio copy was kept: edited in Folio, or imported before hashes were kept. */
export type ConflictReason = 'edited' | 'no_fingerprint';

/** The reason for a conflict, from the hash the last import left (none: an older import). */
export function conflictReason(storedHash: string | undefined): ConflictReason {
  return storedHash === undefined ? 'no_fingerprint' : 'edited';
}

/**
 * Decides what a re-import does with one record. `hashOf` reads the values that count (the ones
 * a user can edit); `storedHash` is what the last import left on Folio's copy.
 */
export function mergeImported<T>(
  current: T | undefined,
  storedHash: string | undefined,
  incoming: T,
  hashOf: (x: T) => string
): MergeOutcome {
  if (current === undefined) return 'added';
  const now = hashOf(current);
  const next = hashOf(incoming);
  if (now === next) return 'unchanged';
  if (storedHash !== undefined && storedHash === now) return 'updated';
  // Edited in Folio while Zotero's value is what was imported: nothing new to apply.
  if (storedHash !== undefined && storedHash === next) return 'kept';
  // Edited on both sides (or imported before hashes were kept, so there is no way to tell).
  return 'conflict';
}

/** The parts of a vault note an import sets and a user may edit. */
export function noteImportHash(n: { title: string; folder: string; body: string; frontmatter: { tags: string[] } }): string {
  return stableHash({ title: n.title, folder: n.folder, body: n.body, tags: n.frontmatter.tags });
}

/** The parts of a highlight an import sets and a user may edit. */
export function highlightImportHash(h: { text: string; comment: string; color: string; tags: string[]; style?: string }): string {
  return stableHash({ text: h.text, comment: h.comment, color: h.color, tags: h.tags, style: h.style ?? 'highlight' });
}

/** The parts of a box note an import sets and a user may edit. */
export function boxImportHash(b: { text: string; color: string; tags: string[]; page: number; left: number; top: number; width: number; height: number }): string {
  return stableHash({ text: b.text, color: b.color, tags: b.tags, page: b.page, left: b.left, top: b.top, width: b.width, height: b.height });
}
