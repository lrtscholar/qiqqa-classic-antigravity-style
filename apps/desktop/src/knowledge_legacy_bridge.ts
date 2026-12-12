// One store for notes, cards and the Brainstorm board. The classic Notes, Flashcards and
// Brainstorm tabs, the split-workspace note pane and every "send to notes / make a card" action
// read and write the knowledge suites' vault and Anki studio through these functions.
//
// Notes, cards and the board that older releases kept in the desktop SQLite store are adopted
// once each (remembered in `legacyImported`), so deleting one here does not bring it back on
// the next start.

import type { CanvasBoardEdge, CanvasBoardNode, NoteRecord, SrsCardItem } from './bridge';
import { getActiveMountCtx, loadSuiteState, refreshActiveMountIfConnected, refreshActiveMountUnlessEditing, saveSuiteState, withKnowledgeWrite } from './knowledge_state';
import type {
  JsonCanvasBoard,
  JsonCanvasNode,
  OcclusionMaskRect,
  PersistedKnowledgeSuitesState,
  VaultNote,
} from './knowledge_types';
import { literaturePrefix } from './literature_source';
import { moveBindings, moveCaptures } from './writing_ranges';
import { DEFAULT_ANKI_DECK, uid } from './knowledge_util';
import { reportLocalStoreProblem } from './local_store';
import { mergeDisplayedEdit } from './knowledge_changes';

export const BRAINSTORM_CANVAS_ID = 'canvas-brainstorm';
export const BRAINSTORM_CANVAS_TITLE = 'Brainstorm';
const NOTES_FOLDER = '00 Inbox / Fleeting';

function imported(st: PersistedKnowledgeSuitesState): Set<string> {
  st.legacyImported ??= [];
  return new Set(st.legacyImported);
}

function markImported(st: PersistedKnowledgeSuitesState, keys: string[]): void {
  if (!keys.length) return;
  st.legacyImported = Array.from(new Set([...(st.legacyImported ?? []), ...keys]));
}

function notifyCards(st: PersistedKnowledgeSuitesState): void {
  getActiveMountCtx()?.onMutateSrsCards?.([...st.anki.cards]);
}

/** A stale pane or a presentation error must never turn a durable insert into a failed transfer. */
export function showSavedTransfer(cards?: PersistedKnowledgeSuitesState): void {
  try {
    if (cards) notifyCards(cards);
    refreshActiveMountUnlessEditing();
  } catch (error) {
    reportLocalStoreProblem(`Saved to the knowledge suite, but the view could not refresh. ${String(error)}`);
  }
}

function titleOf(markdown: string, fallback: string): string {
  const h = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return (h || fallback || 'Untitled note').slice(0, 120);
}

function newVaultNote(title: string, body: string, nativeId?: string): VaultNote {
  const now = new Date().toISOString();
  return {
    id: uid('note'),
    title,
    folder: NOTES_FOLDER,
    pinned: false,
    frontmatter: { tags: [], aliases: [], status: 'seedling', citekey: '' },
    body,
    createdAt: now,
    updatedAt: now,
    ...(nativeId ? { nativeId } : {}),
  };
}

/** Adopts notes from the desktop store into the vault (once per note). Returns how many were added. */
export function adoptLegacyNotes(notes: NoteRecord[]): number {
  const st = loadSuiteState();
  const done = imported(st);
  const keys: string[] = [];
  let added = 0;
  for (const n of notes) {
    const key = `note:${n.id}`;
    if (!n.id || done.has(key)) continue;
    keys.push(key);
    if (st.obsidian.notes.some((v) => v.nativeId === n.id)) continue;
    if (!n.markdown_cache.trim() && !n.title.trim()) continue;
    st.obsidian.notes.push(newVaultNote(n.title || titleOf(n.markdown_cache, 'Untitled note'), n.markdown_cache, n.id));
    added++;
  }
  markImported(st, keys);
  if (keys.length && !saveSuiteState(st)) throw new Error('Could not adopt notes from the desktop store.');
  if (added) refreshActiveMountIfConnected();
  return added;
}

/** A desktop-store card with what the Anki studio keeps beside it. */
export interface LegacyCardInput {
  card: SrsCardItem;
  /** The desktop deck id, when `card.deck_id` already holds the deck's name. */
  rawDeckId?: string;
  suspended?: boolean;
  lastReviewMs?: number | null;
  ankiGuid?: string | null;
  occlusionImageDataUrl?: string;
  occlusionRects?: OcclusionMaskRect[];
  activeMaskId?: string;
}

/** Tag an earlier build put on desktop cards it copied into the studio; it says nothing to the user. */
const OLD_SYNC_TAG = 'bridge-sync';

/**
 * Desktop card ids not yet moved into the Anki studio. Each card is tracked by id, so cards the
 * desktop engine gains later (LAN sync, an .apkg import) are still picked up.
 */
export function pendingLegacyCardIds(ids: string[]): string[] {
  const done = imported(loadSuiteState());
  return ids.filter((id) => id && !done.has(`card:${id}`));
}

/**
 * Adopts cards from the desktop store into the Anki studio (once per card). A card an earlier build
 * already copied gets its deck name, suspension, last review, Anki GUID and occlusion filled in.
 */
export function adoptLegacyCards(inputs: (LegacyCardInput | SrsCardItem)[]): number {
  const st = loadSuiteState();
  const done = imported(st);
  const byId = new Map(st.anki.cards.map((c) => [c.id, c]));
  const keys: string[] = [];
  let added = 0;
  let filled = false;
  for (const raw of inputs) {
    const input: LegacyCardInput = 'card' in raw ? raw : { card: raw };
    const c = input.card;
    const key = `card:${c.id}`;
    if (!c.id || done.has(key)) continue;
    keys.push(key);
    const deck = c.deck_id && c.deck_id !== 'default' ? c.deck_id : DEFAULT_ANKI_DECK;
    if (!st.anki.decks.includes(deck)) st.anki.decks.push(deck);
    const existing = byId.get(c.id);
    if (existing) {
      if (deck !== existing.deck_id && (existing.deck_id === input.rawDeckId || existing.deck_id === 'default')) {
        existing.deck_id = deck;
        filled = true;
      }
      const m = st.anki.cardMeta[existing.id];
      if (m) {
        if (m.tags.includes(OLD_SYNC_TAG)) m.tags = m.tags.filter((t) => t !== OLD_SYNC_TAG);
        if (input.suspended) m.suspended = true;
        if (input.lastReviewMs) m.lastReviewMs ??= input.lastReviewMs;
        if (input.ankiGuid) m.ankiGuid ??= input.ankiGuid;
        if (input.occlusionRects?.length && !m.occlusionRects?.length) {
          m.occlusionRects = input.occlusionRects;
          m.activeMaskId = input.activeMaskId ?? input.occlusionRects[0].id;
        }
        if (input.occlusionImageDataUrl) m.occlusionImageDataUrl ??= input.occlusionImageDataUrl;
      }
      continue;
    }
    st.anki.cards.push({ ...c, deck_id: deck });
    st.anki.cardMeta[c.id] ??= {
      tags: [],
      flag: 'none',
      suspended: Boolean(input.suspended),
      buriedUntilDay: null,
      createdAtMs: Date.now(),
      ...(input.lastReviewMs ? { lastReviewMs: input.lastReviewMs } : {}),
      ...(input.ankiGuid ? { ankiGuid: input.ankiGuid } : {}),
      ...(input.occlusionRects?.length
        ? {
            occlusionRects: input.occlusionRects,
            activeMaskId: input.activeMaskId ?? input.occlusionRects[0].id,
          }
        : {}),
      ...(input.occlusionImageDataUrl ? { occlusionImageDataUrl: input.occlusionImageDataUrl } : {}),
    };
    byId.set(c.id, c);
    added++;
  }
  // Decks named by a desktop id that no card uses any more were placeholders for the real name.
  const used = new Set(st.anki.cards.map((c) => c.deck_id));
  const rawIds = new Set(inputs.map((r) => ('card' in r ? r.rawDeckId : undefined)).filter(Boolean));
  st.anki.decks = st.anki.decks.filter((d) => used.has(d) || !rawIds.has(d) || d === DEFAULT_ANKI_DECK);
  markImported(st, keys);
  if (keys.length && !saveSuiteState(st)) throw new Error('Could not adopt cards from the desktop store.');
  if (added || filled) notifyCards(st);
  return added;
}

/** Adds new cards (from the Reader, InCite, the CPU lab...) to the Anki studio. */
export function addCardsToStudio(cards: SrsCardItem[], tags: string[] = []): number {
  const st = loadSuiteState();
  const before = st.anki;
  st.anki = { ...before, decks: [...before.decks], cards: [...before.cards], cardMeta: { ...before.cardMeta } };
  const known = new Set(st.anki.cards.map((c) => c.id));
  let added = 0;
  const now = Date.now();
  for (const c of cards) {
    if (known.has(c.id)) continue;
    const deck = c.deck_id && c.deck_id !== 'default' ? c.deck_id : DEFAULT_ANKI_DECK;
    st.anki.cards.unshift({ ...c, deck_id: deck, due_at_ms: c.due_at_ms ?? now });
    if (!st.anki.decks.includes(deck)) st.anki.decks.push(deck);
    st.anki.cardMeta[c.id] = { tags: [...tags], flag: 'none', suspended: false, buriedUntilDay: null, createdAtMs: now };
    known.add(c.id);
    added++;
  }
  if (added) {
    if (!saveSuiteState(st, { publishAfterSave: true })) {
      st.anki = before;
      throw new Error('The flashcard store could not be saved.');
    }
    showSavedTransfer(st);
  } else st.anki = before;
  return added;
}

/** Every card in the Anki studio (for counts and the command palette). */
export function studioCards(): SrsCardItem[] {
  return loadSuiteState().anki.cards;
}

/** A project export always creates a new note. Never append to an unrelated
 * active note or leave a failed write in the shared knowledge cache. */
export function createResearchNote(title: string, markdown: string, libraryId?: string, source?: 'draft', captured?: import('./writing_ranges').TextRange[],
  bindings?: import('./writing_ranges').CitationBinding[]): boolean {
  const st = loadSuiteState();
  const before = st.obsidian;
  const previous = st.activeSubSuite;
  const note = newVaultNote(title.trim().slice(0, 120) || 'Research note', markdown);
  if (libraryId) {
    note.citationLibraryId = libraryId;
    note.citationSource = source ?? 'snapshot';
    if (captured?.length) note.captured = captured;
    if (bindings?.length) note.bindings = bindings;
  }
  st.obsidian = { ...before, notes: [note, ...before.notes], activeNoteId: note.id };
  st.activeSubSuite = 'obsidian';
  if (!saveSuiteState(st, { publishAfterSave: true })) {
    st.obsidian = before;
    st.activeSubSuite = previous;
    return false;
  }
  showSavedTransfer();
  return true;
}

/**
 * Appends Markdown to the note open in the vault, or to a new note with the given title when no
 * note is open. A title acknowledges the durable change. Null means the transfer failed.
 */
export function appendToActiveVaultNote(markdown: string, fallbackTitle: string): Promise<string | null> {
  return withKnowledgeWrite(() => {
    const st = loadSuiteState();
    let note = st.obsidian.notes.find((n) => n.id === st.obsidian.activeNoteId);
    if (!note) {
      note = newVaultNote(fallbackTitle, `# ${fallbackTitle}\n`);
      st.obsidian.notes.unshift(note);
      st.obsidian.activeNoteId = note.id;
    }
    note.body = `${note.body.replace(/\s+$/, '')}\n\n${markdown.trim()}\n`;
    note.updatedAt = new Date().toISOString();
    if (!saveSuiteState(st)) return null;
    showSavedTransfer();
    return note.title;
  }, null);
}

/** Vault notes in the shape the split-workspace note pane uses. */
export function vaultNoteRecords(): NoteRecord[] {
  return loadSuiteState().obsidian.notes.map((n) => ({
    id: n.id, title: n.title, markdown_cache: n.body,
    ...(n.frontmatter.docId && { doc_id: n.frontmatter.docId }),
    ...(n.frontmatter.citekey && { source_citekey: n.frontmatter.citekey }),
    ...(n.citationLibraryId && { source_library_id: n.citationLibraryId }),
    ...(n.citationSource && { source_kind: n.citationSource }),
    ...(n.literatureSource && { generated_prefix: literaturePrefix(n.literatureSource) }),
    ...(n.capturedPapers && { captured_papers: n.capturedPapers }),
    ...(n.captured && { captured: n.captured }),
    ...(n.bindings && { bindings: n.bindings }),
  }));
}

/** A pane can remain mounted while other windows edit or remove the same note.
 * Compare both original strings so equal-length edits cannot go undetected. */
export function saveVaultNoteRecord(rec: {
  id: string; title: string; markdown: string; base?: { title: string; markdown: string };
  displayed?: NoteRecord; unlinkedCopy?: boolean;
}): NoteRecord {
  const st = loadSuiteState();
  let note = rec.id ? st.obsidian.notes.find((n) => n.id === rec.id) : undefined;
  if (!note) {
    if (rec.id && rec.base) throw new Error('This note was removed. Save your draft as a copy to keep it.');
    note = newVaultNote(rec.title, rec.markdown);
    if (rec.unlinkedCopy) {
      note.citationSource = 'snapshot';
      note.capturedPapers = [];
    }
    st.obsidian.notes.unshift(note);
  } else {
    const prior = rec.displayed;
    if (prior && (prior.doc_id !== note.frontmatter.docId || prior.source_kind !== note.citationSource ||
        prior.source_library_id !== note.citationLibraryId ||
        JSON.stringify(prior.captured_papers) !== JSON.stringify(note.capturedPapers))) {
      throw new Error('The paper linked to this note changed. Save a copy to keep your draft.');
    }
    const desired = { title: rec.title, markdown: rec.markdown };
    const merged = rec.base ? mergeDisplayedEdit(rec.base, desired, { title: note.title, markdown: note.body }) : desired;
    if (!merged) throw new Error('This note changed in another window. Review your draft or save a copy.');
    note.title = merged.title;
    if (note.bindings) note.bindings = moveBindings(note.body, merged.markdown, note.bindings);
    if (note.captured) note.captured = moveCaptures(note.body, merged.markdown, note.captured);
    note.body = merged.markdown;
    note.updatedAt = new Date().toISOString();
  }
  if (!saveSuiteState(st)) throw new Error('Could not save this note.');
  refreshActiveMountUnlessEditing();
  const savedId = note.id;
  return vaultNoteRecords().find((n) => n.id === savedId)!;
}

// --- Brainstorm board <-> vault canvas -------------------------------------------------------

function toCanvasNode(n: CanvasBoardNode, prev?: JsonCanvasNode): JsonCanvasNode {
  if (prev && (prev.type === 'file' || prev.docId)) {
    // Vault-only cards (note files, dropped papers) keep their kind; the Brainstorm tab only moves them.
    return { ...prev, x: n.x, y: n.y, width: n.width, height: n.height, color: n.color ?? prev.color };
  }
  return {
    id: n.id,
    type: n.type,
    x: n.x,
    y: n.y,
    width: n.width,
    height: n.height,
    text: n.text,
    ...(n.type === 'link' && n.file ? { url: n.file } : {}),
    ...(n.color ? { color: n.color } : {}),
    ...(n.kindTag ? { kindTag: n.kindTag } : {}),
    ...(prev?.label ? { label: prev.label } : {}),
  };
}

function toBoardNode(n: JsonCanvasNode, noteTitles: Map<string, string>): CanvasBoardNode {
  const type: CanvasBoardNode['type'] = n.type === 'group' ? 'group' : n.type === 'link' ? 'link' : 'text';
  const text =
    n.type === 'file'
      ? `[[${noteTitles.get(n.noteId ?? '') ?? n.file ?? 'Note'}]]`
      : n.type === 'link'
        ? n.text || n.url || ''
        : n.text ?? n.label ?? '';
  return {
    id: n.id,
    type,
    x: n.x,
    y: n.y,
    width: n.width,
    height: n.height,
    text,
    kindTag: n.kindTag ?? (n.type === 'file' ? 'NOTE' : n.docId ? 'PAPER' : n.type === 'link' ? 'LINK' : 'IDEA'),
    ...(n.color ? { color: n.color } : {}),
    ...(n.type === 'link' && n.url ? { file: n.url } : {}),
  };
}

function brainstormBoard(st: PersistedKnowledgeSuitesState): JsonCanvasBoard | undefined {
  return st.obsidian.canvases.find((c) => c.id === BRAINSTORM_CANVAS_ID);
}

/** The Brainstorm board as the classic Brainstorm tab draws it (empty when there is none yet). */
export function loadBrainstormBoard(): { nodes: CanvasBoardNode[]; edges: CanvasBoardEdge[] } {
  const st = loadSuiteState();
  const board = brainstormBoard(st);
  if (!board) return { nodes: [], edges: [] };
  const titles = new Map(st.obsidian.notes.map((n) => [n.id, n.title]));
  return {
    nodes: board.nodes.map((n) => toBoardNode(n, titles)),
    edges: board.edges.map((e) => ({ id: e.id, fromNode: e.fromNode, toNode: e.toNode, ...(e.label ? { label: e.label } : {}) })),
  };
}

/** Saves the Brainstorm tab's board into the vault canvas of the same name. */
export function saveBrainstormBoard(
  nodes: CanvasBoardNode[], edges: CanvasBoardEdge[], base?: ReturnType<typeof loadBrainstormBoard>,
): void {
  const st = loadSuiteState();
  const edit = base ? mergeDisplayedEdit(base, { nodes, edges }, loadBrainstormBoard()) : { nodes, edges };
  if (!edit) throw new Error('The same Brainstorm card changed in another window. Export your version before reloading.');
  updateBrainstormBoard(st, edit.nodes, edit.edges);
  if (!saveSuiteState(st)) throw new Error('Could not save the Brainstorm board.');
  refreshActiveMountUnlessEditing();
}

function updateBrainstormBoard(
  st: PersistedKnowledgeSuitesState, nodes: CanvasBoardNode[], edges: CanvasBoardEdge[],
): JsonCanvasBoard {
  let board = brainstormBoard(st);
  if (!board) {
    board = { id: BRAINSTORM_CANVAS_ID, title: BRAINSTORM_CANVAS_TITLE, nodes: [], edges: [] };
    st.obsidian.canvases.push(board);
  }
  const prevNodes = new Map(board.nodes.map((n) => [n.id, n]));
  const prevEdges = new Map(board.edges.map((e) => [e.id, e]));
  board.nodes = nodes.map((n) => toCanvasNode(n, prevNodes.get(n.id)));
  board.edges = edges.map((e) => ({ ...(prevEdges.get(e.id) ?? {}), id: e.id, fromNode: e.fromNode, toNode: e.toNode, ...(e.label ? { label: e.label } : {}) }));
  return board;
}

/** Adopts the board an older release kept in the desktop store, unless the vault already has one. */
export function adoptLegacyBrainstorm(nativeId: string, nodes: CanvasBoardNode[], edges: CanvasBoardEdge[]): boolean {
  const st = loadSuiteState();
  const done = imported(st);
  const key = `canvas:${nativeId}`;
  if (!nativeId || done.has(key)) return false;
  markImported(st, [key]);
  const has = brainstormBoard(st);
  const adopted = !has?.nodes.length && nodes.length > 0;
  if (adopted) updateBrainstormBoard(st, nodes, edges).nativeId = nativeId;
  // Commit the board and its imported marker atomically.
  if (!saveSuiteState(st)) throw new Error('Could not adopt the Brainstorm board.');
  if (adopted) refreshActiveMountIfConnected();
  return adopted;
}
