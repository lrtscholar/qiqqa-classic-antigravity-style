// Programmatic knowledge-suite actions used by the rest of the app: literature notes, Anki decks from highlights, quick capture, summary metrics.
import type { DocRecord, SrsCardItem } from './bridge';
import { noteSourceUrl } from './reader_clip_events';
import { activePdfId } from './pdf_file_details';
import { literaturePrefix, literatureText, refreshLiteratureSource } from './literature_source';
import { isChapterSource } from './source_metadata';
import { sourceLocator } from './research_project';
import {
  getActiveMountCtx,
  loadSuiteState,
  refreshActiveMountIfConnected,
  refreshActiveMountUnlessEditing,
  saveSuiteState,
  withKnowledgeWrite,
} from './knowledge_state';
import type { AnkiCardExtraMeta, DbCellValue, DbRowRecord, ResearchDatabase, VaultNote } from './knowledge_types';
import { blockedInsert } from './knowledge_db_wip';
import { offsetIsoDate, todayIsoDate, uid, DEFAULT_ANKI_DECK } from './knowledge_util';
import { mergeDatabaseInPlace } from './notion_db_merge';
import { RESEARCH_TODOS_DB_ID, rowFromTodo } from './home_todo_sync';
import { inspectBoardTask, pendingBoardTasks, rememberBoardTask } from './focus_board';
import type { ResearchTodoItem } from './qiqqa_start_hub_state';
import { reportLocalStoreProblem } from './local_store';
import { conflictReason, mergeImported, noteImportHash, stableHash, type ConflictReason } from './import_merge_core';

// ============================================================================
// REQUIRED PROGRAMMATIC EXPORTS (#4, #5, #6, #7)
// ============================================================================

// A library can have the same document IDs and keys as another library. Older
// notes with no recorded origin remain available for explicit editing in Notes.
function matchesLiteratureNote(note: VaultNote, doc: DocRecord, libraryId?: string): boolean {
  if (libraryId !== note.citationLibraryId) return false;
  if (libraryId) return note.citationSource === 'literature' && note.frontmatter.docId === doc.id;
  if (note.frontmatter.docId) return note.frontmatter.docId === doc.id;
  return !!doc.citekey && note.frontmatter.citekey?.toLowerCase() === doc.citekey.toLowerCase();
}

export function hasLiteratureNoteForDoc(doc: DocRecord, libraryId?: string): boolean {
  return loadSuiteState().obsidian.notes.some((note) => matchesLiteratureNote(note, doc, libraryId));
}

interface LiteratureHighlight { page: number; text: string; semanticLabel?: string; comment?: string; provUrl?: string }
interface LiteratureOptions { silent?: boolean; libraryId?: string; isCurrent?: () => boolean; existingOnly?: boolean }

export async function createOrUpdateLiteratureNoteForDoc(
  doc: DocRecord, highlights?: LiteratureHighlight[], opts: LiteratureOptions = {},
): Promise<{ noteId: string; title: string; needsReview?: boolean } | null> {
  const saved = await withKnowledgeWrite(() => {
    if (opts.isCurrent && !opts.isCurrent()) return null;
    return updateLiteratureNote(doc, highlights, opts);
  }, null);
  if (saved && (!opts.isCurrent || opts.isCurrent())) {
    if (opts.silent) refreshActiveMountUnlessEditing();
    else refreshActiveMountIfConnected();
  }
  return saved;
}

function updateLiteratureNote(doc: DocRecord, highlights: LiteratureHighlight[] | undefined, opts: LiteratureOptions) {
  const state = loadSuiteState();
  const citekey = (doc.citekey || doc.id.slice(0, 10)).trim();
  const shortTitle = doc.title.length > 58 ? `${doc.title.slice(0, 55)}...` : doc.title;
  const targetTitle = `LitNote — @${citekey}: ${shortTitle}`;
  const nowIso = new Date().toISOString();

  const matches = state.obsidian.notes.filter((note) => matchesLiteratureNote(note, doc, opts.libraryId));
  if (matches.length > 1) return null;
  const existing = matches[0];
  if (!existing && opts.existingOnly) return null;
  if (!opts.silent && !state.obsidian.notes.length) state.obsidian.workspaceMode = 'split';

  const hlLines: string[] = [];
  const locator = (page: number) => sourceLocator(page, isChapterSource(doc));
  if (highlights && highlights.length > 0) {
    for (const h of highlights) {
      const label = (h.semanticLabel || 'evidence').toLowerCase();
      const calloutType =
        label.includes('claim') || label.includes('hypothes')
          ? 'claim'
          : label.includes('warn') || label.includes('limit')
            ? 'warning'
            : label.includes('quest')
              ? 'question'
              : 'evidence';
      const url = h.provUrl || (opts.libraryId ? noteSourceUrl(doc.id, h.page, opts.libraryId, activePdfId(doc)) : undefined);
      hlLines.push(
        `> [!${calloutType}] Highlight (${url ? `[${locator(h.page)} ↗](${url})` : locator(h.page)})${h.semanticLabel ? ` — ${literatureText(h.semanticLabel)}` : ''}\n> "${literatureText(h.text.trim())}"${h.comment ? `\n> *Reader Commentary*: ${literatureText(h.comment.trim())}` : ''}`
      );
    }
  } else {
    hlLines.push(
      `> [!note] Abstract Excerpt\n> ${literatureText((doc.abstract_text || 'Open paper in Reader to extract anchored highlights.').trim())}`
    );
  }

  const portalFormulas = (doc.portals || [])
    .filter((p) => p.formula && p.formula.trim().length > 0)
    .map((p) => `- **${literatureText(p.label)}** (${locator(p.page ?? 1)}):\n$$${p.formula!.trim()}$$`)
    .join('\n');

  const source = {
    title: targetTitle,
    beforeKey: `# ${literatureText(doc.title)}

> [!note] Bibliographic Provenance
> - **Authors**: ${literatureText(doc.authors_display || 'Unknown')} (${doc.year ?? 'n.d.'})
> - **Venue**: ${literatureText(doc.venue || 'Working Paper')} | **Citekey**: [[@${opts.libraryId ? noteSourceUrl(doc.id, undefined, opts.libraryId) + '|@' : ''}`,
    citekey,
    afterKey: `]]${doc.doi ? ` | **DOI**: \`${doc.doi}\`` : ''}
> - **Reading Stage**: ${doc.reading_stage} | **Rating**: ${'★'.repeat(Math.max(0, Math.min(5, doc.rating || 0)))}

## Abstract
${literatureText(doc.abstract_text || 'No abstract recorded.')}
${portalFormulas ? `\n## Key Equations & Portals\n${portalFormulas}\n` : ''}
## Synced Highlights & Claims (${highlights?.length ?? 0})
${hlLines.join('\n\n')}

`,
    tags: Array.from(new Set(['literature-note', ...(doc.tags || []), ...(doc.auto_tags || [])].filter(Boolean))),
    aliases: Array.from(new Set([citekey, `@${citekey}`, doc.title])),
  };

  if (existing) {
    const refreshed = refreshLiteratureSource(existing, source);
    existing.updatedAt = nowIso;
    if (!opts.silent) state.obsidian.activeNoteId = existing.id;
    if (!saveSuiteState(state)) return null;
    return { noteId: existing.id, title: existing.title, needsReview: !refreshed };
  }

  const created: VaultNote = {
    id: uid('litnote'),
    citationLibraryId: opts.libraryId,
    citationSource: 'literature',
    literatureSource: source,
    title: targetTitle,
    folder: '10 Literature Notes',
    pinned: false,
    frontmatter: {
      tags: [...source.tags],
      aliases: [...source.aliases],
      status: 'literature',
      citekey,
      docId: doc.id,
    },
    body: literaturePrefix(source) + '## Personal Synthesis & Connections\n\n',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (!state.obsidian.folders.includes('10 Literature Notes')) {
    state.obsidian.folders.push('10 Literature Notes');
  }
  state.obsidian.notes.unshift(created);
  if (!opts.silent) state.obsidian.activeNoteId = created.id;
  if (!saveSuiteState(state)) return null;
  return { noteId: created.id, title: created.title };
}

export function clozeifySentence(sentence: string): string {
  const cleaned = sentence.trim();
  if (/\{\{c\d+::/.test(cleaned)) return cleaned;
  // Mask the longest informative scholarly noun/phrase token (>= 6 chars)
  const words = cleaned.split(/\s+/);
  let bestIdx = -1;
  let bestLen = 0;
  for (let i = 0; i < words.length; i++) {
    const stripped = words[i].replace(/[^a-zA-Z0-9-]/g, '');
    if (stripped.length >= 6 && stripped.length > bestLen) {
      bestLen = stripped.length;
      bestIdx = i;
    }
  }
  if (bestIdx >= 0) {
    const token = words[bestIdx];
    const m = /^([^a-zA-Z0-9]*)([a-zA-Z0-9-]+)([^a-zA-Z0-9]*)$/.exec(token);
    if (m) {
      words[bestIdx] = `${m[1]}{{c1::${m[2]}::key term}}${m[3]}`;
      return words.join(' ');
    }
  }
  const pivot = Math.max(1, Math.floor(words.length * 0.65));
  return `${words.slice(0, pivot).join(' ')} {{c1::${words.slice(pivot).join(' ')}::completion}}`;
}

export function autoGenerateAnkiDeckFromDocHighlights(
  doc: DocRecord,
  highlights: { page: number; text: string; semanticLabel?: string; comment?: string }[]
): Promise<SrsCardItem[] | null> {
  return withKnowledgeWrite(() => generateCards(doc, highlights), null);
}

function generateCards(
  doc: DocRecord,
  highlights: { page: number; text: string; semanticLabel?: string; comment?: string }[]
): SrsCardItem[] | null {
  const state = loadSuiteState();
  const citekey = doc.citekey || doc.id.slice(0, 10);
  const now = Date.now();
  const createdCards: SrsCardItem[] = [];
  const existingFronts = new Set(state.anki.cards.map((c) => c.front.trim().toLowerCase()));

  const sourceItems: { page: number; text: string; semanticLabel?: string; comment?: string }[] =
    highlights && highlights.length > 0
      ? highlights
      : (doc.abstract_text || doc.title)
          .split(/(?<=[.!?])\s+/)
          .filter((s) => s.trim().length > 28)
          .slice(0, 4)
          .map((s, idx) => ({
            page: 1,
            text: s.trim(),
            semanticLabel: idx === 0 ? 'Core Claim' : idx === 1 ? 'Methodology' : 'Key Finding',
          }));

  for (const item of sourceItems) {
    const sem = (item.semanticLabel || '').toLowerCase();
    const deck =
      sem.includes('method') || sem.includes('economet') || sem.includes('model')
        ? 'Research::Methods & Econometrics'
        : sem.includes('def') || sem.includes('eq') || sem.includes('math') || item.text.includes('$')
          ? 'Research::Definitions & Equations'
          : DEFAULT_ANKI_DECK;

    if (!state.anki.decks.includes(deck)) {
      state.anki.decks.push(deck);
    }

    const clozeFront = `[${doc.authors_display || citekey}, p. ${item.page}] ${clozeifySentence(item.text)}`;
    if (!existingFronts.has(clozeFront.trim().toLowerCase())) {
      const cardId = uid('srs-hl');
      const card: SrsCardItem = {
        id: cardId,
        deck_id: deck,
        source_anchor_id: `${doc.id}#p=${item.page}`,
        card_kind: item.text.includes('$') ? 'math_formula' : 'cloze',
        source_label: `@${citekey} (p. ${item.page})`,
        front: clozeFront,
        back: `${item.comment ? `**Note**: ${item.comment}\n\n` : ''}*Source*: ${doc.title} (${doc.year ?? 'n.d.'}), p. ${item.page}.`,
        stability: 0,
        difficulty: 5.0,
        reps: 0,
        lapses: 0,
        state: 0,
        due_at_ms: now,
      };
      state.anki.cards.unshift(card);
      state.anki.cardMeta[cardId] = {
        tags: Array.from(new Set([citekey, ...(doc.tags || []), item.semanticLabel || 'highlight'].filter(Boolean))),
        flag: 'none',
        suspended: false,
        buriedUntilDay: null,
        docId: doc.id,
        docPage: item.page,
        createdAtMs: now,
      };
      existingFronts.add(clozeFront.trim().toLowerCase());
      createdCards.push(card);
    }

    // If reader added an explicit analytical comment, also generate a targeted Q&A Basic card
    if (item.comment && item.comment.trim().length > 6) {
      const qaFront = `According to **@${citekey}** (p. ${item.page}), how does the paper address: *${item.comment.trim()}*?`;
      if (!existingFronts.has(qaFront.trim().toLowerCase())) {
        const qaId = uid('srs-qa');
        const qaCard: SrsCardItem = {
          id: qaId,
          deck_id: deck,
          source_anchor_id: `${doc.id}#p=${item.page}`,
          card_kind: 'basic',
          source_label: `@${citekey} (p. ${item.page})`,
          front: qaFront,
          back: `"${item.text.trim()}"\n\n— *${doc.title}*, p. ${item.page}`,
          stability: 0,
          difficulty: 5.2,
          reps: 0,
          lapses: 0,
          state: 0,
          due_at_ms: now,
        };
        state.anki.cards.unshift(qaCard);
        state.anki.cardMeta[qaId] = {
          tags: [citekey, 'comment-qa'],
          flag: 'none',
          suspended: false,
          buriedUntilDay: null,
          docId: doc.id,
          docPage: item.page,
          createdAtMs: now,
        };
        existingFronts.add(qaFront.trim().toLowerCase());
        createdCards.push(qaCard);
      }
    }
  }

  // Also include any formula portals on the document
  for (const portal of doc.portals || []) {
    if (portal.formula && portal.formula.trim().length > 0) {
      const fFront = `State the equation for **${portal.label}** in *@${citekey}* (p. ${portal.page ?? 1}):`;
      if (!existingFronts.has(fFront.trim().toLowerCase())) {
        const fId = uid('srs-eq');
        const eqDeck = 'Research::Definitions & Equations';
        if (!state.anki.decks.includes(eqDeck)) state.anki.decks.push(eqDeck);
        const fCard: SrsCardItem = {
          id: fId,
          deck_id: eqDeck,
          source_anchor_id: `${doc.id}#p=${portal.page ?? 1}`,
          card_kind: 'math_formula',
          source_label: `@${citekey} (p. ${portal.page ?? 1})`,
          front: fFront,
          back: `$$${portal.formula.trim()}$$\n${portal.caption || ''}`,
          stability: 0,
          difficulty: 5.4,
          reps: 0,
          lapses: 0,
          state: 0,
          due_at_ms: now,
        };
        state.anki.cards.unshift(fCard);
        state.anki.cardMeta[fId] = {
          tags: [citekey, 'formula'],
          flag: 'none',
          suspended: false,
          buriedUntilDay: null,
          docId: doc.id,
          docPage: portal.page ?? 1,
          createdAtMs: now,
        };
        existingFronts.add(fFront.trim().toLowerCase());
        createdCards.push(fCard);
      }
    }
  }

  if (!saveSuiteState(state)) return null;
  const mountedCtx = getActiveMountCtx();
  if (mountedCtx) {
    mountedCtx.onMutateSrsCards?.([...state.anki.cards]);
  }
  refreshActiveMountIfConnected();
  return createdCards;
}

/** UI entry point. Acquire the shared writer before loading a snapshot or assigning an id. */
export function captureKnowledgeItem(...args: Parameters<typeof appendQuickCaptureToVault>): Promise<boolean> {
  return withKnowledgeWrite(() => appendQuickCaptureToVault(...args), false);
}

/** Synchronous mutation used only inside the serialized writer and isolated store tests. */
export function appendQuickCaptureToVault(
  text: string,
  kind: 'fleeting_note' | 'kanban_task' | 'anki_card',
  homeTask?: ResearchTodoItem,
  displayedBoardId?: string,
  onBlocked?: (message: string) => void,
): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const state = loadSuiteState();
  const nowIso = new Date().toISOString();
  // Keep live editors attached to the same objects. Undo just the staged insert on failure.
  let undo: () => void;

  if (kind === 'fleeting_note') {
    const headline = trimmed.split('\n')[0].slice(0, 48).trim();
    const newNote: VaultNote = {
      id: uid('fleeting'),
      title: `Fleeting — ${headline}`,
      folder: '00 Inbox / Fleeting',
      pinned: false,
      frontmatter: {
        tags: ['fleeting', 'quick-capture'],
        aliases: [],
        status: 'seedling',
        citekey: '',
      },
      body: `# ${headline}\n\n${trimmed}\n\n*Captured ${todayIsoDate()}*`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const previousNote = state.obsidian.activeNoteId;
    state.obsidian.notes.unshift(newNote);
    state.obsidian.activeNoteId = newNote.id;
    undo = () => {
      state.obsidian.notes.shift();
      state.obsidian.activeNoteId = previousNote;
    };
  } else if (kind === 'kanban_task') {
    // Home may have changed while the Knowledge module was loading. A receipt
    // also distinguishes a failed insert from a deleted or edited saved row.
    const pending = homeTask && pendingBoardTasks();
    if (homeTask) {
      if (!pending || homeTask.text !== trimmed || stableHash(pending.get(homeTask.id)) !== stableHash(homeTask)) return false;
      const status = inspectBoardTask(state.notion, homeTask);
      if (status !== 'copy') return status === 'saved';
    }
    // A toolbar draft belongs to the board the user saw while typing. Its
    // deletion or a switch in another window must never redirect the insert.
    const requested = homeTask?.quickCaptureBoardId;
    const targetDb = displayedBoardId !== undefined
      ? state.notion.databases.find((d) => d.id === displayedBoardId)
      : requested === '' ? state.notion.databases[0]
      : state.notion.databases.find((d) => d.id === (requested ?? state.notion.activeDbId))
        ?? (requested ? undefined : state.notion.databases[0]);
    if (!targetDb) return false;
    let row: DbRowRecord;
    if (homeTask && targetDb.id === RESEARCH_TODOS_DB_ID) {
      row = rowFromTodo(homeTask, nowIso);
    } else {
      const statusProp = targetDb.properties.find((p) => p.type === 'status');
      const prioProp = targetDb.properties.find((p) => p.type === 'priority');
      const dateProp = targetDb.properties.find((p) => p.type === 'date');
      const cells: Record<string, DbCellValue> = { title: trimmed };
      if (statusProp) cells[statusProp.id] = statusProp.options?.[0] ?? 'Todo';
      if (prioProp) cells[prioProp.id] = 'High';
      if (dateProp) cells[dateProp.id] = offsetIsoDate(7);
      row = {
        id: homeTask?.id ?? uid('dbrow'),
        cells,
        notesMd: `Quick-captured task on ${todayIsoDate()}.`,
        checklist: [],
        createdAt: nowIso,
      };
    }
    const blocked = blockedInsert(targetDb, row);
    if (blocked) {
      (onBlocked ?? reportLocalStoreProblem)(`${targetDb.name} · ${blocked}`);
      return false;
    }
    targetDb.rows.unshift(row);
    const previous = state.notion.pendingHomeRows;
    if (homeTask && pending) rememberBoardTask(state.notion, pending, homeTask, targetDb.id, targetDb.rows[0]);
    undo = () => {
      targetDb.rows.shift();
      if (previous) state.notion.pendingHomeRows = previous;
      else delete state.notion.pendingHomeRows;
    };
  } else {
    const now = Date.now();
    let front = trimmed;
    let back = 'Quick-captured active recall card.';
    let cardKind: SrsCardItem['card_kind'] = 'cloze';
    if (trimmed.includes('::') && !trimmed.includes('{{c')) {
      const parts = trimmed.split('::');
      front = parts[0].trim();
      back = parts.slice(1).join('::').trim() || back;
      cardKind = 'basic';
    } else {
      front = clozeifySentence(trimmed);
    }
    const cid = uid('srs-qc');
    const card: SrsCardItem = {
      id: cid,
      deck_id: DEFAULT_ANKI_DECK,
      source_anchor_id: null,
      card_kind: cardKind,
      source_label: 'Quick Capture',
      front,
      back,
      stability: 0,
      difficulty: 5.0,
      reps: 0,
      lapses: 0,
      state: 0,
      due_at_ms: now,
    };
    state.anki.cards.unshift(card);
    state.anki.cardMeta[cid] = {
      tags: ['quick-capture'],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: now,
    };
    undo = () => {
      state.anki.cards.shift();
      delete state.anki.cardMeta[cid];
    };
  }

  if (!saveSuiteState(state, { publishAfterSave: true })) {
    undo();
    return false;
  }
  try {
    if (kind === 'anki_card') getActiveMountCtx()?.onMutateSrsCards?.([...state.anki.cards]);
    refreshActiveMountUnlessEditing();
  } catch (error) {
    // The insert is durable. Never invite a duplicate retry for a display failure.
    reportLocalStoreProblem(`Quick Capture saved, but the view could not refresh. ${String(error)}`);
  }
  return true;
}

export function computeAnkiStreakDays(historyByDay: Record<string, number>): number {
  let streak = 0;
  let cursorOffset = 0;
  // If today has 0 reviews so far, allow streak to continue from yesterday
  if ((historyByDay[offsetIsoDate(0)] ?? 0) === 0) {
    if ((historyByDay[offsetIsoDate(-1)] ?? 0) === 0) return 0;
    cursorOffset = -1;
  }
  while (cursorOffset > -3660) {
    const count = historyByDay[offsetIsoDate(cursorOffset)] ?? 0;
    if (count > 0) {
      streak++;
      cursorOffset--;
    } else {
      break;
    }
  }
  return streak;
}

export function isCardDueToday(card: SrsCardItem, meta: AnkiCardExtraMeta | undefined): boolean {
  if (meta?.suspended) return false;
  if (meta?.buriedUntilDay && meta.buriedUntilDay >= todayIsoDate()) return false;
  if ((card.reps ?? 0) === 0 || (card.state ?? 0) === 0) return true;
  return (card.due_at_ms ?? 0) <= Date.now();
}

export function getKnowledgeSuiteSummaryMetrics(): {
  noteCount: number;
  wikiLinkCount: number;
  dbRowCount: number;
  upcomingDeadlines: { title: string; date: string; status: string }[];
  dueAnkiCount: number;
  streakDays: number;
} {
  const state = loadSuiteState();
  let wikiLinkCount = 0;
  const linkRe = /!?\[\[([^\]]+)\]\]/g;
  for (const n of state.obsidian.notes) {
    const matches = n.body.match(linkRe);
    if (matches) wikiLinkCount += matches.length;
  }

  let dbRowCount = 0;
  const upcomingDeadlines: { title: string; date: string; status: string }[] = [];
  const minCutoff = offsetIsoDate(-3);

  for (const db of state.notion.databases) {
    dbRowCount += db.rows.length;
    const dateProps = db.properties.filter((p) => p.type === 'date');
    const preferredDateProp =
      dateProps.find((p) => /deadline|due/i.test(p.name)) ?? dateProps[dateProps.length - 1];
    const statusProp = db.properties.find((p) => p.type === 'status');
    if (!preferredDateProp) continue;
    for (const row of db.rows) {
      const dateVal = String(row.cells[preferredDateProp.id] ?? '').trim();
      if (dateVal && /^\d{4}-\d{2}-\d{2}/.test(dateVal) && dateVal >= minCutoff) {
        upcomingDeadlines.push({
          title: `[${db.name}] ${String(row.cells.title ?? 'Untitled')}`,
          date: dateVal.slice(0, 10),
          status: statusProp ? String(row.cells[statusProp.id] ?? 'Open') : 'Scheduled',
        });
      }
    }
  }

  upcomingDeadlines.sort((a, b) => a.date.localeCompare(b.date));

  const dueAnkiCount = state.anki.cards.filter((c) =>
    isCardDueToday(c, state.anki.cardMeta[c.id])
  ).length;

  return {
    noteCount: state.obsidian.notes.length,
    wikiLinkCount,
    dbRowCount,
    upcomingDeadlines: upcomingDeadlines.slice(0, 12),
    dueAnkiCount,
    streakDays: computeAnkiStreakDays(state.anki.reviewHistoryByDay),
  };
}

// ============================================================================
// Notion databases for other modules (Home's to-do sync)
// ============================================================================

/** A copy of one Notion database, or null when there is none with this id. */
export function readNotionDatabase(id: string): ResearchDatabase | null {
  const db = loadSuiteState().notion.databases.find((d) => d.id === id);
  return db ? (JSON.parse(JSON.stringify(db)) as ResearchDatabase) : null;
}

/**
 * Saves `db` over the database with the same id (or adds it). Returns false, leaving the suite as
 * it was, when the write failed; the open Notion view is refreshed after a successful write.
 */
export function writeNotionDatabase(db: ResearchDatabase): boolean {
  const state = loadSuiteState();
  const dbs = state.notion.databases;
  const idx = dbs.findIndex((d) => d.id === db.id);
  // Update the live database and its rows in place (matched by id), so an open Notion view such
  // as the side-peek drawer keeps editing objects that are still saved.
  const target = idx >= 0 ? dbs[idx] : null;
  const before = target ? (JSON.parse(JSON.stringify(target)) as ResearchDatabase) : null;
  if (target) mergeDatabaseInPlace(target, JSON.parse(JSON.stringify(db)) as ResearchDatabase);
  else dbs.push(JSON.parse(JSON.stringify(db)) as ResearchDatabase);
  if (!saveSuiteState(state, { publishAfterSave: true })) {
    if (target && before) mergeDatabaseInPlace(target, before);
    else dbs.pop();
    return false;
  }
  refreshActiveMountUnlessEditing();
  return true;
}

/** Removes a database (used to undo one that a failed sync had just created). */
export function deleteNotionDatabase(id: string): boolean {
  const state = loadSuiteState();
  const idx = state.notion.databases.findIndex((d) => d.id === id);
  if (idx < 0) return true;
  const [removed] = state.notion.databases.splice(idx, 1);
  const prevActive = state.notion.activeDbId;
  if (prevActive === id) state.notion.activeDbId = state.notion.databases[0]?.id ?? '';
  if (!saveSuiteState(state, { publishAfterSave: true })) {
    state.notion.databases.splice(idx, 0, removed);
    state.notion.activeDbId = prevActive;
    return false;
  }
  refreshActiveMountUnlessEditing();
  return true;
}

/** Makes this database the one the Notion suite shows when it opens. */
export function showNotionDatabase(id: string): void {
  const state = loadSuiteState();
  if (!state.notion.databases.some((d) => d.id === id) || state.notion.activeDbId === id) return;
  state.notion.activeDbId = id;
  if (!saveSuiteState(state)) return;
  refreshActiveMountIfConnected();
}

/**
 * Adds notes made elsewhere (e.g. a Zotero import) to the vault, replacing ones with the same id.
 * A note that carries an `importHash` is replaced only while the vault's copy still has the
 * values it was imported with; one edited in Folio is kept, and listed in `conflicts` when the
 * incoming note changed too (or the vault's copy has no hash to tell). `choices` settles such
 * conflicts by note id: true takes the incoming note, false keeps the vault's copy and remembers
 * the incoming hash. `saved` is false when the vault could not be written.
 */
export function upsertVaultNotes(
  notes: VaultNote[],
  activeId?: string,
  choices?: Record<string, boolean>
): { added: number; updated: number; conflicts: { id: string; title: string; reason: ConflictReason }[]; saved: boolean } {
  const current = loadSuiteState();
  const state = {
    ...current,
    obsidian: {
      ...current.obsidian,
      notes: current.obsidian.notes.map((note) => ({ ...note })),
      folders: [...current.obsidian.folders],
    },
  };
  let added = 0;
  let updated = 0;
  const conflicts: { id: string; title: string; reason: ConflictReason }[] = [];
  for (const n of notes) {
    const i = state.obsidian.notes.findIndex((x) => x.id === n.id);
    const cur = i >= 0 ? state.obsidian.notes[i] : undefined;
    if (cur && n.importHash !== undefined) {
      const choice = choices?.[n.id];
      const outcome = choice === true ? 'updated' : choice === false ? 'kept' : mergeImported(cur, cur.importHash, n, noteImportHash);
      if (choice === false) cur.importHash = n.importHash;
      if (outcome === 'conflict') {
        conflicts.push({ id: cur.id, title: cur.title, reason: conflictReason(cur.importHash) });
        continue;
      }
      if (outcome === 'unchanged') {
        cur.importHash = n.importHash;
        continue;
      }
      if (outcome === 'kept') continue;
    }
    if (!state.obsidian.folders.includes(n.folder)) state.obsidian.folders.push(n.folder);
    if (cur) {
      state.obsidian.notes[i] = { ...cur, ...n, pinned: cur.pinned };
      updated++;
    } else {
      state.obsidian.notes.push(n);
      added++;
    }
  }
  if (activeId && state.obsidian.notes.some((n) => n.id === activeId)) state.obsidian.activeNoteId = activeId;
  const saved = saveSuiteState(state, { publishAfterSave: true });
  if (saved) refreshActiveMountUnlessEditing();
  return { added, updated, conflicts, saved };
}
