/** Keys shared by citations, the Writer and links to library records. */
export interface CitationKeyRecord {
  id: string;
  citekey: string;
  /** The shortened key an older desktop version displayed for this native record. */
  legacyNativeCitekey?: string;
}

export function citeIdOf(doc: CitationKeyRecord): string {
  return doc.citekey?.trim() || doc.id;
}

/** Expose old aliases only in collections of records that can detect a prefix collision. */
export function nativeCitationKeys(id: string, storedKey: string | null, completeLibrary: boolean): Pick<CitationKeyRecord, 'citekey' | 'legacyNativeCitekey'> {
  const citekey = storedKey?.trim() || id;
  const legacyNativeCitekey = id.slice(0, 12);
  return completeLibrary && citekey === id && legacyNativeCitekey !== id ? { citekey, legacyNativeCitekey } : { citekey };
}

export type CitationKeyMatch<T> =
  | { doc: T; caseMismatch: boolean; legacyAlias?: true }
  | { doc: null; ambiguous?: true };

type KeyEntry<T> = { key: string; doc: T };
type KeyIndex<T> = Map<string, KeyEntry<T> | null>;

function indexKey<T extends CitationKeyRecord>(index: KeyIndex<T>, lookupKey: string, key: string, doc: T): void {
  const current = index.get(lookupKey);
  if (current === undefined) index.set(lookupKey, { key, doc });
  else if (current?.doc.id !== doc.id) index.set(lookupKey, null);
}

/** Current keys win, with exact case first. A legacy prefix must be unique even ignoring case. */
export function buildCitationKeyLookup<T extends CitationKeyRecord>(
  docs: readonly T[], includeDocumentIds = false,
): (key: string) => CitationKeyMatch<T> {
  const exact: KeyIndex<T> = new Map();
  const folded: KeyIndex<T> = new Map();
  const ids: KeyIndex<T> = new Map();
  const legacy: KeyIndex<T> = new Map();
  for (const doc of docs) {
    const key = citeIdOf(doc);
    indexKey(exact, key, key, doc);
    indexKey(folded, key.toLowerCase(), key, doc);
    if (includeDocumentIds) indexKey(ids, doc.id.toLowerCase(), doc.id, doc);
    const alias = doc.legacyNativeCitekey;
    if (alias) indexKey(legacy, alias.toLowerCase(), alias, doc);
  }
  return (key) => {
    const lower = key.toLowerCase();
    let primary = exact.get(key);
    if (primary === undefined) primary = folded.get(lower);
    if (primary === undefined) primary = ids.get(lower);
    if (primary === null) return { doc: null, ambiguous: true };
    if (primary) return { doc: primary.doc, caseMismatch: primary.key !== key };
    const alias = legacy.get(lower);
    if (alias === null) return { doc: null, ambiguous: true };
    if (alias) return { doc: alias.doc, caseMismatch: alias.key !== key, legacyAlias: true };
    return { doc: null };
  };
}

/** Single-key lookup without indexing unrelated records. Prefer the index for a batch of keys. */
export function findCitationKey<T extends CitationKeyRecord>(
  docs: readonly T[], key: string, includeDocumentIds = false,
): CitationKeyMatch<T> {
  const lower = key.toLowerCase();
  const candidates = docs.filter((doc) => citeIdOf(doc).toLowerCase() === lower ||
    (includeDocumentIds && doc.id.toLowerCase() === lower) || doc.legacyNativeCitekey?.toLowerCase() === lower);
  return buildCitationKeyLookup(candidates, includeDocumentIds)(key);
}
