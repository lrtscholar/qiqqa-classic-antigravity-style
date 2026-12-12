// Paste destinations in the knowledge suites for the Scholarly Clipboard Manager: a literature
// note (or excerpt collection) in the Obsidian vault, a Notion row memo, and Anki cloze cards.
// Each function changes the saved suite state and returns what it did so the caller can say so.

import type { SrsCardItem } from './bridge';
import { clozeifySentence } from './knowledge_actions';
import { loadSuiteState, saveSuiteState, withKnowledgeWrite } from './knowledge_state';
import { showSavedTransfer } from './knowledge_legacy_bridge';
import type { VaultNote } from './knowledge_types';
import { noteSourceUrl } from './reader_clip_events';
import { capturedNoteMarkdown, literaturePrefix } from './literature_source';
import { sliceCaptures, type TextRange } from './writing_ranges';
import { todayIsoDate, uid } from './knowledge_util';

export interface ClipPaperRef {
  libraryId?: string;
  docId: string | null;
  citekey: string;
  title: string;
}

const LIT_FOLDER = '10 Literature Notes';
const INBOX_FOLDER = '00 Inbox / Fleeting';

/** Stage changes on the private transaction snapshot. No UI, card count or activity
 * callback is published for an unavailable destination or an unsuccessful write. */
function transfer<T>(stage: () => T | null, cards = false): Promise<T | null> {
  return withKnowledgeWrite(() => {
    const result = stage();
    const state = loadSuiteState();
    if (result === null || !saveSuiteState(state)) return null;
    showSavedTransfer(cards ? state : undefined);
    return result;
  }, null);
}

/**
 * Adds the formatted clips to the vault. With one source paper they go under a dated
 * "Clipped excerpts" heading in that paper's literature note (created if missing); clips from
 * several papers become a new excerpt-collection note in the inbox.
 */
export function appendClipsToVault(markdown: string, papers: ClipPaperRef[], clipCount: number, libraryId?: string, captured?: TextRange[]) {
  const single = papers.length === 1 && papers[0];
  const source = single && single.docId && libraryId && (!single.libraryId || single.libraryId === libraryId)
    ? { docId: single.docId, libraryId, citekey: single.citekey } : undefined;
  const spans: TextRange[] = [];
  const text = capturedNoteMarkdown(markdown, captured, source, spans);
  return transfer(() => stageVaultClips(text, papers, clipCount, libraryId, spans));
}

function stageVaultClips(markdown: string, papers: ClipPaperRef[], clipCount: number, libraryId: string | undefined, spans: TextRange[]) {
  const state = loadSuiteState();
  const now = new Date().toISOString();
  const day = todayIsoDate();
  const single = libraryId && papers.length === 1 && papers[0].docId &&
    (!papers[0].libraryId || papers[0].libraryId === libraryId) ? papers[0] : null;
  const section = `## Clipped excerpts — ${day} (${clipCount})\n\n${markdown.trim()}\n`;
  const keepQuoteOrigins = (note: VaultNote) => {
    if (!spans.length) return;
    const start = markdown.length - markdown.trimStart().length;
    const length = markdown.trim().length;
    const offset = note.body.length - length - 1;
    const appended = sliceCaptures(spans, start, start + length).map((s) => ({ ...s, start: offset + s.start }));
    note.captured = [...(note.captured ?? []), ...appended];
  };

  if (single) {
    const existing = libraryId && single.docId && state.obsidian.notes.find((n) =>
      n.citationLibraryId === libraryId && n.citationSource === 'literature' && n.frontmatter.docId === single.docId);
    if (existing) {
      existing.body += '\n\n' + section;
      keepQuoteOrigins(existing);
      existing.updatedAt = now;
      state.obsidian.activeNoteId = existing.id;
      return { noteTitle: existing.title, created: false };
    }
    const shortTitle = single.title.length > 58 ? `${single.title.slice(0, 55)}...` : single.title;
    const display = (single.title || `@${single.citekey}`).replace(/[\\[(]/g, (c) => '\\' + c);
    const source = {
      title: `LitNote — @${single.citekey || 'untitled'}${shortTitle ? `: ${shortTitle}` : ''}`,
      beforeKey: `# ${display}\n\n` + (single.citekey ? `> [!note] Bibliographic Provenance\n> **Citekey**: [[@${noteSourceUrl(single.docId!, undefined, libraryId)}|@` : ''),
      citekey: single.citekey,
      afterKey: single.citekey ? ']]\n\n' : '',
      tags: ['literature-note', 'clipboard'],
      aliases: single.citekey ? [single.citekey, `@${single.citekey}`] : [],
    };
    const note: VaultNote = {
      id: uid('litnote'),
      citationLibraryId: libraryId,
      citationSource: libraryId ? 'literature' : undefined,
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
    keepQuoteOrigins(note);
    if (!state.obsidian.folders.includes(LIT_FOLDER)) state.obsidian.folders.push(LIT_FOLDER);
    state.obsidian.notes.unshift(note);
    state.obsidian.activeNoteId = note.id;
    return { noteTitle: note.title, created: true };
  }

  const keys = papers.map((p) => p.citekey).filter(Boolean);
  const note: VaultNote = {
    id: uid('excerpts'),
    citationLibraryId: libraryId,
    citationSource: 'snapshot',
    capturedPapers: papers.map((p) => ({ libraryId: p.libraryId ?? libraryId, docId: p.docId, citekey: p.citekey })),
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
 * Returns the confirmed row title. A lost row, database or save returns null.
 */
export function appendClipsToNotionRow(dbId: string, rowId: string | null, markdown: string, newTitle: string) {
  return transfer(() => stageRowClips(dbId, rowId, markdown, newTitle));
}

function stageRowClips(dbId: string, rowId: string | null, markdown: string, newTitle: string) {
  const state = loadSuiteState();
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
  if (!clips.some((c) => c.text.trim())) return Promise.resolve({ count: 0, deck: '' });
  return transfer(() => stageCards(clips), true);
}

function stageCards(clips: ClipCardSource[]) {
  const state = loadSuiteState();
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
  if (!state.anki.decks.includes(deck)) state.anki.decks.push(deck);
  return { count, deck };
}
