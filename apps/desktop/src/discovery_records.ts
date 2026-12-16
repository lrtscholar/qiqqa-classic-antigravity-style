// Optional project data. Keep the catalogue and guide out of the project store.
export type FindingKind = 'concept' | 'procedure' | 'comparison' | 'assumption' | 'analogy' | 'transfer';
export type DiscoveryMode = 'field' | FindingKind;
export interface Finding {
  id: string;
  kind: FindingKind;
  fieldId: number;
  title: string;
  tradition: string;
  reference: string;
  locator: string;
  url: string;
  docId: string;
  guideId: string;
  meaning: string;
  distinction: string;
  assumption: string;
  interpretation: string;
  transfer: string;
  limit: string;
  precedent: string;
  next: string;
  checked: boolean;
  date: string;
}

export interface SearchVisit {
  id: string;
  date: string;
  fieldId: number;
  mode: DiscoveryMode;
  query: string;
  coverage: string;
  next: string;
}

export interface Fieldbook {
  entries: Finding[];
  visits: SearchVisit[];
}

function rows(input: unknown, keys: string[], valid: (row: Record<string, unknown>) => boolean) {
  const ids = new Set<string>();
  return Array.isArray(input) && input.every(row => {
    if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id.trim() || ids.has(row.id)) return false;
    ids.add(row.id);
    return Number.isInteger(row.fieldId) && (row.fieldId === 0 || (row.fieldId >= 11 && row.fieldId <= 36))
      && keys.every(key => typeof row[key] === 'string') && valid(row);
  });
}

const kinds = ['concept', 'procedure', 'comparison', 'assumption', 'analogy', 'transfer'];
export function isFieldbook(value: unknown): value is Fieldbook {
  const b = value as Fieldbook | null;
  return !!b && rows(b.entries, ['date', 'title', 'tradition', 'reference', 'locator', 'url', 'docId', 'guideId',
    'meaning', 'distinction', 'assumption', 'interpretation', 'transfer', 'limit', 'precedent', 'next'],
    e => typeof e.checked === 'boolean' && typeof e.kind === 'string' && kinds.includes(e.kind))
    && rows(b.visits, ['date', 'query', 'coverage', 'next'], v => v.mode === 'field' ||
      (typeof v.mode === 'string' && kinds.includes(v.mode)));
}
