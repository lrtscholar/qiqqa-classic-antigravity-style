// Acronym glossary extraction and missing-reference detection.
import type { DocRecord } from './bridge';
import { parseAuthors } from './citation_format';
import { STOPWORDS, safeCitekey, tokenizeContentWords } from './cpu_lab_search';
import type { ExtractedRefItem } from './cpu_lab_types';

// ============================================================================
// Acronym Glossary Extractor & Missing-Reference Citation Detector
// ============================================================================

export const ACRONYM_STOP_SET = new Set<string>([
  'FIG', 'FIGS', 'TAB', 'EQ', 'EQS', 'SEC', 'SECS', 'REF', 'REFS', 'ET', 'AL',
  'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII', 'EG', 'IE', 'CF',
  'USA', 'UK', 'EU', 'JAN', 'FEB', 'MAR', 'APR', 'JUN', 'JUL', 'AUG', 'SEP',
  'OCT', 'NOV', 'DEC', 'PDF', 'DOI', 'URL', 'HTTP', 'HTTPS', 'ISBN', 'ISSN',
]);

function alignLongFormForAcronym(candidateWindow: string, acronym: string): string | null {
  const cleanAcronym = acronym.replace(/[^A-Za-z0-9]/g, '');
  if (cleanAcronym.length < 2 || cleanAcronym.length > 10) return null;

  const rawWords = candidateWindow
    .replace(/[\u2010-\u2015]/g, '-')
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9-]+$/g, ''))
    .filter((w) => w.length > 0);

  if (rawWords.length === 0) return null;
  const maxTake = Math.min(rawWords.length, cleanAcronym.length + 5);
  const windowWords = rawWords.slice(rawWords.length - maxTake);

  // Schwartz-Hearst backward character alignment across preceding words
  const joined = windowWords.join(' ');
  const aLower = cleanAcronym.toLowerCase();
  const sLower = joined.toLowerCase();

  let aIdx = aLower.length - 1;
  let sIdx = sLower.length - 1;
  let firstMatchedCharIdx = -1;

  while (aIdx >= 0) {
    const ch = aLower[aIdx];
    while (sIdx >= 0) {
      const sCh = sLower[sIdx];
      const isWordStart = sIdx === 0 || sLower[sIdx - 1] === ' ' || sLower[sIdx - 1] === '-';
      const isInternalCap = joined[sIdx] >= 'A' && joined[sIdx] <= 'Z';
      if (sCh === ch && (aIdx > 0 || isWordStart || isInternalCap)) {
        if (aIdx === 0) firstMatchedCharIdx = sIdx;
        sIdx--;
        break;
      }
      sIdx--;
    }
    if (aIdx === 0 && firstMatchedCharIdx === -1) return null;
    if (sIdx < -1) return null;
    aIdx--;
  }

  if (firstMatchedCharIdx < 0) return null;

  // Snap to full word boundary at start
  let wordStart = firstMatchedCharIdx;
  while (wordStart > 0 && joined[wordStart - 1] !== ' ') {
    wordStart--;
  }
  const expansion = joined.slice(wordStart).trim().replace(/^[,;:\-\s]+|[,;:\-\s]+$/g, '');
  const expWords = expansion.split(/\s+/);
  if (expWords.length < 2 && !expansion.includes('-')) return null;
  if (STOPWORDS.has(expWords[0].toLowerCase())) return null;
  if (expansion.toLowerCase() === acronym.toLowerCase()) return null;
  return expansion;
}

export function extractAcronymGlossaryFromText(
  text: string
): { acronym: string; expansion: string; count: number }[] {
  if (!text || !text.trim()) return [];
  const normalized = text.replace(/\s+/g, ' ');
  const foundMap = new Map<string, string>();

  // Pattern A: Long Form (ACRONYM) e.g. "Matryoshka Representation Learning (MRL)"
  const patLongShort = /([A-Za-z0-9][A-Za-z0-9\-\s,'/]{3,95}?)\s*\(\s*([A-Z0-9][A-Za-z0-9-]{1,9}?s?)\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = patLongShort.exec(normalized)) !== null) {
    const preWindow = m[1];
    let acr = m[2].trim();
    if (acr.endsWith('s') && acr.length >= 3 && acr.slice(0, -1) === acr.slice(0, -1).toUpperCase()) {
      acr = acr.slice(0, -1);
    }
    const upperCount = (acr.match(/[A-Z0-9]/g) ?? []).length;
    if (upperCount < 2) continue;
    if (ACRONYM_STOP_SET.has(acr.toUpperCase()) && !/IV/i.test(acr)) continue;
    if (acr.toUpperCase() === 'IV' && !/instrument|intraven|independent/i.test(preWindow)) continue;

    const aligned = alignLongFormForAcronym(preWindow, acr);
    if (aligned && !foundMap.has(acr)) {
      foundMap.set(acr, aligned);
    }
  }

  // Pattern B: ACRONYM (Long Form) e.g. "MRL (Matryoshka Representation Learning)"
  const patShortLong = /\b([A-Z0-9][A-Za-z0-9-]{1,9})\s*\(\s*([A-Za-z][A-Za-z0-9\-\s,']{6,95}?)\s*\)/g;
  while ((m = patShortLong.exec(normalized)) !== null) {
    const acr = m[1].trim();
    const inside = m[2].trim();
    if (foundMap.has(acr)) continue;
    const upperCount = (acr.match(/[A-Z0-9]/g) ?? []).length;
    if (upperCount < 2 || ACRONYM_STOP_SET.has(acr.toUpperCase())) continue;
    if (/^(?:see|section|table|figure|eq|page|e\.g\.|i\.e\.)\b/i.test(inside)) continue;

    const aligned = alignLongFormForAcronym(inside, acr);
    if (aligned && Math.abs(aligned.split(/\s+/).length - inside.split(/\s+/).length) <= 2) {
      foundMap.set(acr, aligned);
    }
  }

  const results: { acronym: string; expansion: string; count: number }[] = [];
  for (const [acronym, expansion] of foundMap.entries()) {
    const escaped = acronym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const countRe = new RegExp(`\\b${escaped}s?\\b`, 'g');
    const count = (normalized.match(countRe) ?? []).length;
    results.push({
      acronym,
      expansion,
      count: Math.max(1, count),
    });
  }

  results.sort((a, b) => b.count - a.count || a.acronym.localeCompare(b.acronym));
  return results;
}

export function normalizeDoi(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = /(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)/i.exec(raw);
  if (!m) return null;
  return m[1].replace(/[.,;)\]]+$/, '').toLowerCase();
}

function titleTokenSimilarity(a: string, b: string): number {
  const ta = new Set(tokenizeContentWords(a).stems.filter((s) => s.length >= 3));
  const tb = new Set(tokenizeContentWords(b).stems.filter((s) => s.length >= 3));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const x of ta) {
    if (tb.has(x)) inter++;
  }
  const union = ta.size + tb.size - inter;
  const jaccard = union > 0 ? inter / union : 0;
  const containment = inter / Math.min(ta.size, tb.size);
  return jaccard * 0.55 + containment * 0.45;
}

export function extractFirstSurname(authorsStr: string): string {
  const clean = authorsStr
    .replace(/^\[?\d+\]?[.)\s]*/, '')
    .replace(/[{}"]/g, '')
    .trim();
  if (!clean) return '';
  // parseAuthors handles "Kim, Peter", "Peter Kim", "Kim, P., & Lee, A." and "A and B".
  const first = parseAuthors(clean.replace(/,?\s*\bet\s+al\.?.*$/i, ''))[0];
  if (!first) return '';
  // Vancouver-style "Smith J" leaves the initials in the family part; drop them.
  const pick = (part: string) =>
    part
      .split(/\s+/)
      .filter((t) => t && !/^[A-Z]{1,3}\.?$/.test(t))
      .pop() ?? '';
  return (pick(first.family) || pick(first.given)).toLowerCase().replace(/[^a-z]/g, '');
}

function matchRefAgainstLibrary(
  authors: string,
  year: number | null,
  titleGuess: string,
  doi: string | null,
  raw: string,
  libraryDocs: DocRecord[]
): string | null {
  if (libraryDocs.length === 0) return null;
  const normRefDoi = normalizeDoi(doi);

  // Tier 1: Exact normalized DOI or explicit @citekey match
  for (const d of libraryDocs) {
    const libDoi = normalizeDoi(d.doi);
    if (normRefDoi && libDoi && normRefDoi === libDoi) {
      return d.id;
    }
    const ck = safeCitekey(d);
    if (ck.length >= 4 && new RegExp(`@?\\b${ck.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(raw)) {
      return d.id;
    }
  }

  // Tier 2: High title stem overlap
  let bestDocId: string | null = null;
  let bestScore = 0;
  const refSurname = extractFirstSurname(authors);

  for (const d of libraryDocs) {
    const tSim = titleGuess ? titleTokenSimilarity(titleGuess, d.title || '') : 0;
    const docSurname = extractFirstSurname(d.authors_display || '');
    const sameYear = year !== null && d.year !== null && Math.abs(year - d.year) <= 1;
    const sameAuthor = refSurname.length >= 3 && docSurname.length >= 3 && (refSurname === docSurname || (d.authors_display || '').toLowerCase().includes(refSurname));

    let composite = tSim;
    if (sameYear) composite += 0.14;
    if (sameAuthor) composite += 0.20;

    if (tSim >= 0.68 && composite > bestScore) {
      bestScore = composite;
      bestDocId = d.id;
    } else if (sameAuthor && sameYear && (tSim >= 0.32 || titleGuess.length < 18) && composite > bestScore) {
      bestScore = composite;
      bestDocId = d.id;
    }
  }

  return bestScore >= 0.62 ? bestDocId : null;
}

export function extractReferenceCitationsFromText(
  text: string,
  libraryDocs: DocRecord[]
): ExtractedRefItem[] {
  if (!text || !text.trim()) return [];
  const results: ExtractedRefItem[] = [];
  const seenKeys = new Set<string>();

  // 1. Check for BibTeX entries if present
  const bibRe = /@[a-zA-Z]+\s*\{\s*([^,\s]+)\s*,([\s\S]*?)\n\}/g;
  let bm: RegExpExecArray | null;
  while ((bm = bibRe.exec(text)) !== null) {
    const rawEntry = bm[0].trim();
    const body = bm[2];
    const getField = (f: string): string => {
      const fm = new RegExp(`\\b${f}\\s*=\\s*[{\"]([^}\"]+)[}\"]`, 'i').exec(body);
      return fm ? fm[1].replace(/\s+/g, ' ').trim() : '';
    };
    const authors = getField('author') || 'Unknown Authors';
    const yrNum = Number(getField('year'));
    const year = yrNum >= 1800 && yrNum <= 2100 ? yrNum : null;
    const titleGuess = getField('title') || bm[1];
    const doi = normalizeDoi(getField('doi') || rawEntry);
    const dedup = `${doi ?? ''}:${titleGuess.toLowerCase().slice(0, 45)}`;
    if (!seenKeys.has(dedup)) {
      seenKeys.add(dedup);
      results.push({
        raw: rawEntry,
        authors,
        year,
        titleGuess,
        doi,
        matchedDocId: matchRefAgainstLibrary(authors, year, titleGuess, doi, rawEntry, libraryDocs),
      });
    }
  }

  // 2. Parse line/block bibliography entries (APA, IEEE [1], numbered 1., Harvard, DOI/arXiv lines)
  const rawLines = text
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 22 && !l.startsWith('@'));

  for (const line of rawLines) {
    const cleaned = line.replace(/^(?:\[\d+\]|\d+\.|•|-)\s*/, '').trim();
    const yearMatch = /\b(19\d{2}|20[0-3]\d)[a-z]?\b/.exec(cleaned);
    const hasRefStructure =
      yearMatch !== null &&
      (/(?:doi\.org|10\.\d{4,9}\/|arXiv:|pp\.|vol\.|journal|proceedings|conference|press|transactions|\(\s*(?:19|20)\d{2})/i.test(line) ||
        /^(?:\[\d+\]|\d+\.)\s+[A-Z]/.test(line) ||
        /^[A-Z][A-Za-z'-]+,\s*[A-Z]\./.test(cleaned));

    if (!hasRefStructure) continue;

    const year = yearMatch ? Number(yearMatch[1]) : null;
    const doi = normalizeDoi(cleaned);

    let authors = 'Unknown Authors';
    let titleGuess = '';

    const apaSplit = /^(.{3,120}?)\(\s*(?:19\d{2}|20[0-3]\d)[a-z]?\s*\)[.,:\s]+(.+)$/.exec(cleaned);
    if (apaSplit) {
      authors = apaSplit[1].replace(/[.,;\s]+$/, '').trim();
      const rest = apaSplit[2].trim();
      const titleSeg = rest.split(/\.\s+(?=[A-Z0-9])/)[0] ?? rest;
      titleGuess = titleSeg.replace(/^["“']+|["”'.]+$/g, '').trim();
    } else {
      const quotedTitle = /["“]([^"”]{8,180})["”]/.exec(cleaned);
      if (quotedTitle) {
        titleGuess = quotedTitle[1].trim();
        const beforeQuote = cleaned.slice(0, quotedTitle.index).replace(/[.,;:\s]+$/, '').trim();
        if (beforeQuote.length >= 3) authors = beforeQuote;
      } else {
        const sentences = cleaned.split(/\.\s+/).map((s) => s.trim()).filter(Boolean);
        if (sentences.length >= 2) {
          authors = sentences[0].replace(/\(\s*(?:19|20)\d{2}\s*\)/, '').trim();
          titleGuess = sentences[1].replace(/^["“']+|["”'.]+$/g, '').trim();
        } else {
          titleGuess = cleaned.slice(0, 110);
        }
      }
    }

    if (titleGuess.length < 5) continue;
    const dedup = `${doi ?? ''}:${authors.toLowerCase().slice(0, 20)}:${year ?? ''}:${titleGuess.toLowerCase().slice(0, 40)}`;
    if (seenKeys.has(dedup)) continue;
    seenKeys.add(dedup);

    results.push({
      raw: line,
      authors: authors.slice(0, 120),
      year,
      titleGuess: titleGuess.slice(0, 180),
      doi,
      matchedDocId: matchRefAgainstLibrary(authors, year, titleGuess, doi, line, libraryDocs),
    });
  }

  // 3. Fallback: inline scholarly citations e.g. "(Acemoglu et al., 2001)" or "Vaswani et al. (2017)"
  if (results.length === 0) {
    const inlineRe = /\b([A-Z][a-zA-Z'-]+(?:\s+(?:et\s+al\.|and\s+[A-Z][a-zA-Z'-]+|&\s+[A-Z][a-zA-Z'-]+))?)\s*(?:\(\s*(19\d{2}|20[0-3]\d)[a-z]?\s*\)|,\s*(19\d{2}|20[0-3]\d)[a-z]?)/g;
    let im: RegExpExecArray | null;
    while ((im = inlineRe.exec(text)) !== null) {
      const authors = im[1].trim();
      const yr = Number(im[2] || im[3]);
      const rawCite = im[0].trim();
      const dedup = `inline:${authors.toLowerCase()}:${yr}`;
      if (seenKeys.has(dedup)) continue;
      seenKeys.add(dedup);
      results.push({
        raw: rawCite,
        authors,
        year: yr,
        titleGuess: `Inline citation: ${authors} (${yr})`,
        doi: null,
        matchedDocId: matchRefAgainstLibrary(authors, yr, '', null, rawCite, libraryDocs),
      });
    }
  }

  return results;
}
