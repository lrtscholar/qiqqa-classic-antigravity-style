// Quick Word is editable from several panes. Keep one document instance per
// library. The legacy, unqualified file is a read-only import, never live data.
import type { DocRecord, WordDocumentModelDto } from './bridge';
import { asRecord, preserveUnreadable, readLocal, reportLocalStoreProblem, saveLocalJson } from './local_store';
import { createDefaultWordDocument } from './office_models';
import { newId } from './new_id';
import { LEGACY_WORD_KEY, wordLibraryKey } from './studio_vault_core';
import { writingWrite } from './writing_store_lock';

type WordFile = {
  doc: WordDocumentModelDto;
  raw: string | null;
  resolved: boolean;
  invalid?: boolean;
};

function parse(raw: string, libraryId?: string): WordFile | null {
  try {
    const data = asRecord(JSON.parse(raw));
    if (!data || data.libraryId !== libraryId || typeof data.title !== 'string' || !Array.isArray(data.blocks)) return null;
    for (const block of data.blocks) {
      const value = asRecord(block);
      if (!value) return null;
      if (value.kind === 'table') {
        if (!Array.isArray(value.rows) || !value.rows.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === 'string'))) return null;
      } else if (!['paragraph', 'heading', 'bullet', 'quote'].includes(String(value.kind)) || typeof value.text !== 'string') return null;
    }
    return { doc: { title: data.title, blocks: data.blocks }, raw, resolved: data.resolvedLegacy === true };
  } catch {
    return null;
  }
}

export function wordFiles() {
  const files = new Map<string, WordFile>();
  function open(libraryId: string, docs: DocRecord[]): WordFile {
    const file = files.get(libraryId);
    if (file) return file;
    const key = wordLibraryKey(libraryId);
    const raw = readLocal(key);
    const saved = raw === null ? null : parse(raw, libraryId);
    if (raw !== null && !saved) preserveUnreadable(key, 'the Quick Word document');
    const next = saved ?? { doc: createDefaultWordDocument(docs), raw, resolved: false, invalid: raw !== null };
    files.set(libraryId, next);
    return next;
  }

  function save(
    libraryId: string, doc: WordDocumentModelDto, isCurrent: () => boolean = () => true, resolved?: boolean,
  ): Promise<boolean> {
    const key = wordLibraryKey(libraryId);
    const file = files.get(libraryId);
    if (!file || file.invalid) {
      reportLocalStoreProblem('The saved Quick Word file changed or cannot be read. Copy your edits before reopening it.');
      return Promise.resolve(false);
    }
    // Live keystrokes already update file.doc. An incoming transfer or citekey
    // edit is a separate copy and must also match the in-memory version.
    const replacement = file.doc !== doc || resolved !== undefined;
    const original = replacement ? JSON.stringify(file.doc) : undefined;
    const snapshot = structuredClone(doc);
    return writingWrite(key, 'your Quick Word document', () => {
      if (file.raw !== readLocal(key) || !isCurrent() ||
          (replacement && original !== JSON.stringify(file.doc))) {
        reportLocalStoreProblem('The saved Quick Word file changed. Copy your edits before reopening it.');
        return false;
      }
      const data = { ...snapshot, libraryId, resolvedLegacy: resolved ?? file.resolved, revision: newId('word') };
      if (!saveLocalJson(key, data, 'the Word document')) return false;
      file.raw = JSON.stringify(data);
      file.resolved = data.resolvedLegacy;
      if (replacement) file.doc = snapshot;
      return true;
    }, false);
  }

  function previous(libraryId: string, docs: DocRecord[]) {
    const file = open(libraryId, docs);
    if (file.resolved || file.invalid) return null;
    const raw = readLocal(LEGACY_WORD_KEY);
    if (raw === null) return null;
    const older = parse(raw);
    if (!older) {
      preserveUnreadable(LEGACY_WORD_KEY, 'the previous Quick Word document');
      return null;
    }
    const append = file.raw !== null;
    const expected = file.raw;
    return {
      title: older.doc.title,
      excerpt: older.doc.blocks.find((block) => block.kind === 'paragraph')?.text.slice(0, 450) ?? '',
      append,
      choose(copy: boolean, isCurrent: () => boolean = () => true): Promise<boolean> {
        // A citation may already have arrived from InCite or another pane.
        // Keep it, even if the user has not opened the full editor yet.
        const doc = !copy ? file.doc : !append ? older.doc : {
          ...file.doc,
          blocks: [...file.doc.blocks, { kind: 'heading' as const, level: 1, text: older.doc.title }, ...older.doc.blocks],
        };
        return save(libraryId, doc, () => isCurrent() && file.raw === expected && raw === readLocal(LEGACY_WORD_KEY), true);
      },
    };
  }
  return { open, save, previous };
}
