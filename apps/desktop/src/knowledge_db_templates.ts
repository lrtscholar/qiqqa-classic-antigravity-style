// Research database templates for the Notion-style suite. A template is a schema (typed
// properties, views, relations) with no rows: Folio Studio never ships made-up records.
import type { DbPropertyDef, NotionSuiteState, ResearchDatabase } from './knowledge_types';
import { currentMonthIso } from './knowledge_util';
import { newId } from './new_id';
import { STARTER_BOARD } from './focus_board';

const PRIORITY: DbPropertyDef = {
  id: 'priority',
  name: 'Priority',
  type: 'priority',
  options: ['Critical', 'High', 'Medium', 'Low'],
  aggregation: 'none',
};
const TAGS: DbPropertyDef = { id: 'tags', name: 'Tags', type: 'tags', aggregation: 'none' };

interface DbTemplate {
  key: string;
  name: string;
  icon: string;
  description: string;
  properties: DbPropertyDef[];
  activeView?: ResearchDatabase['activeView'];
  calendarDatePropId: string;
  ganttStartPropId: string;
  ganttEndPropId: string;
  sortPropId?: string;
}

const TEMPLATES: DbTemplate[] = [
  {
    key: 'publications',
    name: STARTER_BOARD.name,
    icon: '📝',
    description: 'Manuscripts from drafting through submission, review, revise-and-resubmit and acceptance.',
    properties: [
      { id: 'title', name: 'Title', type: 'title', aggregation: 'count' },
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: ['Idea', 'Drafting', 'Submitted', 'Under Review', 'R&R', 'Accepted'],
        aggregation: 'none',
      },
      PRIORITY,
      { id: 'venue', name: 'Target Venue', type: 'text', aggregation: 'none' },
      { id: 'start_date', name: 'Start Date', type: 'date', aggregation: 'min' },
      { id: 'deadline', name: 'Deadline', type: 'date', aggregation: 'min' },
      { id: 'camera_ready', name: 'Checklist Ready', type: 'checkbox', aggregation: 'percent_done' },
      { id: 'paper_rel', name: 'Anchor @Paper', type: 'paper_relation', aggregation: 'none' },
      { id: 'days_left', name: 'Days Until Due', type: 'formula', formulaExpr: 'daysUntil(Deadline)', aggregation: 'min' },
      TAGS,
    ],
    calendarDatePropId: 'deadline',
    ganttStartPropId: 'start_date',
    ganttEndPropId: 'deadline',
    sortPropId: 'deadline',
  },
  {
    key: 'experiments',
    name: 'Experiments & Empirical Runs',
    icon: '🧪',
    description: 'Analysis runs and specifications with their metric, baseline and reproducibility check.',
    properties: [
      { id: 'title', name: 'Run / Hypothesis', type: 'title', aggregation: 'count' },
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: ['Queued', 'Running', 'Completed', 'Validated', 'Failed'],
        aggregation: 'none',
      },
      PRIORITY,
      { id: 'dataset', name: 'Dataset', type: 'text', aggregation: 'none' },
      { id: 'start_date', name: 'Run Start', type: 'date', aggregation: 'min' },
      { id: 'end_date', name: 'Completed On', type: 'date', aggregation: 'max' },
      { id: 'metric', name: 'Primary Metric', type: 'number', aggregation: 'max' },
      { id: 'baseline', name: 'Baseline Metric', type: 'number', aggregation: 'avg' },
      { id: 'repro', name: 'Deterministic Seed', type: 'checkbox', aggregation: 'percent_done' },
      {
        id: 'lift',
        name: 'Delta Pts',
        type: 'formula',
        formulaExpr: 'round((Primary Metric - Baseline Metric) * 100, 2)',
        aggregation: 'avg',
      },
      TAGS,
    ],
    calendarDatePropId: 'end_date',
    ganttStartPropId: 'start_date',
    ganttEndPropId: 'end_date',
  },
  {
    key: 'grants',
    name: 'Grants, Fellowships & Conference Deadlines',
    icon: '🏛️',
    description: 'Funding proposals, fellowships, travel awards and calls for papers with their deadlines.',
    properties: [
      { id: 'title', name: 'Opportunity / CFP', type: 'title', aggregation: 'count' },
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: ['Scoping', 'Writing Proposal', 'Internal Review', 'Submitted', 'Awarded'],
        aggregation: 'none',
      },
      PRIORITY,
      { id: 'agency', name: 'Agency / Sponsor', type: 'text', aggregation: 'none' },
      { id: 'open_date', name: 'Prep Start', type: 'date', aggregation: 'min' },
      { id: 'deadline', name: 'Submission Deadline', type: 'date', aggregation: 'min' },
      { id: 'amount', name: 'Budget', type: 'number', aggregation: 'sum' },
      { id: 'letters', name: 'Letters Ready', type: 'checkbox', aggregation: 'percent_done' },
      {
        id: 'countdown',
        name: 'Days Remaining',
        type: 'formula',
        formulaExpr: 'daysUntil(Submission Deadline)',
        aggregation: 'min',
      },
      TAGS,
    ],
    activeView: 'kanban',
    calendarDatePropId: 'deadline',
    ganttStartPropId: 'open_date',
    ganttEndPropId: 'deadline',
    sortPropId: 'deadline',
  },
  {
    key: 'referee',
    name: 'Peer-Review Referee Queue',
    icon: '⚖️',
    description: 'Review invitations, your recommendation, rubric scores and report due dates.',
    properties: [
      { id: 'title', name: 'Manuscript ID & Topic', type: 'title', aggregation: 'count' },
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: ['Invited', 'Reading', 'Drafting Report', 'Submitted Review', 'Rebuttal Phase'],
        aggregation: 'none',
      },
      PRIORITY,
      {
        id: 'rec',
        name: 'Recommendation',
        type: 'select',
        options: ['Accept', 'Minor Revision', 'Major Revision', 'Reject'],
        aggregation: 'none',
      },
      { id: 'assigned', name: 'Assigned Date', type: 'date', aggregation: 'min' },
      { id: 'due_date', name: 'Report Due', type: 'date', aggregation: 'min' },
      { id: 'novelty', name: 'Novelty (1-10)', type: 'number', aggregation: 'avg' },
      { id: 'soundness', name: 'Soundness (1-10)', type: 'number', aggregation: 'avg' },
      { id: 'done', name: 'Submitted', type: 'checkbox', aggregation: 'percent_done' },
      {
        id: 'weighted',
        name: 'Weighted Score',
        type: 'formula',
        formulaExpr: 'round(Novelty (1-10) * 0.4 + Soundness (1-10) * 0.6, 2)',
        aggregation: 'avg',
      },
      TAGS,
    ],
    calendarDatePropId: 'due_date',
    ganttStartPropId: 'assigned',
    ganttEndPropId: 'due_date',
    sortPropId: 'due_date',
  },
  {
    key: 'qualitative',
    name: 'Qualitative Interview & Case Tracker',
    icon: '🎙️',
    description: 'Informants and cases with consent, transcription and coding progress.',
    properties: [
      { id: 'title', name: 'Case / Informant Code', type: 'title', aggregation: 'count' },
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: ['Recruiting', 'Scheduled', 'Transcribed', 'Open Coded', 'Axial Coded'],
        aggregation: 'none',
      },
      PRIORITY,
      { id: 'cohort', name: 'Site / Cohort', type: 'text', aggregation: 'none' },
      { id: 'session_date', name: 'Interview Date', type: 'date', aggregation: 'min' },
      { id: 'followup_date', name: 'Member-Check Date', type: 'date', aggregation: 'max' },
      { id: 'duration', name: 'Duration Min', type: 'number', aggregation: 'sum' },
      { id: 'irb_ok', name: 'Consent Signed', type: 'checkbox', aggregation: 'percent_done' },
      {
        id: 'coding_hrs',
        name: 'Est Coding Hrs',
        type: 'formula',
        formulaExpr: 'round(Duration Min / 15, 1)',
        aggregation: 'sum',
      },
      { id: 'tags', name: 'Emergent Codes', type: 'tags', aggregation: 'none' },
    ],
    calendarDatePropId: 'session_date',
    ganttStartPropId: 'session_date',
    ganttEndPropId: 'followup_date',
  },
  {
    key: 'irb',
    name: 'IRB / Ethics Protocols',
    icon: '🛡️',
    description: 'Ethics protocols and amendments: review type, approval and expiry dates, consent and data-plan checks.',
    properties: [
      { id: 'title', name: 'Protocol Title', type: 'title', aggregation: 'count' },
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: ['Drafting', 'Submitted', 'Revisions Requested', 'Approved', 'Exempt', 'Expired', 'Closed'],
        aggregation: 'none',
      },
      { id: 'protocol_no', name: 'Protocol No.', type: 'text', aggregation: 'none' },
      {
        id: 'review_type',
        name: 'Review Type',
        type: 'select',
        options: ['Exempt', 'Expedited', 'Full Board'],
        aggregation: 'none',
      },
      {
        id: 'risk',
        name: 'Risk Level',
        type: 'select',
        options: ['Minimal', 'Greater than minimal'],
        aggregation: 'none',
      },
      { id: 'submitted', name: 'Submitted On', type: 'date', aggregation: 'min' },
      { id: 'approved', name: 'Approved On', type: 'date', aggregation: 'min' },
      { id: 'expires', name: 'Expires On', type: 'date', aggregation: 'min' },
      { id: 'consent_ok', name: 'Consent Forms Approved', type: 'checkbox', aggregation: 'percent_done' },
      { id: 'dmp_ok', name: 'Data Plan Approved', type: 'checkbox', aggregation: 'percent_done' },
      { id: 'target_n', name: 'Target Participants', type: 'number', aggregation: 'sum' },
      { id: 'enrolled_n', name: 'Enrolled', type: 'number', aggregation: 'sum' },
      {
        id: 'enrol_pct',
        name: 'Enrolment %',
        type: 'formula',
        formulaExpr: 'round(Enrolled / Target Participants * 100, 0)',
        aggregation: 'avg',
      },
      { id: 'expiry_days', name: 'Days To Expiry', type: 'formula', formulaExpr: 'daysUntil(Expires On)', aggregation: 'min' },
      TAGS,
    ],
    calendarDatePropId: 'expires',
    ganttStartPropId: 'approved',
    ganttEndPropId: 'expires',
    sortPropId: 'expires',
  },
  {
    key: 'reading',
    name: 'Reading Queue',
    icon: '📚',
    description: 'Papers to read, with status, the library paper, a rating and the date you finished.',
    properties: [
      { id: 'title', name: 'Paper / Chapter', type: 'title', aggregation: 'count' },
      {
        id: 'status',
        name: 'Status',
        type: 'status',
        options: ['To Read', 'Reading', 'Read', 'Synthesised'],
        aggregation: 'none',
      },
      PRIORITY,
      { id: 'paper_rel', name: '@Paper', type: 'paper_relation', aggregation: 'none' },
      { id: 'added', name: 'Added On', type: 'date', aggregation: 'min' },
      { id: 'finished', name: 'Finished On', type: 'date', aggregation: 'max' },
      { id: 'rating', name: 'Rating', type: 'rating', aggregation: 'avg' },
      TAGS,
    ],
    activeView: 'kanban',
    calendarDatePropId: 'finished',
    ganttStartPropId: 'added',
    ganttEndPropId: 'finished',
  },
];

export const DB_TEMPLATE_CHOICES: { key: string; name: string; icon: string; description: string }[] = TEMPLATES.map(
  ({ key, name, icon, description }) => ({ key, name, icon, description })
);

export function buildCustomDatabase(name: string): ResearchDatabase {
  return {
    id: newId('customdb'),
    name: name.trim(),
    icon: '🗂️',
    description: 'Custom relational research database with typed schema, formulas, and 6 synchronized views.',
    properties: [
      { id: 'title', name: 'Title', type: 'title', aggregation: 'count' },
      { id: 'status', name: 'Status', type: 'status', options: ['Backlog', 'In Progress', 'Review', 'Done'], aggregation: 'none' },
      { id: 'priority', name: 'Priority', type: 'priority', options: ['Critical', 'High', 'Medium', 'Low'], aggregation: 'none' },
      { id: 'start_date', name: 'Start Date', type: 'date', aggregation: 'min' },
      { id: 'deadline', name: 'Deadline', type: 'date', aggregation: 'min' },
      { id: 'score', name: 'Score', type: 'number', aggregation: 'avg' },
      { id: 'verified', name: 'Verified', type: 'checkbox', aggregation: 'percent_done' },
      { id: 'rating', name: 'Rating', type: 'rating', aggregation: 'avg' },
      { id: 'paper_rel', name: 'Linked @Paper', type: 'paper_relation', aggregation: 'none' },
      { id: 'days_left', name: 'Days Left', type: 'formula', formulaExpr: 'daysUntil(Deadline)', aggregation: 'min' },
    ],
    rows: [],
    activeView: 'table',
    groupByPropId: 'status',
    calendarDatePropId: 'deadline',
    ganttStartPropId: 'start_date',
    ganttEndPropId: 'deadline',
    ganttScale: 'months',
    calendarMonthIso: currentMonthIso(),
    filterCombine: 'and',
    filters: [],
    sorts: [],
    searchQuery: '',
  };
}

/** Builds an empty database from a template; `id` defaults to a fresh id. */
export function buildDatabaseFromTemplate(key: string, id?: string): ResearchDatabase | null {
  const t = TEMPLATES.find((x) => x.key === key);
  if (!t) return null;
  return {
    id: id ?? newId('db'),
    name: t.name,
    icon: t.icon,
    description: t.description,
    properties: t.properties.map((p) => ({ ...p, options: p.options ? [...p.options] : undefined })),
    rows: [],
    activeView: t.activeView ?? 'table',
    groupByPropId: 'status',
    calendarDatePropId: t.calendarDatePropId,
    ganttStartPropId: t.ganttStartPropId,
    ganttEndPropId: t.ganttEndPropId,
    ganttScale: 'months',
    calendarMonthIso: currentMonthIso(),
    filterCombine: 'and',
    filters: [],
    sorts: t.sortPropId ? [{ id: `s-${t.key}`, propId: t.sortPropId, dir: 'asc' }] : [],
    searchQuery: '',
  };
}

/**
 * Two-way relation between two databases, with the paired properties pointing at each other
 * (Notion's "Show on <other database>"). Adds both properties and returns their ids.
 */
export function addTwoWayRelation(
  a: ResearchDatabase,
  b: ResearchDatabase,
  nameOnA: string,
  nameOnB: string,
  ids?: { onA: string; onB: string }
): { onA: string; onB: string } {
  const onA = ids?.onA ?? newId('rel');
  const onB = ids?.onB ?? newId('rel');
  a.properties.push({ id: onA, name: nameOnA, type: 'relation', relationDbId: b.id, relationReversePropId: a === b ? undefined : onB, aggregation: 'none' });
  if (a !== b) {
    b.properties.push({ id: onB, name: nameOnB, type: 'relation', relationDbId: a.id, relationReversePropId: onA, aggregation: 'none' });
  }
  return { onA, onB };
}

/** The databases a fresh profile starts with: every template, empty, with the useful relations wired. */
export function buildStarterNotionState(): NotionSuiteState {
  const byKey = (k: string) => buildDatabaseFromTemplate(k, k === 'publications' ? STARTER_BOARD.id : `db-${k}`)!;
  const pubs = byKey('publications');
  const exps = byKey('experiments');
  const qual = byKey('qualitative');
  const irb = byKey('irb');
  const dbs = [pubs, exps, byKey('grants'), byKey('referee'), qual, irb, byKey('reading')];

  // Experiments ↔ Publications, with rollups on the paper side.
  addTwoWayRelation(exps, pubs, 'For Paper', 'Experiments', { onA: 'rel_paper', onB: 'rel_experiments' });
  pubs.properties.push(
    {
      id: 'roll_runs',
      name: 'Runs',
      type: 'rollup',
      rollupRelationPropId: 'rel_experiments',
      rollupTargetPropId: 'title',
      rollupFn: 'count',
      aggregation: 'sum',
    },
    {
      id: 'roll_repro',
      name: 'Runs Reproducible',
      type: 'rollup',
      rollupRelationPropId: 'rel_experiments',
      rollupTargetPropId: 'repro',
      rollupFn: 'percent_checked',
      aggregation: 'none',
    }
  );
  // IRB protocols ↔ interviews, with consent coverage rolled up on the protocol.
  addTwoWayRelation(irb, qual, 'Interviews', 'IRB Protocol', { onA: 'rel_interviews', onB: 'rel_protocol' });
  irb.properties.push({
    id: 'roll_consent',
    name: 'Consent Signed',
    type: 'rollup',
    rollupRelationPropId: 'rel_interviews',
    rollupTargetPropId: 'irb_ok',
    rollupFn: 'percent_checked',
    aggregation: 'none',
  });
  return { databases: dbs, activeDbId: pubs.id, peekRowId: null };
}
