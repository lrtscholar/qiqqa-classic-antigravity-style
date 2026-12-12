// v1.1.0 Submission Desk core (pure, unit-tested): journal compliance checks (word / abstract /
// keyword limits), double-blind anonymization audit, in-text citation ↔ reference-list cross-check,
// dissertation / project milestone back-planning, and writing-streak / word-velocity analytics.

// ---------------------------------------------------------------------------
// Journal profiles (editable defaults; always confirm against the journal's current guide)
// ---------------------------------------------------------------------------

export interface JournalProfile {
  id: string;
  name: string;
  maxWords: number | null;
  maxAbstractWords: number | null;
  maxKeywords: number | null;
  minKeywords: number | null;
  maxTitleWords: number | null;
  doubleBlind: boolean;
  citationStyle: 'author-year' | 'numeric';
  note: string;
}

export const JOURNAL_PROFILES: JournalProfile[] = [
  { id: 'custom', name: 'Custom limits', maxWords: null, maxAbstractWords: null, maxKeywords: null, minKeywords: null, maxTitleWords: null, doubleBlind: true, citationStyle: 'author-year', note: 'Set your own limits.' },
  { id: 'amr', name: 'Academy of Management Review', maxWords: null, maxAbstractWords: 200, maxKeywords: null, minKeywords: null, maxTitleWords: null, doubleBlind: true, citationStyle: 'author-year', note: 'Starting defaults from the AOM style guide; confirm on aom.org before submitting.' },
  { id: 'amj', name: 'Academy of Management Journal', maxWords: null, maxAbstractWords: 200, maxKeywords: null, minKeywords: null, maxTitleWords: null, doubleBlind: true, citationStyle: 'author-year', note: 'AMJ limits are page-based (about 40 pages); confirm on aom.org.' },
  { id: 'smj', name: 'Strategic Management Journal', maxWords: null, maxAbstractWords: 200, maxKeywords: 5, minKeywords: 3, maxTitleWords: null, doubleBlind: true, citationStyle: 'author-year', note: 'SMJ also asks for research and managerial summaries; confirm current limits.' },
  { id: 'orgsci', name: 'Organization Science', maxWords: null, maxAbstractWords: 250, maxKeywords: null, minKeywords: null, maxTitleWords: null, doubleBlind: true, citationStyle: 'author-year', note: 'Confirm current limits in the INFORMS author guide.' },
  { id: 'nature', name: 'Nature (Article)', maxWords: 3000, maxAbstractWords: 150, maxKeywords: null, minKeywords: null, maxTitleWords: null, doubleBlind: false, citationStyle: 'numeric', note: 'Nature main-text guidance; double-blind is optional. Confirm current limits.' },
  { id: 'science', name: 'Science (Research Article)', maxWords: 4500, maxAbstractWords: 125, maxKeywords: null, minKeywords: null, maxTitleWords: null, doubleBlind: false, citationStyle: 'numeric', note: 'Confirm current limits in Science’s instructions for authors.' },
];

// ---------------------------------------------------------------------------
// Manuscript parsing
// ---------------------------------------------------------------------------

/** Counts words the way Writer Pro does: display math = 1 word, inline math = 1, [@citekey] groups = 0. */
export function proseWithMathLabels(text: string): string {
  return text
    .replace(/(?<!\\)\$\$[\s\S]*?(?<!\\)\$\$/g, ' equation ')
    .replace(/(?<!\\)\$(?!\s)[^$\n]+(?<![\s\\])\$(?!\d)/g, ' formula ');
}

export function countWords(text: string): number {
  const m = proseWithMathLabels(text)
    .replace(/\[@[A-Za-z0-9_;:\s@.-]+\]/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_`~[\]()|]/g, ' ')
    .match(/[\p{L}\p{N}][\p{L}\p{N}'’\-.]*/gu);
  return m ? m.length : 0;
}

export interface ManuscriptSections {
  title: string;
  abstract: string;
  keywords: string[];
  body: string;
  references: string[];
  acknowledgements: string;
}

const HEADING_RE = /^\s{0,3}(#{1,6}\s+|\\section\*?\{|=+\s*)?([A-Za-z][A-Za-z &]+?)\s*(\}|:)?\s*$/;

function headingName(line: string): string | null {
  const m = HEADING_RE.exec(line);
  if (!m) return null;
  const name = m[2].trim().toLowerCase();
  if (['abstract', 'keywords', 'key words', 'references', 'bibliography', 'works cited', 'acknowledgements', 'acknowledgments', 'acknowledgement', 'acknowledgment', 'author note', 'funding'].includes(name)) {
    return name;
  }
  return null;
}

/** Splits Markdown / plain-text / LaTeX-ish manuscripts into title, abstract, keywords, body, references. */
export function splitManuscript(text: string): ManuscriptSections {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let title = '';
  for (const ln of lines) {
    const t = ln.replace(/^#\s+/, '').replace(/^\\title\{(.*)\}$/, '$1').trim();
    if (t) {
      title = t;
      break;
    }
  }
  type Bucket = 'body' | 'abstract' | 'keywords' | 'references' | 'ack';
  let bucket: Bucket = 'body';
  const acc: Record<Bucket, string[]> = { body: [], abstract: [], keywords: [], references: [], ack: [] };
  let sawTitle = false;
  for (const ln of lines) {
    if (!sawTitle && ln.trim() && ln.trim().replace(/^#\s+/, '') === title) {
      sawTitle = true;
      continue;
    }
    const inlineKw = /^\s*(keywords?|key words)\s*[:—-]\s*(.+)$/i.exec(ln);
    if (inlineKw) {
      acc.keywords.push(inlineKw[2]);
      continue;
    }
    const inlineAbs = /^\s*abstract\s*[:—-]\s*(.+)$/i.exec(ln);
    if (inlineAbs) {
      acc.abstract.push(inlineAbs[1]);
      bucket = 'abstract';
      continue;
    }
    const h = headingName(ln);
    if (h) {
      bucket = h === 'abstract' ? 'abstract' : h.startsWith('key') ? 'keywords' : ['references', 'bibliography', 'works cited'].includes(h) ? 'references' : 'ack';
      continue;
    }
    if (/^\s{0,3}#{1,6}\s+\S/.test(ln) && (bucket === 'abstract' || bucket === 'keywords' || bucket === 'ack')) bucket = 'body';
    acc[bucket].push(ln);
  }
  // An abstract written as the first paragraph without a heading ends at the first blank line.
  const keywords = acc.keywords
    .join(' ')
    .split(/[;,•·]/)
    .map((k) => k.trim())
    .filter(Boolean);
  const refs: string[] = [];
  let cur = '';
  for (const ln of acc.references) {
    if (!ln.trim()) {
      if (cur.trim()) refs.push(cur.trim());
      cur = '';
    } else if (/^\s*(\[\d+\]|\d+\.\s|[-*]\s)/.test(ln) && cur.trim()) {
      refs.push(cur.trim());
      cur = ln;
    } else {
      cur += ` ${ln}`;
    }
  }
  if (cur.trim()) refs.push(cur.trim());
  return {
    title,
    abstract: acc.abstract.join('\n').trim(),
    keywords,
    body: acc.body.join('\n').trim(),
    references: refs.map((r) => r.replace(/^\s*(\[\d+\]|\d+\.|[-*])\s*/, '').trim()),
    acknowledgements: acc.ack.join('\n').trim(),
  };
}

// ---------------------------------------------------------------------------
// Citation cross-check (author–year, @citekey and numeric styles)
// ---------------------------------------------------------------------------

export interface CitationKey {
  surname: string;
  year: string;
}

const SURNAME = "[A-Z][A-Za-z'’\\-]+(?:\\s(?:van|von|de|del|der|da|di|le|la)\\s[A-Z][A-Za-z'’\\-]+)?";

function keyOf(surname: string, year: string): string {
  return `${surname.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '')}|${year.toLowerCase()}`;
}

/** Extracts author–year citations: (Smith, 2020; Lee & Park, 2019a), Smith et al. (2021), Smith (2020, p. 4). */
export function extractInTextCitations(body: string): Map<string, CitationKey> {
  const out = new Map<string, CitationKey>();
  const add = (surname: string, year: string) => out.set(keyOf(surname, year), { surname, year });
  const paren = /\(([^()]*\b(?:1[89]|20)\d{2}[a-z]?\b[^()]*)\)/g;
  for (const m of body.matchAll(paren)) {
    for (const part of m[1].split(';')) {
      const pm = new RegExp(`(${SURNAME})(?:\\s(?:et al\\.?|(?:and|&)\\s${SURNAME}))?,?\\s((?:1[89]|20)\\d{2}[a-z]?)`).exec(part.trim().replace(/^(e\.g\.,|see|cf\.)\s*/i, ''));
      if (pm) add(pm[1], pm[2]);
    }
  }
  const narrative = new RegExp(`(${SURNAME})(?:\\s(?:et al\\.?|(?:and|&)\\s${SURNAME}))?\\s\\(((?:1[89]|20)\\d{2}[a-z]?)`, 'g');
  for (const m of body.matchAll(narrative)) add(m[1], m[2]);
  return out;
}

export function extractCitekeys(body: string): Set<string> {
  const out = new Set<string>();
  for (const m of body.matchAll(/(?:^|[\s[(;])@([A-Za-z][A-Za-z0-9_:\-]*[A-Za-z0-9])/g)) out.add(m[1]);
  return out;
}

export function parseReferenceEntry(entry: string): CitationKey | null {
  const m = new RegExp(`^\\s*(${SURNAME})[,\\s].*?\\(?((?:1[89]|20)\\d{2}[a-z]?)\\)?`).exec(entry);
  return m ? { surname: m[1], year: m[2] } : null;
}

export interface CitationCrossCheck {
  citedNotInReferences: CitationKey[];
  referencesNotCited: string[];
  unknownCitekeys: string[];
  numericGaps: number[];
}

export function crossCheckCitations(sections: ManuscriptSections, libraryCitekeys: Set<string> = new Set()): CitationCrossCheck {
  const cited = extractInTextCitations(sections.body);
  const refKeys = new Map<string, string>();
  for (const r of sections.references) {
    const k = parseReferenceEntry(r);
    if (k) refKeys.set(keyOf(k.surname, k.year), r);
  }
  const citedNotInReferences = Array.from(cited.entries())
    .filter(([k]) => !refKeys.has(k))
    .map(([, v]) => v);
  const referencesNotCited = Array.from(refKeys.entries())
    .filter(([k]) => !cited.has(k))
    .map(([, r]) => r);
  const unknownCitekeys = Array.from(extractCitekeys(sections.body)).filter(
    (k) => libraryCitekeys.size > 0 && !libraryCitekeys.has(k)
  );
  const nums = new Set<number>();
  for (const m of sections.body.matchAll(/\[(\d+(?:\s*[-–,]\s*\d+)*)\]/g)) {
    for (const part of m[1].split(',')) {
      const [a, b] = part.split(/[-–]/).map((x) => Number(x.trim()));
      if (b && b >= a) for (let i = a; i <= Math.min(b, a + 200); i++) nums.add(i);
      else if (a) nums.add(a);
    }
  }
  const numericGaps: number[] = [];
  if (nums.size) {
    const max = Math.max(...nums);
    for (let i = 1; i <= max; i++) if (!nums.has(i)) numericGaps.push(i);
    if (sections.references.length && max > sections.references.length) numericGaps.push(...[max]);
  }
  return { citedNotInReferences, referencesNotCited, unknownCitekeys, numericGaps };
}

// ---------------------------------------------------------------------------
// Double-blind anonymization audit
// ---------------------------------------------------------------------------

export interface AnonymizationFinding {
  kind: 'author-name' | 'affiliation' | 'self-citation' | 'acknowledgement' | 'contact' | 'grant' | 'identity-link';
  excerpt: string;
  advice: string;
}

export interface AnonymizationInput {
  authorNames: string[];
  affiliations: string[];
}

function lineAround(text: string, idx: number): string {
  const start = Math.max(0, text.lastIndexOf('\n', idx) + 1);
  const end = text.indexOf('\n', idx);
  const ln = text.slice(start, end < 0 ? undefined : end).trim();
  return ln.length > 160 ? `${ln.slice(0, 157)}…` : ln;
}

export function auditAnonymization(fullText: string, sections: ManuscriptSections, who: AnonymizationInput): AnonymizationFinding[] {
  const out: AnonymizationFinding[] = [];
  const seen = new Set<string>();
  const push = (f: AnonymizationFinding) => {
    const k = `${f.kind}|${f.excerpt}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push(f);
    }
  };
  const bodyAndFront = `${sections.title}\n${sections.abstract}\n${sections.body}`;
  for (const name of who.authorNames.map((n) => n.trim()).filter((n) => n.length > 2)) {
    const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
    for (const m of bodyAndFront.matchAll(re)) {
      push({ kind: 'author-name', excerpt: lineAround(bodyAndFront, m.index ?? 0), advice: `Replace “${name}” with “Author (year)” or remove it.` });
    }
  }
  for (const aff of who.affiliations.map((n) => n.trim()).filter((n) => n.length > 3)) {
    const idx = fullText.toLowerCase().indexOf(aff.toLowerCase());
    if (idx >= 0) push({ kind: 'affiliation', excerpt: lineAround(fullText, idx), advice: `Remove the affiliation “${aff}”.` });
  }
  const selfCite = /\b(in our (?:previous|prior|earlier|recent) (?:work|study|paper|research)|we (?:have )?(?:previously|earlier) (?:showed|shown|argued|found|demonstrated)|as we (?:argued|showed|noted) (?:in|elsewhere)|our (?:own )?(?:earlier|prior|previous) (?:work|paper|study))\b/gi;
  for (const m of sections.body.matchAll(selfCite)) {
    push({ kind: 'self-citation', excerpt: lineAround(sections.body, m.index ?? 0), advice: 'Cite your own work in the third person (“Author, 2021 showed…”).' });
  }
  if (sections.acknowledgements.trim()) {
    push({ kind: 'acknowledgement', excerpt: sections.acknowledgements.split('\n')[0].slice(0, 160), advice: 'Move acknowledgements and funding to the separate title page.' });
  }
  for (const m of fullText.matchAll(/[\w.+-]+@[\w-]+\.[\w.-]+/g)) {
    push({ kind: 'contact', excerpt: m[0], advice: 'Remove e-mail addresses from the blinded manuscript.' });
  }
  for (const m of fullText.matchAll(/\b(\d{4}-\d{4}-\d{4}-\d{3}[\dX])\b/g)) {
    push({ kind: 'contact', excerpt: `ORCID ${m[1]}`, advice: 'Remove ORCID identifiers from the blinded manuscript.' });
  }
  for (const m of fullText.matchAll(/\b(grant|award)\s+(?:no\.?|number|#)?\s*[A-Z]{0,6}[-\s]?\d{3,}[\w-]*/gi)) {
    push({ kind: 'grant', excerpt: lineAround(fullText, m.index ?? 0), advice: 'Grant numbers can identify you; move them to the title page.' });
  }
  for (const m of fullText.matchAll(/https?:\/\/(?:github\.com|gitlab\.com|osf\.io|orcid\.org|scholar\.google)[^\s)]*/gi)) {
    push({ kind: 'identity-link', excerpt: m[0], advice: 'Replace identifying repository links with an anonymized link (e.g. anonymous.4open.science).' });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Compliance report
// ---------------------------------------------------------------------------

export interface ComplianceCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'info';
  detail: string;
}

export interface ComplianceReport {
  profile: JournalProfile;
  stats: { bodyWords: number; abstractWords: number; keywordCount: number; titleWords: number; references: number };
  checks: ComplianceCheck[];
  anonymization: AnonymizationFinding[];
  citations: CitationCrossCheck;
  score: number;
}

export function runComplianceCheck(
  text: string,
  profile: JournalProfile,
  who: AnonymizationInput,
  libraryCitekeys: Set<string> = new Set()
): ComplianceReport {
  const s = splitManuscript(text);
  const stats = {
    bodyWords: countWords(s.body),
    abstractWords: countWords(s.abstract),
    keywordCount: s.keywords.length,
    titleWords: countWords(s.title),
    references: s.references.length,
  };
  const checks: ComplianceCheck[] = [];
  const limit = (id: string, label: string, value: number, max: number | null, unit: string) => {
    if (max === null) {
      checks.push({ id, label, status: 'info', detail: `${value} ${unit} (no limit set)` });
    } else {
      checks.push({
        id,
        label,
        status: value <= max ? 'pass' : value <= max * 1.05 ? 'warn' : 'fail',
        detail: `${value} / ${max} ${unit}${value > max ? ` — ${value - max} over` : ''}`,
      });
    }
  };
  limit('words', 'Main text length', stats.bodyWords, profile.maxWords, 'words');
  if (!s.abstract) checks.push({ id: 'abstract', label: 'Abstract', status: 'fail', detail: 'No abstract found (add an “Abstract” heading).' });
  else limit('abstract', 'Abstract length', stats.abstractWords, profile.maxAbstractWords, 'words');
  if (profile.maxKeywords !== null || profile.minKeywords !== null) {
    const ok = (profile.minKeywords === null || stats.keywordCount >= profile.minKeywords) && (profile.maxKeywords === null || stats.keywordCount <= profile.maxKeywords);
    checks.push({ id: 'keywords', label: 'Keywords', status: ok ? 'pass' : 'fail', detail: `${stats.keywordCount} keyword(s); expected ${profile.minKeywords ?? 0}–${profile.maxKeywords ?? '∞'}` });
  }
  limit('title', 'Title length', stats.titleWords, profile.maxTitleWords, 'words');
  const citations = crossCheckCitations(s, libraryCitekeys);
  const authorYearCount = extractInTextCitations(s.body).size;
  const citekeyCount = extractCitekeys(s.body).size;
  if (authorYearCount === 0 && citekeyCount === 0 && s.references.length === 0) {
    checks.push({
      id: 'cites',
      label: 'Citations and reference list',
      status: 'info',
      detail: 'No in-text citations or reference list found yet, so nothing to cross-check.',
    });
  }
  if (authorYearCount > 0 || s.references.length > 0) {
    checks.push({
      id: 'cites',
      label: 'Every author–year citation is in the reference list',
      status: citations.citedNotInReferences.length ? 'fail' : 'pass',
      detail: citations.citedNotInReferences.length
        ? `Missing: ${citations.citedNotInReferences.map((c) => `${c.surname} (${c.year})`).join(', ')}`
        : `${authorYearCount} author–year citation(s) all resolve.`,
    });
    checks.push({
      id: 'uncited',
      label: 'Every reference is cited',
      status: citations.referencesNotCited.length ? 'warn' : 'pass',
      detail: citations.referencesNotCited.length ? `${citations.referencesNotCited.length} reference(s) never cited.` : 'No orphan references.',
    });
  }
  if (citekeyCount > 0) {
    const unknown = citations.unknownCitekeys.length;
    checks.push({
      id: 'citekeys',
      label: '@citekeys exist in your library',
      status: libraryCitekeys.size === 0 ? 'info' : unknown ? 'fail' : 'pass',
      detail:
        libraryCitekeys.size === 0
          ? `${citekeyCount} @citekey(s) found; open your library to verify them.`
          : unknown
            ? `Unknown: ${citations.unknownCitekeys.map((k) => `@${k}`).join(', ')}`
            : `All ${citekeyCount} @citekey(s) are in your library; the reference list is generated from them on export.`,
    });
  }
  if (citations.numericGaps.length) {
    checks.push({ id: 'numeric', label: 'Numbered citations are continuous', status: 'warn', detail: `Gaps or overflow at [${citations.numericGaps.slice(0, 12).join(', ')}]` });
  }
  const anonymization = profile.doubleBlind ? auditAnonymization(text, s, who) : [];
  if (profile.doubleBlind) {
    checks.push({
      id: 'blind',
      label: 'Double-blind anonymization',
      status: anonymization.length ? 'fail' : who.authorNames.length === 0 ? 'warn' : 'pass',
      detail: anonymization.length
        ? `${anonymization.length} identifying item(s) found.`
        : who.authorNames.length === 0
          ? 'No author names given, so self-identification could not be checked. Add them above (they are never sent anywhere).'
          : `Checked for ${who.authorNames.length} author name(s) and ${who.affiliations.length} affiliation(s), self-citation phrasing, acknowledgements, emails, ORCID, grants and links: none found in the blinded text. Keep the title page separate.`,
    });
  }
  const graded = checks.filter((c) => c.status !== 'info');
  const score = graded.length ? Math.round((graded.reduce((acc, c) => acc + (c.status === 'pass' ? 1 : c.status === 'warn' ? 0.5 : 0), 0) / graded.length) * 100) : 100;
  return { profile, stats, checks, anonymization, citations, score };
}

// ---------------------------------------------------------------------------
// Milestone back-planning
// ---------------------------------------------------------------------------

export interface MilestoneTemplate {
  label: string;
  /** Relative effort weight; durations are allocated proportionally between today and the deadline. */
  weight: number;
}

export const DEFAULT_PAPER_MILESTONES: MilestoneTemplate[] = [
  { label: 'Literature map & research question locked', weight: 2 },
  { label: 'Theory / design draft', weight: 3 },
  { label: 'Full first draft', weight: 4 },
  { label: 'Co-author review round', weight: 2 },
  { label: 'Revision & compliance check', weight: 2 },
  { label: 'Friendly review & polish', weight: 1 },
  { label: 'Submit', weight: 0 },
];

export interface PlannedMilestone {
  label: string;
  due: string;
  daysFromStart: number;
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
}

/** Back-plans milestones from a deadline: weights are spread over the days remaining. */
export function backPlanMilestones(startIso: string, deadlineIso: string, steps: MilestoneTemplate[] = DEFAULT_PAPER_MILESTONES, bufferDays = 3): PlannedMilestone[] {
  const total = Math.max(1, daysBetween(startIso, deadlineIso) - bufferDays);
  const weightSum = steps.reduce((s, m) => s + m.weight, 0) || 1;
  let cursor = 0;
  return steps.map((m, i) => {
    cursor += (m.weight / weightSum) * total;
    const isLast = i === steps.length - 1;
    const day = isLast ? daysBetween(startIso, deadlineIso) : Math.max(1, Math.round(cursor));
    return { label: m.label, due: addDays(startIso, day), daysFromStart: day };
  });
}

// ---------------------------------------------------------------------------
// Writing streaks, word velocity and reading-to-writing ratio
// ---------------------------------------------------------------------------

export interface WritingLogEntry {
  date: string; // YYYY-MM-DD
  manuscriptId: string;
  words: number; // absolute word count of the manuscript at end of day
}

export interface WritingAnalytics {
  currentStreak: number;
  longestStreak: number;
  netWordsByDay: { date: string; words: number }[];
  avgDailyVelocity7: number;
  avgDailyVelocity28: number;
  projectedFinishDate: string | null;
}

/** Converts absolute end-of-day word counts into net words written per day and streak metrics. */
export function analyzeWritingLog(log: WritingLogEntry[], todayIso: string, targetWords: number | null = null): WritingAnalytics {
  const byManuscript = new Map<string, WritingLogEntry[]>();
  for (const e of log) {
    const list = byManuscript.get(e.manuscriptId) ?? [];
    list.push(e);
    byManuscript.set(e.manuscriptId, list);
  }
  const net = new Map<string, number>();
  let latestTotal = 0;
  for (const list of byManuscript.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    let prev: number | null = null;
    for (const e of list) {
      const delta = prev === null ? 0 : Math.max(0, e.words - prev);
      net.set(e.date, (net.get(e.date) ?? 0) + delta);
      prev = e.words;
    }
    latestTotal += list[list.length - 1]?.words ?? 0;
  }
  const days = Array.from(net.entries())
    .map(([date, words]) => ({ date, words }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const productive = new Set(days.filter((d) => d.words > 0).map((d) => d.date));
  let currentStreak = 0;
  for (let d = todayIso; productive.has(d); d = addDays(d, -1)) currentStreak++;
  if (currentStreak === 0) {
    for (let d = addDays(todayIso, -1); productive.has(d); d = addDays(d, -1)) currentStreak++;
  }
  let longestStreak = 0;
  let run = 0;
  let prevDate = '';
  for (const d of Array.from(productive).sort()) {
    run = prevDate && daysBetween(prevDate, d) === 1 ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    prevDate = d;
  }
  const windowSum = (n: number) => days.filter((d) => daysBetween(d.date, todayIso) < n && daysBetween(d.date, todayIso) >= 0).reduce((s, d) => s + d.words, 0);
  const v7 = windowSum(7) / 7;
  const v28 = windowSum(28) / 28;
  let projectedFinishDate: string | null = null;
  if (targetWords !== null && v7 > 0 && latestTotal < targetWords) {
    projectedFinishDate = addDays(todayIso, Math.ceil((targetWords - latestTotal) / v7));
  } else if (targetWords !== null && latestTotal >= targetWords) {
    projectedFinishDate = todayIso;
  }
  return {
    currentStreak,
    longestStreak,
    netWordsByDay: days,
    avgDailyVelocity7: Math.round(v7),
    avgDailyVelocity28: Math.round(v28),
    projectedFinishDate,
  };
}

/** Upserts today's absolute word count for a manuscript (one entry per manuscript per day). */
export function recordWordCount(log: WritingLogEntry[], entry: WritingLogEntry, maxEntries = 2000): WritingLogEntry[] {
  const rest = log.filter((e) => !(e.date === entry.date && e.manuscriptId === entry.manuscriptId));
  return [...rest, entry].sort((a, b) => a.date.localeCompare(b.date)).slice(-maxEntries);
}

export function readingToWritingNudge(papersReadLast14: number, netWordsLast14: number): { ratio: number; message: string } {
  const ratio = netWordsLast14 > 0 ? papersReadLast14 / (netWordsLast14 / 500) : papersReadLast14 > 0 ? Infinity : 0;
  if (papersReadLast14 === 0 && netWordsLast14 === 0) return { ratio: 0, message: 'Quiet fortnight. Pick one paper and write 200 words about it.' };
  if (!Number.isFinite(ratio) || ratio > 3) return { ratio, message: 'You are reading far more than you write. Turn today’s highlights into a paragraph.' };
  if (ratio < 0.25) return { ratio, message: 'Lots of writing, little new reading. Check the Smart Reading Queue for gaps.' };
  return { ratio, message: 'Reading and writing are in balance. Keep the rhythm.' };
}
