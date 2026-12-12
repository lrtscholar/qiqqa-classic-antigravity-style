// Paste destinations in the knowledge suites for the Scholarly Clipboard Manager: a literature
// note (or excerpt collection) in the Obsidian vault, a Notion row memo, and Anki cloze cards.
// Each function changes the saved suite state and returns what it did so the caller can say so.

import type { SrsCardItem } from './bridge';
import { clozeifySentence } from './knowledge_actions';
import { loadSuiteState, refreshActiveMountIfConnected, getActiveMountCtx, saveSuiteState } from './knowledge_state';
import type { VaultNote } from './knowledge_types';
import { todayIsoDate, uid } from './knowledge_util';

export interface ClipPaperRef {
  libraryId?: string;
  docId: string | null;
  citekey: string;
  title: string;
}

const LIT_FOLDER = '10 Literature Notes';
const INBOX_FOLDER = '00 Inbox / Fleeting';

/**
 * Adds the formatted clips to the vault. With one source paper they go under a dated
 * "Clipped excerpts" heading in that paper's literature note (created if missing); clips from
 * several papers become a new excerpt-collection note in the inbox.
 */
export function appendClipsToVault(
  markdown: string, papers: ClipPaperRef[], clipCount: number, libraryId?: string,
): { noteTitle: string; created: boolean } | null {
  const state = structuredClone(loadSuiteState());
  const now = new Date().toISOString();
  const day = todayIsoDate();
  const single = libraryId && papers.length === 1 && papers[0].libraryId === libraryId &&
    papers[0].docId ? papers[0] : null;
  const section = `## Clipped excerpts — ${day} (${clipCount})\n\n${markdown.trim()}\n`;

  if (single) {
    // A pre-ownership note or a reused citekey is never a safe append target.
    const matches = state.obsidian.notes.filter((n) =>
      n.citationLibraryId === libraryId && n.citationSource === 'literature' && n.frontmatter.docId === single.docId);
    const existing = matches.length === 1 ? matches[0] : null;
    if (existing) {
      existing.body = `${existing.body.replace(/\s+$/, '')}\n\n${section}`;
      existing.updatedAt = now;
      state.obsidian.activeNoteId = existing.id;
      if (!saveSuiteState(state, { publishAfterSave: true })) return null;
      refreshActiveMountIfConnected();
      return { noteTitle: existing.title, created: false };
    }
    const shortTitle = single.title.length > 58 ? `${single.title.slice(0, 55)}...` : single.title;
    const note: VaultNote = {
      id: uid('litnote'),
      citationLibraryId: libraryId,
      citationSource: 'literature',
      title: `LitNote — @${single.citekey || 'untitled'}${shortTitle ? `: ${shortTitle}` : ''}`,
      folder: LIT_FOLDER,
      pinned: false,
      frontmatter: {
        tags: ['literature-note', 'clipboard'],
        aliases: single.citekey ? [single.citekey, `@${single.citekey}`] : [],
        status: 'literature',
        citekey: single.citekey,
        ...(single.docId ? { docId: single.docId } : {}),
      },
      body: `# ${single.title || `@${single.citekey}`}\n\n${single.citekey ? `Source: [[@${single.citekey}]]\n\n` : ''}${section}`,
      createdAt: now,
      updatedAt: now,
    };
    if (!state.obsidian.folders.includes(LIT_FOLDER)) state.obsidian.folders.push(LIT_FOLDER);
    state.obsidian.notes.unshift(note);
    state.obsidian.activeNoteId = note.id;
    if (!saveSuiteState(state, { publishAfterSave: true })) return null;
    refreshActiveMountIfConnected();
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
  if (!saveSuiteState(state, { publishAfterSave: true })) return null;
  refreshActiveMountIfConnected();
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
export function appendClipsToNotionRow(dbId: string, rowId: string | null, markdown: string, newTitle: string): string | null {
  const state = structuredClone(loadSuiteState());
  const db = state.notion.databases.find((d) => d.id === dbId);
  if (!db) return null;
  const block = `### Clipped excerpts — ${todayIsoDate()}\n\n${markdown.trim()}`;
  let row = rowId ? db.rows.find((r) => r.id === rowId) : undefined;
  if (rowId && !row) return null;
  if (!row) {
    row = { id: uid('dbrow'), cells: { title: newTitle }, notesMd: '', checklist: [], createdAt: new Date().toISOString() };
    db.rows.unshift(row);
  }
  row.notesMd = row.notesMd.trim() ? `${row.notesMd.replace(/\s+$/, '')}\n\n${block}` : block;
  state.notion.activeDbId = db.id;
  if (!saveSuiteState(state, { publishAfterSave: true })) return null;
  refreshActiveMountIfConnected();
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
export function addClipClozeCards(clips: ClipCardSource[]): { count: number; deck: string } | null {
  const state = structuredClone(loadSuiteState());
  const keys = Array.from(new Set(clips.map((c) => c.citekey).filter(Boolean)));
  const deck = keys.length === 1 ? `Clipboard::${keys[0]}` : 'Clipboard::Mixed';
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
  if (count === 0) return { count, deck };
  if (!saveSuiteState(state, { publishAfterSave: true })) return null;
  getActiveMountCtx()?.onMutateSrsCards?.([...state.anki.cards]);
  refreshActiveMountIfConnected();
  return { count, deck };
}
