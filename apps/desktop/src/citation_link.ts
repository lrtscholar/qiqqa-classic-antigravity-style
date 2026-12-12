import { findCitationKey, type CitationKeyRecord } from './citation_keys';

/** Shared logic for "link two papers as citing → cited": resolve what the user typed to a real library record. */
export interface CitationKeyDoc extends CitationKeyRecord {
  doi?: string | null;
  title: string;
}

/** Finds the library record a typed citekey or DOI names; null when the library has no such record. */
export function resolveCitationKey<T extends CitationKeyDoc>(docs: T[], typed: string): T | null {
  const q = typed.trim().replace(/^@/, '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  if (!q) return null;
  const match = findCitationKey(docs, q, true);
  if (match.doc !== null) return match.doc;
  if ('ambiguous' in match) return null;
  return docs.find((d) => (d.doi ?? '').trim().toLowerCase() === q.toLowerCase()) ?? null;
}

/** Checks both ends of a manual citation link and explains any problem in plain words. */
export function checkCitationLink<T extends CitationKeyDoc>(
  docs: T[],
  citingTyped: string,
  citedTyped: string
): { ok: true; citing: T; cited: T } | { ok: false; message: string } {
  const citing = resolveCitationKey(docs, citingTyped);
  const cited = resolveCitationKey(docs, citedTyped);
  const missing = [!citing ? `"${citingTyped.trim()}"` : '', !cited ? `"${citedTyped.trim()}"` : '']
    .filter(Boolean)
    .join(' and ');
  if (missing) {
    return {
      ok: false,
      message: `No link made: ${missing} is not a citekey or DOI in this library.`,
    };
  }
  if (citing!.id === cited!.id) {
    return { ok: false, message: 'No link made: a paper cannot cite itself.' };
  }
  return { ok: true, citing: citing!, cited: cited! };
}
