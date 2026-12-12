// Block references: a line ending in " ^id" is an addressable block (Obsidian), which other notes
// cite as ((id)) (Roam/Logseq), link as [[Note#^id]] or embed as ![[Note#^id]]. Pure, unit-tested.
import type { VaultNote } from './knowledge_types';
import { noteBody, noteProse } from './note_sources';

const ANCHOR_RE = /\s\^([A-Za-z0-9-]{1,40})\s*$/;
export const BLOCK_REF_RE = /\(\(([A-Za-z0-9-]{1,40})\)\)/g;

export interface VaultBlock {
  id: string;
  noteId: string;
  noteTitle: string;
  /** The block's text without its list marker, checkbox or anchor. */
  text: string;
  line: number;
}

/** Splits a trailing " ^id" anchor off a line. */
export function stripBlockAnchor(line: string): { text: string; id?: string } {
  const m = ANCHOR_RE.exec(line);
  return m ? { text: line.slice(0, m.index), id: m[1] } : { text: line };
}

function blockText(line: string): string {
  return stripBlockAnchor(line)
    .text.trim()
    .replace(/^(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/, '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s?/, '')
    .trim();
}

/** Lines that can be a block: not blank, not a fence, a table rule, a callout header or frontmatter. */
function isBlockLine(line: string): boolean {
  const t = line.trim();
  return t.length > 0 && !t.startsWith('```') && !/^\|?\s*[-:|]+\s*$/.test(t) && !/^>\s*\[!/.test(t) && t !== '---' && !/^\$\$/.test(t);
}

/** Every anchored block in the vault. */
export function listAnchoredBlocks(notes: VaultNote[]): VaultBlock[] {
  const out: VaultBlock[] = [];
  for (const n of notes) {
    const prose = noteProse(noteBody(n)).split(/\r?\n/);
    n.body.split(/\r?\n/).forEach((line, i) => {
      const { id } = stripBlockAnchor(prose[i] ?? '');
      if (id) out.push({ id, noteId: n.id, noteTitle: n.title, text: blockText(line), line: i });
    });
  }
  return out;
}

export function findBlock(notes: VaultNote[], id: string, inNote?: VaultNote): VaultBlock | undefined {
  const hits = listAnchoredBlocks(inNote ? [inNote] : notes).filter((block) => block.id === id);
  return hits.length === 1 ? hits[0] : undefined;
}

/** A short id that is not used anywhere in the vault yet. */
export function newBlockId(notes: VaultNote[], rand: () => number = Math.random): string {
  const used = new Set(listAnchoredBlocks(notes).map((b) => b.id));
  for (;;) {
    const id = Math.floor(rand() * 36 ** 6)
      .toString(36)
      .padStart(6, '0');
    if (!used.has(id)) return id;
  }
}

/**
 * Gives line `lineIndex` of `note` a block id (keeping an existing one) and returns it, or
 * undefined when the line cannot be a block. Mutates the note body.
 */
export function ensureBlockId(note: VaultNote, lineIndex: number, notes: VaultNote[], rand?: () => number): string | undefined {
  const lines = note.body.split(/\r?\n/);
  const line = lines[lineIndex];
  if (line === undefined || !isBlockLine(line)) return undefined;
  const existing = stripBlockAnchor(line).id;
  if (existing) return existing;
  const id = newBlockId(notes, rand);
  lines[lineIndex] = `${line.replace(/\s+$/, '')} ^${id}`;
  note.body = lines.join('\n');
  return id;
}

/**
 * Candidates for the ((…)) picker: anchored blocks first, then other lines matching the query
 * (picking one of those anchors it). Excludes the note being edited.
 */
export function blockCandidates(
  notes: VaultNote[],
  query: string,
  excludeNoteId: string,
  limit = 10
): { noteId: string; noteTitle: string; line: number; text: string; id?: string }[] {
  const q = query.trim().toLowerCase();
  const out: { noteId: string; noteTitle: string; line: number; text: string; id?: string }[] = [];
  const later: typeof out = [];
  for (const n of notes) {
    if (n.id === excludeNoteId) continue;
    n.body.split(/\r?\n/).forEach((line, i) => {
      if (!isBlockLine(line)) return;
      const text = blockText(line);
      if (!text || (q && !text.toLowerCase().includes(q) && !n.title.toLowerCase().includes(q))) return;
      const id = stripBlockAnchor(line).id;
      (id ? out : later).push({ noteId: n.id, noteTitle: n.title, line: i, text, id });
    });
  }
  return [...out, ...later].slice(0, limit);
}

/** Notes (other than `note`) that reference one of `note`'s blocks with ((id)). */
export function notesReferencingBlocksOf(note: VaultNote, notes: VaultNote[]): VaultNote[] {
  const ids = new Set(listAnchoredBlocks([note]).map((b) => b.id));
  if (ids.size === 0) return [];
  return notes.filter((n) => n.id !== note.id && Array.from(noteProse(noteBody(n)).matchAll(BLOCK_REF_RE))
    .some((m) => ids.has(m[1]) && findBlock(notes, m[1])?.noteId === note.id));
}
