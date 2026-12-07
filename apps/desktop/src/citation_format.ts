// Author-name parsing and per-style formatting for references and in-text citations.
// Pure functions (no DOM) so they can be unit-tested.

export interface PersonName {
  family: string;
  given: string;
}

/** Parses "Surname, Given; Surname, Given" (Folio/Qiqqa style), "Given Surname and Given Surname", or BibTeX "A and B". */
export function parseAuthors(raw: string): PersonName[] {
  const text = (raw || '').trim();
  if (!text) return [];
  // APA-style list: "Cohen, W. M., & Levinthal, D. A." — surnames alternate with initials.
  const isInitials = (t: string) => /^(?:[A-Z][a-z]?\.[\s-]*)+$/.test(t);
  if (!text.includes(';') && !/ and /i.test(text)) {
    const toks = text.split(',').map((t) => t.trim().replace(/^&\s*/, '')).filter(Boolean);
    if (toks.length >= 2 && toks.filter(isInitials).length >= Math.floor(toks.length / 2) && toks.some(isInitials)) {
      const out: PersonName[] = [];
      for (let i = 0; i < toks.length; i++) {
        if (i + 1 < toks.length && isInitials(toks[i + 1])) {
          out.push({ family: toks[i], given: toks[i + 1] });
          i++;
        } else out.push({ family: toks[i], given: '' });
      }
      return out;
    }
  }
  const parts = text.includes(';')
    ? text.split(';')
    : / and /i.test(text)
      ? text.split(/\s+and\s+/i)
      : (text.match(/,/g) ?? []).length === 1
        ? [text]
        : text.split(/\s*,\s*(?=[^,]+$)|\s*&\s*/);
  return parts
    .map((p) => p.replace(/^&\s*/, '').trim())
    .filter(Boolean)
    .map((p) => {
      if (p.includes(',')) {
        const [family, ...rest] = p.split(',');
        return { family: family.trim(), given: rest.join(',').trim() };
      }
      const bits = p.split(/\s+/);
      const particles = new Set(['van', 'von', 'de', 'der', 'den', 'da', 'di', 'du', 'le', 'la']);
      let i = bits.length - 1;
      while (i > 0 && particles.has(bits[i - 1].toLowerCase())) i--;
      return { family: bits.slice(i).join(' '), given: bits.slice(0, i).join(' ') };
    });
}

/** "Jarrett" -> "J.", "Jean-Paul" -> "J.-P.", "Edward R." -> "E. R." */
export function initials(given: string): string {
  return given
    .split(/\s+/)
    .filter(Boolean)
    .map((w) =>
      w
        .split('-')
        .map((h) => (h ? `${h[0].toUpperCase()}.` : ''))
        .join('-')
    )
    .join(' ');
}

const inverted = (p: PersonName) => (p.given ? `${p.family}, ${initials(p.given)}` : p.family);
const natural = (p: PersonName) => (p.given ? `${initials(p.given)} ${p.family}` : p.family);

export type NameStyle = 'apa7' | 'amj' | 'chicago' | 'harvard' | 'ieee' | 'nature';

/** Reference-list author string for a style. */
export function formatReferenceAuthors(people: PersonName[], style: NameStyle): string {
  if (people.length === 0) return '';
  switch (style) {
    case 'apa7':
    case 'amj': {
      // APA 7: list up to 20 authors; with 21 or more, first 19, an ellipsis, then the last.
      const list = people.length > 20 ? [...people.slice(0, 19).map(inverted), '…', inverted(people[people.length - 1])] : people.map(inverted);
      if (list.length === 1) return list[0];
      if (people.length > 20) return list.join(', ');
      return `${list.slice(0, -1).join(', ')}, & ${list[list.length - 1]}`;
    }
    case 'harvard': {
      const list = people.map(inverted);
      return list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
    }
    case 'chicago': {
      const first = people[0].given ? `${people[0].family}, ${people[0].given}` : people[0].family;
      const rest = people.slice(1).map((p) => (p.given ? `${p.given} ${p.family}` : p.family));
      if (rest.length === 0) return first;
      if (people.length > 10) return `${[first, ...rest.slice(0, 6)].join(', ')}, et al.`;
      return rest.length === 1 ? `${first}, and ${rest[0]}` : `${[first, ...rest.slice(0, -1)].join(', ')}, and ${rest[rest.length - 1]}`;
    }
    case 'ieee': {
      if (people.length > 6) return `${natural(people[0])} et al.`;
      const list = people.map(natural);
      return list.length === 1 ? list[0] : list.length === 2 ? `${list[0]} and ${list[1]}` : `${list.slice(0, -1).join(', ')}, and ${list[list.length - 1]}`;
    }
    case 'nature': {
      if (people.length > 5) return `${inverted(people[0])} et al.`;
      const list = people.map(inverted);
      return list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} & ${list[list.length - 1]}`;
    }
  }
}

/** In-text author part: one author "Ye", two "Ye & Su" (or "Ye and Su"), three or more "Ye et al." */
export function formatInTextAuthors(people: PersonName[], joiner: '&' | 'and' = '&'): string {
  if (people.length === 0) return '';
  if (people.length === 1) return people[0].family;
  if (people.length === 2) return `${people[0].family} ${joiner} ${people[1].family}`;
  return `${people[0].family} et al.`;
}

/** Picks a BibTeX entry type from a record's venue and document kind. */
export function inferBibType(venue: string, docKind: string): string {
  const v = venue || '';
  // Journals whose titles start with "Proceedings" are still journals.
  if (/proceedings of the (national academy|royal society)|^proc\.? (natl|r\.? soc|ieee)|proceedings of the ieee|^pnas\b/i.test(v)) return 'article';
  if (/proceedings|conference|symposium|workshop|\b(KDD|SIGIR|ECIR|CHI|ACL|EMNLP|NeurIPS|ICML|ICLR)\b/i.test(v)) return 'inproceedings';
  if (/arxiv|preprint|web application|software|github/i.test(v)) return 'misc';
  if (docKind === 'vanilla' || docKind.startsWith('epub') || /press|publishing|self-published/i.test(v)) return 'book';
  return 'article';
}

/**
 * APA 7 sentence case: keeps the first word, the first word after a colon, acronyms and
 * mixed-case words (e.g. "ASReview", "XY-Cut++") and lowercases other capitalised words.
 * Proper nouns cannot be detected reliably, so they may need a manual fix in the record.
 */
export function toSentenceCase(title: string, keep: string[] = []): string {
  const keepSet = new Set(keep.map((k) => k.toLowerCase()));
  let startOfClause = true;
  return title
    .split(/(\s+)/)
    .map((tok) => {
      if (/^\s+$/.test(tok)) return tok;
      const core = tok.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
      let out = tok;
      const simpleCap = /^[A-Z][a-z]+(?:-[A-Za-z][a-z]*)*$/.test(core);
      if (!startOfClause && simpleCap && !keepSet.has(core.toLowerCase())) out = tok.toLowerCase();
      startOfClause = /[:?!.]$/.test(tok);
      return out;
    })
    .join('');
}
