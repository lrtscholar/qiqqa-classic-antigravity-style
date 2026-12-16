// Backlinks, outgoing links and the unlinked mentions detector for vault notes.

import type { DocRecord } from './bridge';
import { literalMask, moveBindings, moveCaptures } from './writing_ranges';
import { literaturePrefix } from './literature_source';
import { texCitationCalls } from './writing_markers';
import { findNoteByTarget } from './knowledge_md_frontmatter';
import { BLOCK_REF_RE } from './knowledge_block_refs';
import type { VaultNote } from './knowledge_types';
import { inNoteLibrary, noteBody, notePaperIndex, noteProse } from './note_sources';

// --- Backlinks, Outgoing Links & Unlinked Mentions Detector ---

export interface UnlinkedMentionHit {
  kind: 'incoming_note' | 'outgoing_note' | 'outgoing_paper';
  sourceNoteId: string;
  sourceNoteTitle: string;
  matchedTerm: string;
  replacementLink: string;
  snippet: string;
}

function hide(text: string): string {
  return text.replace(/[^\r\n]/g, '\uFFFC');
}

function mentionText(note: VaultNote): string {
  // The detector and Link action must agree on exactly which text is editable.
  // Keep offsets when hiding source fields, captured quotes and bound keys.
  let body = noteBody(note);
  if (note.bindings?.length) body = literalMask(body, note.bindings, '\uFFFC');
  if (note.literatureSource) {
    const prefix = literaturePrefix(note.literatureSource);
    if (note.body.startsWith(prefix)) body = hide(body.slice(0, prefix.length)) + body.slice(prefix.length);
  }
  // TeX commands may include multiple keys and optional locators. Hide
  // the whole call before Markdown consumes the first backslash.
  if (body.includes('\\')) body = literalMask(body, [...texCitationCalls(body)], '\uFFFC');
  // Generated snapshots escape the brackets and the at-sign. Hiding
  // punctuation alone leaves the word inside a literal example editable.
  const visible = body.replace(/\\\[\\\[[^\n]{0,1024}?\\\]\\\]|\\@[\p{L}\p{N}_.:-]+/gu,
    hide);
  // A key like @alpha.2026 can also be a literature note alias. Neither
  // the key nor any of its parts is a plain mention of another note.
  // Treat brace groups as opaque even for TeX dialects the citation
  // parser does not support. Linking edits prose, never notation.
  return noteProse(visible)
    .replace(/!?\[\[[^\]]+\]\]|^#{1,6} .*$/gm, hide)
    .replace(BLOCK_REF_RE, hide)
    .replace(/\{[^{}]*\}|\$\$[\s\S]*?\$\$|\$(?!\s)[^$\n]+(?<!\s)\$(?!\d)/g, hide)
    .replace(/@[\p{L}\p{N}\p{M}_.:+/-]+/gu, hide);
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Markdown consumes escapes, inline code, entities, math and block references
// before resolving a wiki target. Keep those out of generated labels too.
const wikiSyntax = /[\u0000\[\]|\r\n\\`$]|\(\(|&(?:amp|lt|gt);/;

// A heading fragment, a paper key or an ambiguous title can point at a
// different note. Use the stable vault ID when a title cannot round-trip.
function noteLink(notes: VaultNote[], target: VaultNote, matched: string): string | undefined {
  if (wikiSyntax.test(matched)) return undefined;
  const title = target.title.trim();
  if (title && !title.startsWith('@') && !title.includes('#') && !wikiSyntax.test(title) &&
      findNoteByTarget(notes, title) === target) {
    return matched.toLowerCase() === title.toLowerCase() ? `[[${title}]]` : `[[${title}|${matched}]]`;
  }
  if (!/^[\w.:-]+$/.test(target.id) || findNoteByTarget(notes, target.id) !== target) return undefined;
  return `[[${target.id}|${matched}]]`;
}

export function computeUnlinkedMentions(
  activeNote: VaultNote,
  allNotes: VaultNote[],
  docs: DocRecord[], libraryId?: string
): UnlinkedMentionHit[] {
  const hits: UnlinkedMentionHit[] = [];

  // 1. Scan other notes for unlinked mentions of activeNote's title or aliases (>= 5 chars)
  const activeTerms = [activeNote.title, ...activeNote.frontmatter.aliases]
    .map((t) => t.trim())
    .filter((t) => t.length >= 5);

  for (const other of allNotes) {
    if (other.id === activeNote.id) continue;
    const masked = mentionText(other);
    for (const term of activeTerms) {
      const re = new RegExp(`\\b${escapeRegExp(term)}\\b`, 'i');
      const m = re.exec(masked);
      if (m) {
        const start = Math.max(0, m.index - 28);
        const end = Math.min(other.body.length, m.index + term.length + 32);
        const matchedExact = other.body.slice(m.index, m.index + term.length);
        const replacement = noteLink(allNotes, activeNote, matchedExact);
        if (!replacement) continue;
        hits.push({
          kind: 'incoming_note',
          sourceNoteId: other.id,
          sourceNoteTitle: other.title,
          matchedTerm: matchedExact,
          replacementLink: replacement,
          snippet: `…${other.body.slice(start, end).replace(/\s+/g, ' ')}…`,
        });
        if (hits.length === 18) return hits;
        break;
      }
    }
  }

  // 2. Scan activeNote's own body for unlinked mentions of other notes or library paper citekeys
  const activeMasked = mentionText(activeNote);
  for (const other of allNotes) {
    if (other.id === activeNote.id) continue;
    const candidateTerms = [other.title, ...other.frontmatter.aliases]
      .map((t) => t.trim())
      .filter((t) => t.length >= 5);
    for (const term of candidateTerms) {
      const re = new RegExp(`\\b${escapeRegExp(term)}\\b`, 'i');
      const m = re.exec(activeMasked);
      if (m) {
        const matchedExact = activeNote.body.slice(m.index, m.index + term.length);
        const replacement = noteLink(allNotes, other, matchedExact);
        if (!replacement) continue;
        const start = Math.max(0, m.index - 25);
        const end = Math.min(activeNote.body.length, m.index + term.length + 28);
        hits.push({
          kind: 'outgoing_note',
          sourceNoteId: activeNote.id,
          sourceNoteTitle: `This Note → ${other.title}`,
          matchedTerm: matchedExact,
          replacementLink: replacement,
          snippet: `…${activeNote.body.slice(start, end).replace(/\s+/g, ' ')}…`,
        });
        if (hits.length === 18) return hits;
        break;
      }
    }
  }

  const index = notePaperIndex(docs, libraryId);
  for (const doc of inNoteLibrary(activeNote, libraryId) ? docs : []) {
    const ck = (doc.citekey || '').trim();
    if (index.resolve(activeNote, ck) !== doc) continue;
    if (ck.length >= 4) {
      const re = new RegExp(`(?<!@)\\b${escapeRegExp(ck)}\\b`, 'i');
      const m = re.exec(activeMasked);
      if (m) {
        const matchedExact = activeNote.body.slice(m.index, m.index + ck.length);
        hits.push({
          kind: 'outgoing_paper',
          sourceNoteId: activeNote.id,
          sourceNoteTitle: `Citekey @${ck}`,
          matchedTerm: matchedExact,
          replacementLink: `[[@${ck}]]`,
          snippet: `${doc.title} (${doc.year ?? 'n.d.'})`,
        });
        if (hits.length === 18) return hits;
      }
    }
  }

  return hits;
}

export function linkUnlinkedMentionInNote(
  note: VaultNote,
  matchedTerm: string,
  replacementLink: string
): boolean {
  // Locate in the same masked view used by the detector. Never edit code,
  // an escaped example or a link destination just because it appeared first.
  const masked = mentionText(note);
  const re = new RegExp(`\\b${escapeRegExp(matchedTerm)}\\b`, 'g');
  const match = Array.from(masked.matchAll(re)).find((m) => masked[m.index! - 1] !== '@');
  if (!match) return false;
  const edits = [{ start: match.index, end: match.index + matchedTerm.length, replacement: replacementLink }];
  const updated = note.body.slice(0, match.index) + replacementLink + note.body.slice(match.index + matchedTerm.length);
  if (note.bindings) note.bindings = moveBindings(note.body, updated, note.bindings, edits);
  if (note.captured) note.captured = moveCaptures(note.body, updated, note.captured, edits);
  note.body = updated;
  note.updatedAt = new Date().toISOString();
  return true;
}
