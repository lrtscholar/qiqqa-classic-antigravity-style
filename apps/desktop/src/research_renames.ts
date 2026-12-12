// Project source text, interpretations, review answers and ideas are never inputs
// to a global search-and-replace. Only citations in the owning library's drafts
// follow a document's key, and only when its identity is certain at both ends.
import { newId } from './new_id';
import { editSavedLocalRecord } from './local_store';
import { parseResearchData, PROJECTS_KEY } from './research_project';
import { WRITER_KEY, writingCitations } from './writing_citations';
import { literalMask, moveCaptures, type Replacement, type TextRange } from './writing_ranges';

export interface KeyChange { docId: string; from: string; to: string }
type KeyedDoc = { id: string; citekey: string };

function owners(docs: KeyedDoc[]) {
  const keys = new Map<string, string | null>();
  for (const doc of docs) {
    if (!doc.citekey?.trim()) continue;
    const key = doc.citekey.trim().toLowerCase();
    keys.set(key, keys.has(key) ? null : doc.id);
  }
  return keys;
}

export function unambiguousChanges(before: KeyedDoc[], after: KeyedDoc[], changes: KeyChange[]): KeyChange[] {
  if (!changes.length) return [];
  const previous = owners(before);
  const current = owners(after);
  return changes.filter(({ docId, from, to }) => {
    const oldKey = from.toLowerCase();
    const newKey = to.toLowerCase();
    // Reject a swap, a chain, or a key simultaneously claimed by another paper.
    return !!from && !!to && from !== to && previous.get(oldKey) === docId && current.get(newKey) === docId
      && (oldKey === newKey || (!current.has(oldKey) && !previous.has(newKey)));
  });
}

export function updateDraftKeys(source: string, replacements: Map<string, string>, captured?: TextRange[], edits?: Replacement[]): string {
  let result = '';
  let offset = 0;
  let lineStart = -1;
  let lineEnd = -1;
  let quote = false;
  const prose = literalMask(source, captured);
  for (const token of writingCitations(source, captured)) {
    if (!token.supported) continue;
    const replacement = replacements.get(token.key.toLowerCase());
    if (!replacement || !WRITER_KEY.test(replacement)) continue;
    if (token.start >= lineEnd) {
      lineStart = source.lastIndexOf('\n', token.start) + 1;
      lineEnd = source.indexOf('\n', token.start);
      if (lineEnd < 0) lineEnd = source.length;
      quote = /^\s*>/.test(prose.slice(lineStart, lineEnd));
    }
    if (quote) continue;
    edits?.push({ start: token.start, end: token.end, replacement: '@' + replacement });
    result += source.slice(offset, token.start) + '@' + replacement;
    offset = token.end;
  }
  return result + source.slice(offset);
}

/** Re-read the store immediately before editing and never create a missing project. */
export function renameProjectCitations(libraryId: string, verified: KeyChange[]): number {
  if (!verified.length) return 0;
  const replacements = new Map(verified.map(({ from, to }) => [from.toLowerCase(), to]));
  let count = 0;
  const ok = editSavedLocalRecord(PROJECTS_KEY, 'research project citations', (raw) => {
    const library = parseResearchData(raw)?.libraries.find((lib) => lib.libraryId === libraryId);
    if (!library) return false;
    for (const project of library.projects) {
      const edits: Replacement[] = [];
      const updated = updateDraftKeys(project.draft, replacements, project.draftCaptured, edits);
      if (updated !== project.draft) {
        if (project.draftCaptured) project.draftCaptured = moveCaptures(project.draft, updated, project.draftCaptured, edits);
        project.draft = updated;
        project.updatedAt = new Date().toISOString();
        count++;
      }
    }
    if (count) raw.revision = newId('rev');
    return count > 0;
  });
  return ok ? count : 0;
}
