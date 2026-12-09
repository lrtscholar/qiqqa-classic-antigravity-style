// Pure Crossref-to-BibTeX mapping, kept free of DOM and PDF.js imports so it can be unit-tested.

export interface ScholarlySniffCandidate {
  title: string;
  authors: string;
  year: number | null;
  venue: string;
  doi: string | null;
  citekey: string;
  bibtex: string;
  source: string;
}

export const CROSSREF_TYPE_TO_BIBTEX: Record<string, string> = {
  'journal-article': 'article',
  'proceedings-article': 'inproceedings',
  'book-chapter': 'incollection',
  book: 'book',
  monograph: 'book',
  'edited-book': 'book',
  'reference-book': 'book',
  dissertation: 'phdthesis',
  report: 'techreport',
  'posted-content': 'misc',
  dataset: 'misc',
};

const BIBTEX_VENUE_FIELD: Record<string, string> = {
  article: 'journal',
  inproceedings: 'booktitle',
  incollection: 'booktitle',
  book: 'publisher',
  techreport: 'institution',
  phdthesis: 'school',
  misc: 'howpublished',
};

/** Maps one Crossref work to a candidate record. Missing fields stay empty; nothing is invented. */
export function crossrefItemToCandidate(
  it: {
    title?: string[];
    author?: { family?: string; given?: string }[];
    issued?: { 'date-parts'?: number[][] };
    'container-title'?: string[];
    publisher?: string;
    type?: string;
    DOI?: string;
  },
  usedKeys: Set<string>
): ScholarlySniffCandidate {
  const title = it.title?.[0]?.trim() ?? '';
  const authors = (it.author ?? [])
    .map((a) => (a.family && a.given ? `${a.family}, ${a.given}` : a.family || a.given || ''))
    .filter(Boolean)
    .join(' and ');
  const year = it.issued?.['date-parts']?.[0]?.[0] ?? null;
  const entryType = CROSSREF_TYPE_TO_BIBTEX[it.type ?? ''] ?? 'misc';
  const venue = it['container-title']?.[0] ?? (entryType === 'book' ? it.publisher ?? '' : '');
  const doi = it.DOI ?? null;
  const surname = (it.author?.[0]?.family ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
  const firstWord =
    title
      .toLowerCase()
      .normalize('NFKD')
      .split(/\s+/)
      .map((w) => w.replace(/[^a-z0-9]/g, ''))
      .find((w) => w.length > 3 && !['the', 'with', 'from', 'into', 'about', 'what', 'when', 'where'].includes(w)) ?? '';
  const base = `${surname || 'anon'}${year ?? ''}${firstWord}` || 'ref';
  let citekey = base;
  for (let n = 0; usedKeys.has(citekey); n++) citekey = `${base}${String.fromCharCode(97 + (n % 26))}`;
  usedKeys.add(citekey);
  const fields = [
    `  title = {${title}}`,
    authors ? `  author = {${authors}}` : '',
    venue ? `  ${BIBTEX_VENUE_FIELD[entryType] ?? 'journal'} = {${venue}}` : '',
    year ? `  year = {${year}}` : '',
    doi ? `  doi = {${doi}}` : '',
  ].filter(Boolean);
  const bibtex = `@${entryType}{${citekey},\n${fields.join(',\n')}\n}`;
  return {
    title: title || '(no title in Crossref record)',
    authors: authors.replace(/ and /g, '; '),
    year,
    venue,
    doi,
    citekey,
    bibtex,
    source: 'Crossref',
  };
}

