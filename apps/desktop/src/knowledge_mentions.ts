// Backlinks, outgoing links and the unlinked mentions detector for vault notes.

import type { DocRecord } from './bridge';
import type { VaultNote } from './knowledge_types';

// --- Backlinks, Outgoing Links & Unlinked Mentions Detector ---

export interface UnlinkedMentionHit {
  kind: 'incoming_note' | 'outgoing_note' | 'outgoing_paper';
  sourceNoteId: string;
  sourceNoteTitle: string;
  matchedTerm: string;
  replacementLink: string;
  snippet: string;
}

function stripWikiLinksForPlainScan(body: string): string {
  return body.replace(/!?\[\[[^\]]+\]\]/g, (m) => ' '.repeat(m.length));
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function computeUnlinkedMentions(
  activeNote: VaultNote,
  allNotes: VaultNote[],
  docs: DocRecord[]
): UnlinkedMentionHit[] {
  const hits: UnlinkedMentionHit[] = [];

  // 1. Scan other notes for unlinked mentions of activeNote's title or aliases (>= 5 chars)
  const activeTerms = [activeNote.title, ...activeNote.frontmatter.aliases]
    .map((t) => t.trim())
    .filter((t) => t.length >= 5);

  for (const other of allNotes) {
    if (other.id === activeNote.id) continue;
    const masked = stripWikiLinksForPlainScan(other.body);
    for (const term of activeTerms) {
      const re = new RegExp(`\\b${escapeRegExp(term)}\\b`, 'i');
      const m = re.exec(masked);
      if (m) {
        const start = Math.max(0, m.index - 28);
        const end = Math.min(other.body.length, m.index + term.length + 32);
        const matchedExact = other.body.slice(m.index, m.index + term.length);
        const replacement =
          matchedExact.toLowerCase() === activeNote.title.toLowerCase()
            ? `[[${activeNote.title}]]`
            : `[[${activeNote.title}|${matchedExact}]]`;
        hits.push({
          kind: 'incoming_note',
          sourceNoteId: other.id,
          sourceNoteTitle: other.title,
          matchedTerm: matchedExact,
          replacementLink: replacement,
          snippet: `…${other.body.slice(start, end).replace(/\s+/g, ' ')}…`,
        });
        break;
      }
    }
  }

  // 2. Scan activeNote's own body for unlinked mentions of other notes or library paper citekeys
  const activeMasked = stripWikiLinksForPlainScan(activeNote.body);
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
        const replacement =
          matchedExact.toLowerCase() === other.title.toLowerCase()
            ? `[[${other.title}]]`
            : `[[${other.title}|${matchedExact}]]`;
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
        break;
      }
    }
  }

  for (const doc of docs) {
    const ck = (doc.citekey || '').trim();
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
      }
    }
  }

  return hits.slice(0, 18);
}

export function linkUnlinkedMentionInNote(
  note: VaultNote,
  matchedTerm: string,
  replacementLink: string
): boolean {
  // Replace first occurrence of matchedTerm that is outside [[...]]
  const segments = note.body.split(/(!?\[\[[^\]]+\]\])/g);
  const re = new RegExp(`\\b${escapeRegExp(matchedTerm)}\\b`);
  let replaced = false;
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].startsWith('[[') || segments[i].startsWith('![[')) continue;
    if (!replaced && re.test(segments[i])) {
      segments[i] = segments[i].replace(re, replacementLink);
      replaced = true;
      break;
    }
  }
  if (replaced) {
    note.body = segments.join('');
    note.updatedAt = new Date().toISOString();
  }
  return replaced;
}
