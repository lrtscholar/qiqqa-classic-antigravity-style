// Paste destinations in the knowledge suites for the Scholarly Clipboard Manager: a literature
// note (or excerpt collection) in the Obsidian vault, a Notion row memo, and Anki cloze cards.
// Each function changes the saved suite state and returns what it did so the caller can say so.

import type { SrsCardItem } from './bridge';
import { clozeifySentence, literaturePrefix } from './knowledge_actions';
import {
  commitSuiteState, getActiveMountCtx, loadSuiteState, refreshActiveMountUnlessEditing, withKnowledgeWrite,
} from './knowledge_state';
import type { PersistedKnowledgeSuitesState as Suite, VaultNote } from './knowledge_types';
import { appendMemoSources } from './knowledge_memo_sources';
import { todayIsoDate, uid } from './knowledge_util';

export interface ClipPaperRef {
  libraryId?: string;
  docId: string | null;
  citekey: string;
  title: string;
}

const LIT_FOLDER = '10 Literature Notes';
const INBOX_FOLDER = '00 Inbox / Fleeting';

/** Stage on a fresh locked copy. A refused save publishes no selection, cards
 * or success result. Keep UI callbacks outside the IndexedDB transaction. */
async function transfer<T>(stage: (state: Suite) => T | null, cards = false): Promise<T | null> {
  const result = await withKnowledgeWrite((state) => {
    const value = stage(state);
    if (value === null || !commitSuiteState(state)) return null;
    return { value, cards: cards ? [...state.anki.cards] : undefined };
  }, null);
  if (!result) return null;
  if (result.cards) getActiveMountCtx()?.onMutateSrsCards?.(result.cards);
  refreshActiveMountUnlessEditing();
  return result.value;
}

/**
 * Adds the formatted clips to the vault. With one source paper they go under a dated
 * "Clipped excerpts" heading in that paper's literature note (created if missing); clips from
 * several papers become a new excerpt-collection note in the inbox.
 */
export function appendClipsToVault(markdown: string, sources: ClipPaperRef[], libraryId?: string) {
  // One source entry per selected clip, including unattributed text. Only
  // collapse duplicates once every row has passed the ownership check.
  const owner = libraryId && sources.length && sources.every((p) => p.docId && p.libraryId === libraryId)
    ? libraryId : undefined;
  const distinct = new Map<string, ClipPaperRef>();
  for (const p of sources) {
    const key = JSON.stringify([p.libraryId, p.docId, owner ? '' : p.citekey]);
    if (!distinct.has(key) || !distinct.get(key)?.citekey) distinct.set(key, p);
  }
  return transfer((state) => appendVault(state, markdown, [...distinct.values()], sources.length, owner));
}

function appendVault(state: Suite, markdown: string, papers: ClipPaperRef[], clipCount: number, libraryId?: string) {
  const now = new Date().toISOString();
  const day = todayIsoDate();
  const single = libraryId && papers.length === 1 ? papers[0] : null;
  const section = `## Clipped excerpts — ${day} (${clipCount})\n\n${markdown.trim()}\n`;

  if (single) {
    // A pre-ownership note or a reused citekey is never a safe append target.
    const matches = state.obsidian.notes.filter((n) =>
      n.citationLibraryId === libraryId && n.citationSource === 'literature' && n.frontmatter?.docId === single.docId);
    if (matches.length > 1) return null;
    const existing = matches[0];
    if (existing) {
      if (typeof existing.body !== 'string') return null;
      existing.body += `\n\n${section}`;
      existing.updatedAt = now;
      state.obsidian.activeNoteId = existing.id;
      return { noteTitle: existing.title, created: false };
    }
    const shortTitle = single.title.length > 58 ? `${single.title.slice(0, 55)}...` : single.title;
    const source = {
      title: `LitNote — @${single.citekey || 'untitled'}${shortTitle ? `: ${shortTitle}` : ''}`,
      beforeKey: `# ${single.title || `@${single.citekey}`}\n\n` + (single.citekey ? 'Source: [[@' : ''),
      citekey: single.citekey,
      afterKey: single.citekey ? ']]\n\n' : '',
      tags: ['literature-note', 'clipboard'],
      aliases: single.citekey ? [single.citekey, `@${single.citekey}`] : [],
    };
    const note: VaultNote = {
      id: uid('litnote'),
      citationLibraryId: libraryId,
      citationSource: 'literature',
      title: source.title,
      literatureSource: source,
      folder: LIT_FOLDER,
      pinned: false,
      frontmatter: {
        tags: ['literature-note', 'clipboard'],
        aliases: single.citekey ? [single.citekey, `@${single.citekey}`] : [],
        status: 'literature',
        citekey: single.citekey,
        ...(single.docId ? { docId: single.docId } : {}),
      },
      body: literaturePrefix(source) + '## Personal Synthesis & Connections\n\n' + section,
      createdAt: now,
      updatedAt: now,
    };
    if (!state.obsidian.folders.includes(LIT_FOLDER)) state.obsidian.folders.push(LIT_FOLDER);
    state.obsidian.notes.unshift(note);
    state.obsidian.activeNoteId = note.id;
    return { noteTitle: note.title, created: true };
  }

  const keys = libraryId ? papers.map((p) => p.citekey).filter(Boolean) : [];
  const note: VaultNote = {
    id: uid('excerpts'),
    citationLibraryId: libraryId,
    citationSource: 'snapshot',
    capturedPapers: papers.map((p) => ({ libraryId: p.libraryId, docId: p.docId, citekey: p.citekey })),
    title: `Excerpt collection — ${day} (${clipCount} clips)`,
    folder: INBOX_FOLDER,
    pinned: false,
    frontmatter: { tags: ['clipboard', 'excerpts'], aliases: [], status: 'seedling', citekey: '' },
    body: `# Excerpt collection — ${day}\n\n${keys.length ? `Sources: ${keys.map((k) => `[[@${k}]]`).join(', ')}\n\n` : ''}${markdown.trim()}\n`,
    createdAt: now,
    updatedAt: now,
  };
  if (!state.obsidian.folders.includes(INBOX_FOLDER)) state.obsidian.folders.push(INBOX_FOLDER);
  state.obsidian.notes.unshift(note);
  state.obsidian.activeNoteId = note.id;
  return { noteTitle: note.title, created: true };
}

export interface NotionRowTarget {
  dbId: string;
  dbName: string;
  rows: { id: string; title: string }[];
}

/** Databases and their rows, for the "Notion row memo" chooser. */
export function listNotionRowTargets(): NotionRowTarget[] {
  return loadSuiteState().notion.databases.map((db) => ({
    dbId: db.id,
    dbName: db.name,
    rows: db.rows.map((r) => ({ id: r.id, title: String(r.cells.title ?? '').trim() || 'Untitled row' })),
  }));
}

/**
 * Appends the clips to a row's memo (its page body). `rowId` null adds a new row titled `newTitle`.
 * Returns the row title, or null when the database no longer exists.
 */
export function appendClipsToNotionRow(
  dbId: string, rowId: string | null, markdown: string, newTitle: string,
  sources: ClipPaperRef[] = [], verify?: () => boolean,
) {
  return transfer((state) => verify && !verify() ? null : appendMemo(state, dbId, rowId, markdown, newTitle, sources));
}

function appendMemo(
  state: Suite, dbId: string, rowId: string | null, markdown: string, newTitle: string, sources: ClipPaperRef[],
) {
  const matches = state.notion.databases.filter((d) => d.id === dbId);
  if (matches.length !== 1) return null;
  const db = matches[0];
  const block = `### Clipped excerpts — ${todayIsoDate()}\n\n${markdown.trim()}`;
  const targets = rowId === null ? [] : db.rows.filter((r) => r.id === rowId);
  if (rowId !== null && targets.length !== 1) return null;
  let row = targets[0];
  if (!row) {
    row = { id: uid('dbrow'), cells: { title: newTitle }, notesMd: '', checklist: [], createdAt: new Date().toISOString() };
    db.rows.unshift(row);
  }
  if (typeof row.notesMd !== 'string') return null;
  appendMemoSources(row, sources);
  row.notesMd += row.notesMd ? `\n\n${block}` : block;
  state.notion.activeDbId = db.id;
  return String(row.cells.title ?? '') || 'Untitled row';
}

export interface ClipCardSource {
  text: string;
  citekey: string;
  page: number | null;
  contentType: string;
  docId: string | null;
}

/**
 * Makes one cloze card per clip in deck `Clipboard::<citekey>` (or `Clipboard::Mixed`). Text that
 * already contains {{c1::…}} is kept; otherwise the longest content word is masked. Equations
 * become basic cards (front: the citation context, back: the equation).
 */
export function addClipClozeCards(clips: ClipCardSource[]) {
  if (!clips.some((clip) => clip.text.trim())) return Promise.resolve({ count: 0, deck: '' });
  return transfer((state) => stageCards(state, clips), true);
}

function stageCards(state: Suite, clips: ClipCardSource[]) {
  const first = clips[0];
  const onePaper = first.docId && first.citekey && clips.every((c) =>
    c.docId === first.docId && c.citekey.toLowerCase() === first.citekey.toLowerCase());
  const deck = onePaper ? `Clipboard::${first.citekey}` : 'Clipboard::Mixed';
  const now = Date.now();
  let count = 0;
  for (const c of clips) {
    const text = c.text.trim();
    if (!text) continue;
    const where = `${c.citekey ? `@${c.citekey}` : 'Clip'}${c.page != null ? `, p. ${c.page}` : ''}`;
    const isEq = c.contentType === 'equation';
    const id = uid('srs-clip');
    const card: SrsCardItem = {
      id,
      deck_id: deck,
      source_anchor_id: c.docId && c.page != null ? `${c.docId}#page=${c.page}` : null,
      card_kind: isEq ? 'math_formula' : 'cloze',
      source_label: where,
      front: isEq ? `Write the equation from ${where}.` : clozeifySentence(text),
      back: isEq ? text : where,
      stability: 0,
      difficulty: 5.0,
      reps: 0,
      lapses: 0,
      state: 0,
      due_at_ms: now,
    };
    state.anki.cards.unshift(card);
    state.anki.cardMeta[id] = { tags: ['clipboard'], flag: 'none', suspended: false, buriedUntilDay: null, createdAtMs: now };
    count++;
  }
  if (!state.anki.decks.includes(deck)) state.anki.decks.push(deck);
  return { count, deck };
}
