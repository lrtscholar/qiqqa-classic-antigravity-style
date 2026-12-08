// Systematic-review workflow beyond single-reviewer title/abstract screening (Covidence style):
// two reviewers with blinding and conflict resolution, a full-text stage with exclusion reasons,
// and data extraction forms. Pure rules plus the store; the panels live in review_panels.ts.
import type { ScreeningDoc } from './bridge';
import { loadLocalJson, saveLocalJson } from './local_store';
import { csvCell } from './screening_core';
import type { FullTextTally } from './office_types';

export const REVIEW_WORKFLOW_KEY = 'folio_review_workflow_v1';

/** A reviewer's title/abstract vote: 1 include, -1 exclude, 2 maybe. */
export interface ReviewVote {
  decision: 1 | -1 | 2;
  reason: string;
  at: number;
}

export type FullTextStatus = 'pending' | 'not_retrieved' | 'include' | 'exclude';

export interface FullTextRecord {
  status: FullTextStatus;
  reason: string;
  note: string;
}

export type ExtractionFieldKind = 'text' | 'number' | 'choice' | 'effect';

export interface ExtractionField {
  id: string;
  label: string;
  kind: ExtractionFieldKind;
  /** Options for 'choice' fields. */
  choices: string[];
}

export type ReviewStage = 'ta' | 'conflicts' | 'fulltext' | 'extract';

export interface ReviewWorkflow {
  dual: { on: boolean; reviewers: [string, string]; active: 0 | 1; blind: boolean };
  /** Title/abstract votes per record, one slot per reviewer (dual screening only). */
  votes: Record<string, [ReviewVote | null, ReviewVote | null]>;
  fullText: Record<string, FullTextRecord>;
  form: ExtractionField[];
  /** Extracted values per record, by field id. */
  extraction: Record<string, Record<string, string>>;
  stage: ReviewStage;
}

/** Full-text exclusion reasons (PRISMA 2020 "reports excluded, with reasons"). */
export const FULL_TEXT_REASONS: readonly string[] = [
  'Wrong population',
  'Wrong intervention or exposure',
  'Wrong comparator',
  'Wrong outcomes',
  'Wrong study design',
  'Insufficient data reported',
  'Duplicate report of an included study',
  'Not in a language we can read',
];

export function emptyWorkflow(): ReviewWorkflow {
  return {
    dual: { on: false, reviewers: ['Reviewer 1', 'Reviewer 2'], active: 0, blind: true },
    votes: {},
    fullText: {},
    form: [],
    extraction: {},
    stage: 'ta',
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function readVote(v: unknown): ReviewVote | null {
  if (!isObj(v)) return null;
  const d = v.decision;
  if (d !== 1 && d !== -1 && d !== 2) return null;
  return { decision: d, reason: typeof v.reason === 'string' ? v.reason : '', at: typeof v.at === 'number' ? v.at : 0 };
}

/** Validates stored data; unknown parts fall back to empty, a non-object is refused. */
export function parseWorkflow(raw: unknown): ReviewWorkflow | null {
  if (!isObj(raw)) return null;
  const w = emptyWorkflow();
  if (isObj(raw.dual)) {
    const d = raw.dual;
    const names = Array.isArray(d.reviewers) ? d.reviewers : [];
    w.dual = {
      on: d.on === true,
      reviewers: [String(names[0] ?? 'Reviewer 1').slice(0, 40) || 'Reviewer 1', String(names[1] ?? 'Reviewer 2').slice(0, 40) || 'Reviewer 2'],
      active: d.active === 1 ? 1 : 0,
      blind: d.blind !== false,
    };
  }
  if (isObj(raw.votes)) {
    for (const [id, pair] of Object.entries(raw.votes)) {
      if (Array.isArray(pair)) w.votes[id] = [readVote(pair[0]), readVote(pair[1])];
    }
  }
  if (isObj(raw.fullText)) {
    for (const [id, r] of Object.entries(raw.fullText)) {
      if (!isObj(r)) continue;
      const st = r.status;
      if (st !== 'pending' && st !== 'not_retrieved' && st !== 'include' && st !== 'exclude') continue;
      w.fullText[id] = { status: st, reason: typeof r.reason === 'string' ? r.reason : '', note: typeof r.note === 'string' ? r.note : '' };
    }
  }
  if (Array.isArray(raw.form)) {
    for (const f of raw.form) {
      if (!isObj(f) || typeof f.id !== 'string' || typeof f.label !== 'string') continue;
      const kind = f.kind === 'number' || f.kind === 'choice' || f.kind === 'effect' ? f.kind : 'text';
      w.form.push({ id: f.id, label: f.label, kind, choices: Array.isArray(f.choices) ? f.choices.map(String) : [] });
    }
  }
  if (isObj(raw.extraction)) {
    for (const [id, row] of Object.entries(raw.extraction)) {
      if (!isObj(row)) continue;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(row)) if (typeof v === 'string') out[k] = v;
      w.extraction[id] = out;
    }
  }
  if (raw.stage === 'conflicts' || raw.stage === 'fulltext' || raw.stage === 'extract') w.stage = raw.stage;
  return w;
}

/**
 * Stored shape: one workflow per review project (`review-<libraryId>`). It lives on this device
 * only: votes, full-text decisions and extraction are not part of LAN sync.
 */
type WorkflowStore = { projects: Record<string, ReviewWorkflow> };

function parseStore(raw: unknown): WorkflowStore | null {
  if (!isObj(raw)) return null;
  const out: WorkflowStore = { projects: {} };
  if (isObj(raw.projects)) {
    for (const [id, w] of Object.entries(raw.projects)) {
      const parsed = parseWorkflow(w);
      if (parsed) out.projects[id] = parsed;
    }
    return out;
  }
  return null;
}

const loadStore = (): WorkflowStore =>
  loadLocalJson(REVIEW_WORKFLOW_KEY, 'the review workflow (dual screening, full text, extraction)', parseStore, () => ({ projects: {} }));

export function loadWorkflow(projectId: string): ReviewWorkflow {
  return loadStore().projects[projectId] ?? emptyWorkflow();
}

export function saveWorkflow(projectId: string, w: ReviewWorkflow): boolean {
  const store = loadStore();
  store.projects[projectId] = w;
  return saveLocalJson(REVIEW_WORKFLOW_KEY, store, 'the review workflow');
}

// --- Dual screening ---------------------------------------------------------------------------

export type VoteOutcome = { kind: 'waiting' } | { kind: 'agree'; decision: 1 | -1 | 2; reason: string } | { kind: 'conflict' };

/** What two votes mean: wait for the other reviewer, an agreed decision, or a conflict to resolve. */
export function voteOutcome(pair: [ReviewVote | null, ReviewVote | null] | undefined): VoteOutcome {
  const [a, b] = pair ?? [null, null];
  if (!a || !b) return { kind: 'waiting' };
  if (a.decision !== b.decision) return { kind: 'conflict' };
  const reasons = [...new Set([a.reason, b.reason].map((r) => r.trim()).filter(Boolean))];
  return { kind: 'agree', decision: a.decision, reason: reasons.join('; ') };
}

/** Records the active reviewer still has to vote on (not yet decided, no vote from them). */
export function queueFor(w: ReviewWorkflow, pool: ScreeningDoc[]): ScreeningDoc[] {
  const r = w.dual.active;
  return pool.filter((d) => d.decision === 0 && !w.votes[d.id]?.[r]).sort((a, b) => b.score - a.score);
}

/** Records where both reviewers voted differently and no final decision has been made yet. */
export function conflictsIn(w: ReviewWorkflow, pool: ScreeningDoc[]): ScreeningDoc[] {
  return pool.filter((d) => d.decision === 0 && voteOutcome(w.votes[d.id]).kind === 'conflict');
}

export interface DualAgreement {
  /** Records both reviewers voted on. */
  n: number;
  agree: number;
  /** Cohen's kappa over include / exclude / maybe; null when it is undefined (n = 0 or chance agreement 1). */
  kappa: number | null;
  /** 2×2 counts over records where both votes are include or exclude. */
  a: number;
  b: number;
  c: number;
  d: number;
}

/** Agreement between the two reviewers, computed from their actual votes. */
export function dualAgreement(w: ReviewWorkflow): DualAgreement {
  const cats = [1, -1, 2] as const;
  const m = new Map<string, number>();
  let n = 0;
  let agree = 0;
  let a = 0;
  let b = 0;
  let c = 0;
  let d = 0;
  for (const pair of Object.values(w.votes)) {
    const [x, y] = pair;
    if (!x || !y) continue;
    n++;
    if (x.decision === y.decision) agree++;
    m.set(`${x.decision}|${y.decision}`, (m.get(`${x.decision}|${y.decision}`) ?? 0) + 1);
    if (x.decision === 1 && y.decision === 1) a++;
    else if (x.decision === 1 && y.decision === -1) b++;
    else if (x.decision === -1 && y.decision === 1) c++;
    else if (x.decision === -1 && y.decision === -1) d++;
  }
  let kappa: number | null = null;
  if (n > 0) {
    const po = agree / n;
    let pe = 0;
    for (const k of cats) {
      let row = 0;
      let col = 0;
      for (const j of cats) {
        row += m.get(`${k}|${j}`) ?? 0;
        col += m.get(`${j}|${k}`) ?? 0;
      }
      pe += (row / n) * (col / n);
    }
    kappa = pe < 1 ? (po - pe) / (1 - pe) : null;
  }
  return { n, agree, kappa, a, b, c, d };
}

// --- Full-text stage --------------------------------------------------------------------------

/** Counts for the PRISMA full-text boxes: sought, not retrieved, assessed, excluded with reasons, included. */
export function fullTextTally(w: ReviewWorkflow, pool: ScreeningDoc[]): FullTextTally {
  const sought = pool.filter((d) => d.decision === 1);
  const reasons = new Map<string, number>();
  let notRetrieved = 0;
  let included = 0;
  let excluded = 0;
  let pending = 0;
  for (const d of sought) {
    const r = w.fullText[d.id];
    if (!r || r.status === 'pending') pending++;
    else if (r.status === 'not_retrieved') notRetrieved++;
    else if (r.status === 'include') included++;
    else {
      excluded++;
      const why = r.reason.trim() || 'No reason given';
      reasons.set(why, (reasons.get(why) ?? 0) + 1);
    }
  }
  return {
    sought: sought.length,
    notRetrieved,
    assessed: included + excluded,
    included,
    excluded,
    reasons: [...reasons.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([reason, count]) => ({ reason, count })),
    pending,
  };
}

/** Records that passed full text (the studies extraction is for). */
export function includedStudies(w: ReviewWorkflow, pool: ScreeningDoc[]): ScreeningDoc[] {
  return pool.filter((d) => d.decision === 1 && w.fullText[d.id]?.status === 'include');
}

// --- Extraction -------------------------------------------------------------------------------

/** CSV of the extraction table: one row per included study, one column per field. */
export function extractionCsv(w: ReviewWorkflow, studies: ScreeningDoc[]): string {
  const head = ['id', 'title', 'year', ...w.form.map((f) => f.label)].map(csvCell).join(',');
  const rows = studies.map((s) =>
    [s.id, s.title, s.year ? String(s.year) : '', ...w.form.map((f) => w.extraction[s.id]?.[f.id] ?? '')].map(csvCell).join(',')
  );
  return [head, ...rows].join('\n');
}

/** Problems with one extracted value (a number field holding text, a choice not on the list). */
export function extractionProblem(f: ExtractionField, value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (f.kind === 'number' && !Number.isFinite(Number(v))) return `“${f.label}” needs a number.`;
  if (f.kind === 'choice' && f.choices.length > 0 && !f.choices.includes(v)) return `“${f.label}” must be one of: ${f.choices.join(', ')}.`;
  return null;
}

/** Effect-size cells from the extraction table, ready for the meta-analysis import. */
export function extractionEffectPapers(pool: ScreeningDoc[], w: ReviewWorkflow): { docId: string; label: string; year: number | null; cells: { column: string; text: string }[] }[] {
  const fields = w.form.filter((f) => f.kind === 'effect');
  if (fields.length === 0) return [];
  return includedStudies(w, pool)
    .map((s) => {
      const first = (s.authors.split(/[;,]/)[0] ?? '').trim() || s.title.slice(0, 30);
      const many = /[;,]|\band\b|&/.test(s.authors);
      return {
        docId: s.id,
        label: many ? `${first} et al.` : first,
        year: s.year > 0 ? s.year : null,
        cells: fields.map((f) => ({ column: `Extraction · ${f.label}`, text: w.extraction[s.id]?.[f.id] ?? '' })).filter((c) => c.text.trim()),
      };
    })
    .filter((p) => p.cells.length > 0);
}

/** Full-text and two-reviewer numbers for the PRISMA lab (left out when there are none yet). */
export function reviewSummaryExtras(pool: ScreeningDoc[], w: ReviewWorkflow): { fullText?: FullTextTally; dual?: { a: number; b: number; c: number; d: number } } {
  const ft = fullTextTally(w, pool);
  const ag = dualAgreement(w);
  return {
    ...(ft.assessed + ft.notRetrieved > 0 ? { fullText: ft } : {}),
    ...(ag.a + ag.b + ag.c + ag.d > 0 ? { dual: { a: ag.a, b: ag.b, c: ag.c, d: ag.d } } : {}),
  };
}
