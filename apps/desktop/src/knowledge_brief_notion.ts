// Sends a paper's 7-slot brief from the research copilot to a "Paper Briefs" database in the
// Notion-style suite: one row per paper (linked to the paper), the slots in the row's page body.
// Re-sending updates the brief section and keeps the user's own status, tags and notes.

import { loadSuiteState, refreshActiveMountIfConnected, saveSuiteState } from './knowledge_state';
import type { NotionSuiteState, ResearchDatabase } from './knowledge_types';
import { currentMonthIso, todayIsoDate, uid } from './knowledge_util';

export interface PaperBriefForNotion {
  docId: string;
  citekey: string;
  title: string;
  year: number | null;
  slots: { label: string; value: string; page: number }[];
}

export const BRIEF_DB_NAME = 'Paper Briefs';
const BRIEF_HEADING = '## 7-slot brief';

function newBriefDatabase(makeId: (p: string) => string): ResearchDatabase {
  return {
    id: makeId('db'),
    name: BRIEF_DB_NAME,
    icon: '🧾',
    description: 'One row per paper, sent from the CPU AI Lab 7-slot brief. The brief is in each row’s page.',
    properties: [
      { id: 'title', name: 'Paper', type: 'title', aggregation: 'count' },
      { id: 'paper_rel', name: '@Paper', type: 'paper_relation', aggregation: 'none' },
      { id: 'year', name: 'Year', type: 'number', aggregation: 'none' },
      { id: 'status', name: 'Brief status', type: 'status', options: ['Draft', 'Checked'], aggregation: 'none' },
      { id: 'tags', name: 'Tags', type: 'tags', aggregation: 'none' },
    ],
    rows: [],
    activeView: 'table',
    groupByPropId: 'status',
    calendarDatePropId: '',
    ganttStartPropId: '',
    ganttEndPropId: '',
    ganttScale: 'months',
    calendarMonthIso: currentMonthIso(),
    filterCombine: 'and',
    filters: [],
    sorts: [],
    searchQuery: '',
  };
}

export function briefMarkdown(brief: PaperBriefForNotion, day: string): string {
  return [
    `${BRIEF_HEADING} (sent ${day})`,
    '',
    ...brief.slots.map((s) => `**${s.label}** (p. ${s.page}): ${s.value.trim() || '—'}`),
  ].join('\n\n');
}

/** Replaces an earlier brief section (from its heading to the next level-2 heading) or appends one. */
export function replaceBriefSection(notesMd: string, section: string): string {
  const start = notesMd.indexOf(BRIEF_HEADING);
  if (start < 0) return notesMd.trim() ? `${notesMd.replace(/\s+$/, '')}\n\n${section}` : section;
  const rest = notesMd.slice(start + BRIEF_HEADING.length);
  const next = rest.search(/\n## /);
  const end = next < 0 ? notesMd.length : start + BRIEF_HEADING.length + next;
  return `${notesMd.slice(0, start)}${section}${notesMd.slice(end)}`.replace(/\n{3,}/g, '\n\n');
}

/**
 * Pure core: adds or updates the paper's row in the "Paper Briefs" database (creating the database
 * on first use). Mutates `notion` and reports what happened.
 */
export function upsertBriefRow(
  notion: NotionSuiteState,
  brief: PaperBriefForNotion,
  day: string,
  nowIso: string,
  makeId: (p: string) => string
): { dbId: string; rowId: string; createdDb: boolean; createdRow: boolean } {
  let db = notion.databases.find((d) => d.name === BRIEF_DB_NAME && d.properties.some((p) => p.type === 'paper_relation'));
  const createdDb = !db;
  if (!db) {
    db = newBriefDatabase(makeId);
    notion.databases.push(db);
  }
  const relProp = db.properties.find((p) => p.type === 'paper_relation')?.id ?? 'paper_rel';
  const section = briefMarkdown(brief, day);
  let row = db.rows.find((r) => r.cells[relProp] === brief.docId);
  const createdRow = !row;
  const rowTitle = `@${brief.citekey}: ${brief.title}`.slice(0, 160);
  if (!row) {
    row = {
      id: makeId('dbrow'),
      cells: { title: rowTitle, [relProp]: brief.docId, year: brief.year, status: 'Draft', tags: ['brief'] },
      notesMd: section,
      checklist: [],
      createdAt: nowIso,
    };
    db.rows.unshift(row);
  } else {
    row.cells.title = rowTitle;
    if (brief.year !== null) row.cells.year = brief.year;
    row.notesMd = replaceBriefSection(row.notesMd, section);
  }
  notion.activeDbId = db.id;
  notion.peekRowId = row.id;
  return { dbId: db.id, rowId: row.id, createdDb, createdRow };
}

/** Saves the brief into the knowledge suites and refreshes an open Notion view. */
export function sendPaperBriefToNotion(brief: PaperBriefForNotion): { createdDb: boolean; createdRow: boolean } {
  const state = loadSuiteState();
  const res = upsertBriefRow(state.notion, brief, todayIsoDate(), new Date().toISOString(), uid);
  if (!saveSuiteState(state)) throw new Error('Could not save the paper brief.');
  refreshActiveMountIfConnected();
  return { createdDb: res.createdDb, createdRow: res.createdRow };
}
