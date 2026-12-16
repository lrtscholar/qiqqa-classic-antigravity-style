// Keep row excerpts tied to their original papers through editing, preview
// and promotion. Empty means unverified. Missing means an ordinary memo.
import type { DbRowRecord, VaultNote } from './knowledge_types';

type Papers = NonNullable<VaultNote['capturedPapers']>;
type Sources = Pick<VaultNote, 'citationSource' | 'citationLibraryId' | 'capturedPapers'>;

function checked(papers: Papers): Papers {
  const owner = Array.isArray(papers) && papers[0]?.libraryId;
  if (!owner || typeof owner !== 'string' || !papers.every((p) => p?.libraryId === owner
    && typeof p.docId === 'string' && p.docId && typeof p.citekey === 'string')) return [];
  const result = new Map<string, Papers[number]>();
  for (const { libraryId, docId, citekey } of papers) {
    result.set(JSON.stringify([docId, citekey]), { libraryId, docId, citekey });
  }
  return [...result.values()];
}

export function memoSources(row: DbRowRecord): Sources | undefined {
  // Older rows have the generated heading but no trustworthy owner.
  if (row.memoPapers === undefined && !/^### Clipped excerpts — /m.test(row.notesMd)) return;
  const capturedPapers = checked(row.memoPapers ?? []);
  return { citationSource: 'snapshot', citationLibraryId: capturedPapers[0]?.libraryId, capturedPapers };
}

export function appendMemoSources(row: DbRowRecord, papers: Papers): void {
  const previous = memoSources(row)?.capturedPapers;
  // A later owned clip cannot give a foreign passage an identity. Nor can
  // the row title or new commentary tell us which paper a passage is from.
  row.memoPapers = previous?.length === 0 || papers.length === 0
    ? [] : checked([...(previous ?? []), ...papers]);
}
