// Identifier lookup core: recognise DOI / ISBN / PMID / arXiv identifiers, build the open API
// request for each, normalise the replies, and compute the field-by-field merge between the
// record in the library and the record found. Pure (no DOM, no network), unit-tested in Node.

import { cslItemToRecord, type ParsedBibRecord } from './bib_formats';
import { doiUrl } from './doi_url';

export type IdentifierKind = 'doi' | 'isbn' | 'pmid' | 'arxiv';

export interface ClassifiedIdentifier {
  kind: IdentifierKind;
  value: string;
}

export const IDENTIFIER_LABELS: Record<IdentifierKind, string> = {
  doi: 'DOI',
  isbn: 'ISBN',
  pmid: 'PubMed ID',
  arxiv: 'arXiv ID',
};

/** ISBN-10 or ISBN-13 with a valid check digit; returns the digits (and X) or null. */
export function normalizeIsbn(raw: string): string | null {
  const s = raw.replace(/^isbn(?:-1[03])?:?\s*/i, '').replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += (s[i] === 'X' ? 10 : Number(s[i])) * (10 - i);
    return sum % 11 === 0 ? s : null;
  }
  if (/^97[89]\d{10}$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 13; i++) sum += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
    return sum % 10 === 0 ? s : null;
  }
  return null;
}

/** Recognises what the user typed or pasted (URLs and prefixes such as "doi:" are accepted). */
export function classifyIdentifier(input: string): ClassifiedIdentifier | null {
  const raw = input.trim();
  if (!raw) return null;
  const doi = /(10\.\d{4,9}\/[^\s"<>]+)/i.exec(decodeURIComponent(raw));
  if (doi && !/arxiv\.org\/abs/i.test(raw)) {
    const v = doi[1].replace(/[.,;)]+$/, '');
    const ax = /^10\.48550\/arxiv\.(.+)$/i.exec(v);
    return ax ? { kind: 'arxiv', value: ax[1] } : { kind: 'doi', value: v };
  }
  const arxiv =
    /(?:arxiv(?:\.org\/(?:abs|pdf))?[:/]\s*)?(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+(?:\.[A-Z]{2})?\/\d{7}(?:v\d+)?)(?:\.pdf)?$/i.exec(raw);
  if (arxiv && (/arxiv/i.test(raw) || /^\d{4}\.\d{4,5}(v\d+)?$/.test(raw))) return { kind: 'arxiv', value: arxiv[1] };
  // A PMID needs its prefix or PubMed URL unless it is a bare 6–8 digit number; shorter bare
  // numbers (page counts, years, volume numbers) are far more likely to be something else.
  const pmid = /^(?:pmid:?\s*|https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/)(\d{1,8})\/?$/i.exec(raw) ?? /^(\d{6,8})$/.exec(raw);
  if (pmid) return { kind: 'pmid', value: pmid[1] };
  const isbn = normalizeIsbn(raw);
  if (isbn) return { kind: 'isbn', value: isbn };
  return null;
}

/** The open API request for an identifier (all hosts are on the desktop allow-list). */
export function lookupRequest(id: ClassifiedIdentifier): { url: string; accept?: string } {
  switch (id.kind) {
    case 'doi':
      return { url: doiUrl(id.value), accept: 'application/vnd.citationstyles.csl+json' };
    case 'arxiv':
      return { url: `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id.value)}` };
    case 'pmid':
      return { url: `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${id.value}` };
    case 'isbn':
      return { url: `https://openlibrary.org/api/books?bibkeys=ISBN:${id.value}&format=json&jscmd=data` };
  }
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function parseArxivEntry(xml: string): ParsedBibRecord | null {
  const entry = xml.split(/<entry>/)[1]?.split('</entry>')[0];
  if (!entry) return null;
  const tag = (t: string) => decodeEntities((new RegExp('<' + t + '[^>]*>([\\s\\S]*?)</' + t + '>').exec(entry)?.[1] ?? '').replace(/\s+/g, ' ').trim());
  const title = tag('title');
  if (!title || /^Error$/i.test(title)) return null;
  const id = tag('id');
  const doi = /<arxiv:doi[^>]*>([^<]+)</.exec(entry)?.[1]?.trim() ?? '';
  const journalRef = /<arxiv:journal_ref[^>]*>([^<]+)</.exec(entry)?.[1]?.trim() ?? '';
  const arxivId = /abs\/([^\s<]+?)(v\d+)?$/.exec(id)?.[1] ?? '';
  return {
    title,
    authors: Array.from(entry.matchAll(/<author>\s*<name>([^<]+)<\/name>/g), (m) => decodeEntities(m[1].trim())),
    year: Number(tag('published').slice(0, 4)) || null,
    venue: journalRef || (arxivId ? `arXiv:${arxivId}` : 'arXiv'),
    doi: doi || (arxivId ? `10.48550/arXiv.${arxivId}` : ''),
    abstract_text: tag('summary'),
    entryType: 'article',
    url: id || undefined,
    keywords: Array.from(entry.matchAll(/<category[^>]*term="([^"]+)"/g), (m) => m[1]),
  };
}

export function parsePubmedEsummary(json: unknown, pmid: string): ParsedBibRecord | null {
  const r = (json as { result?: Record<string, unknown> })?.result?.[pmid] as
    | {
        title?: string;
        authors?: { name: string; authtype?: string }[];
        pubdate?: string;
        fulljournalname?: string;
        source?: string;
        volume?: string;
        issue?: string;
        pages?: string;
        articleids?: { idtype: string; value: string }[];
        error?: string;
      }
    | undefined;
  if (!r || r.error || !r.title) return null;
  return {
    title: decodeEntities(r.title).replace(/\.$/, ''),
    authors: (r.authors ?? []).filter((a) => !a.authtype || a.authtype === 'Author').map((a) => a.name),
    year: Number((r.pubdate ?? '').slice(0, 4)) || null,
    venue: r.fulljournalname || r.source || '',
    doi: r.articleids?.find((a) => a.idtype === 'doi')?.value ?? '',
    abstract_text: '',
    entryType: 'article',
    volume: r.volume || undefined,
    issue: r.issue || undefined,
    pages: r.pages ? r.pages.replace(/-/g, '–') : undefined,
    pmid,
  };
}

export function parseOpenLibraryBooks(json: unknown, isbn: string): ParsedBibRecord | null {
  const b = (json as Record<string, unknown>)?.[`ISBN:${isbn}`] as
    | {
        title?: string;
        subtitle?: string;
        authors?: { name: string }[];
        publish_date?: string;
        publishers?: { name: string }[];
        number_of_pages?: number;
        url?: string;
        subjects?: { name: string }[];
      }
    | undefined;
  if (!b?.title) return null;
  return {
    title: b.subtitle ? `${b.title}: ${b.subtitle}` : b.title,
    authors: (b.authors ?? []).map((a) => a.name),
    year: Number(/(\d{4})/.exec(b.publish_date ?? '')?.[1]) || null,
    venue: '',
    doi: '',
    abstract_text: '',
    entryType: 'book',
    publisher: b.publishers?.[0]?.name,
    isbn,
    url: b.url,
    keywords: (b.subjects ?? []).slice(0, 6).map((s) => s.name),
  };
}

/** Normalises the reply body for an identifier into one record, or null when nothing was found. */
export function parseLookupReply(id: ClassifiedIdentifier, body: string): ParsedBibRecord | null {
  if (id.kind === 'arxiv') {
    const r = parseArxivEntry(body);
    return r ? { ...r } : null;
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  if (id.kind === 'doi') {
    const r = json && typeof json === 'object' ? cslItemToRecord(json as Record<string, unknown>) : null;
    return r ? { ...r, doi: r.doi || id.value } : null;
  }
  if (id.kind === 'pmid') return parsePubmedEsummary(json, id.value);
  return parseOpenLibraryBooks(json, id.value);
}

// ---------------------------------------------------------------------------- merge

export type MergeField = 'title' | 'authors' | 'year' | 'venue' | 'doi' | 'volume' | 'issue' | 'pages' | 'publisher' | 'abstract';

export const MERGE_FIELD_LABELS: Record<MergeField, string> = {
  title: 'Title',
  authors: 'Authors',
  year: 'Year',
  venue: 'Journal / venue',
  doi: 'DOI',
  volume: 'Volume',
  issue: 'Issue',
  pages: 'Pages',
  publisher: 'Publisher',
  abstract: 'Abstract',
};

export type MergeValues = Record<MergeField, string>;

export interface MergeRow {
  field: MergeField;
  current: string;
  found: string;
  /** Same text after normalising case, spacing and punctuation. */
  same: boolean;
  /** Default choice: take the found value when the library has none. */
  useFound: boolean;
}

export function recordToMergeValues(r: ParsedBibRecord): MergeValues {
  return {
    title: r.title,
    authors: r.authors.join('; '),
    year: r.year ? String(r.year) : '',
    venue: r.venue,
    doi: r.doi,
    volume: r.volume ?? '',
    issue: r.issue ?? '',
    pages: r.pages ?? '',
    publisher: r.publisher ?? '',
    abstract: r.abstract_text,
  };
}

function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function buildMergeRows(current: MergeValues, found: MergeValues): MergeRow[] {
  return (Object.keys(MERGE_FIELD_LABELS) as MergeField[])
    .filter((f) => current[f].trim() || found[f].trim())
    .map((field) => {
      const cur = current[field].trim();
      const fnd = found[field].trim();
      const same = norm(cur) === norm(fnd);
      return { field, current: cur, found: fnd, same, useFound: !same && !cur && !!fnd };
    });
}

/** The merged values for the choices made (a found value that is empty never erases a field). */
export function applyMergeChoices(rows: MergeRow[], current: MergeValues): MergeValues {
  const out = { ...current };
  for (const r of rows) if (r.useFound && r.found) out[r.field] = r.found;
  return out;
}
