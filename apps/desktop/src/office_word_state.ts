// Quick Word is editable from several panes. Keep one document instance per
// library. The legacy, unqualified file is a read-only import, never live data.
import type { DocRecord, WordDocumentModelDto } from './bridge';
import { asRecord, preserveUnreadable, readLocal, reportLocalStoreProblem, saveLocalJson } from './local_store';
import { createDefaultWordDocument } from './office_models';
import { newId } from './new_id';
import { LEGACY_WORD_KEY, wordLibraryKey } from './studio_vault_core';
import { writingInProgress, writingWrite } from './writing_store_lock';
import { releaseWritingDraft, retainWritingDraft, writingDraft } from './writing_recovery';
import { changedParts } from './writing_versions';

type WordFile = {
  doc: WordDocumentModelDto;
  raw: string | null;
  normalized?: string;
  changed?: string[];
  resolved: boolean;
  invalid?: boolean;
};

// One in-memory file can be open in several dock groups and split panes.
// Keep registrations on the actual rendered roots so closed panes, including
// their undo stacks and old document models, can be garbage-collected.
const views = new WeakMap<Element, { model: WordDocumentModelDto; show: (next: WordDocumentModelDto) => void }>();
const revisions = new WeakMap<WordDocumentModelDto, number>();
export const wordRevision = (doc: WordDocumentModelDto) => revisions.get(doc) ?? 0;

export function watchWordView(root: HTMLElement, model: WordDocumentModelDto, show: (next: WordDocumentModelDto) => void) {
  views.set(root, { model, show });
}

export function updateWordViews(previous: WordDocumentModelDto, next: WordDocumentModelDto, sender?: HTMLElement) {
  const revision = wordRevision(previous) + 1;
  revisions.set(previous, revision);
  if (typeof document !== 'undefined') for (const root of document.querySelectorAll('.ww-root')) {
    const pane = views.get(root);
    if (pane?.model === previous && root !== sender) pane.show(next);
  }
  return revision;
}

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
    const style = typeof data.numeric === 'boolean' ? { numeric: data.numeric } : {};
    return { doc: { title: data.title, blocks: data.blocks, ...style }, raw, resolved: data.resolvedLegacy === true };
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
    const recovered = writingDraft('word', libraryId);
    if (recovered) {
      const local = parse(recovered.snapshot, libraryId);
      if (local) {
        local.raw = recovered.base;
        local.normalized = recovered.snapshot;
        local.changed = recovered.changed;
        files.set(libraryId, local);
        return local;
      }
    }
    const raw = readLocal(key);
    const saved = raw === null ? null : parse(raw, libraryId);
    if (raw !== null && !saved) preserveUnreadable(key, 'the Quick Word document');
    const next = saved ?? { doc: createDefaultWordDocument(docs), raw, resolved: false, invalid: raw !== null };
    files.set(libraryId, { ...next, normalized: raw ?? JSON.stringify(next.doc) });
    return files.get(libraryId)!;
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
    const expected = file.doc;
    const revision = wordRevision(expected);
    const original = replacement ? JSON.stringify(expected) : undefined;
    const snapshot = structuredClone(doc);
    return writingWrite(key, 'your Quick Word document', () => {
      if (replacement && writingDraft('word', libraryId)) {
        reportLocalStoreProblem('Open Quick Word to resolve your unsaved edits before adding more text.');
        return false;
      }
      if (files.get(libraryId) !== file || file.doc !== expected || file.raw !== readLocal(key) || !isCurrent() ||
          (replacement && (revision !== wordRevision(expected) || original !== JSON.stringify(file.doc)))) {
        reportLocalStoreProblem('The saved Quick Word file changed. Copy your edits before reopening it.');
        return false;
      }
      const data = { ...snapshot, libraryId, resolvedLegacy: resolved ?? file.resolved, revision: newId('word') };
      if (!saveLocalJson(key, data, 'the Word document')) return false;
      file.raw = JSON.stringify(data);
      file.normalized = file.raw;
      file.changed = undefined;
      file.resolved = data.resolvedLegacy;
      if (replacement) {
        file.doc = snapshot;
        // Do not run a UI callback inside the storage transaction.
        queueMicrotask(() => updateWordViews(expected, snapshot));
      }
      return true;
    }, false).then((saved) => {
      if (!replacement && files.get(libraryId) === file && file.doc === expected) {
        if (saved) releaseWritingDraft('word', libraryId);
        else {
          const copy = JSON.stringify({ ...file.doc, libraryId, resolvedLegacy: file.resolved });
          retainWritingDraft('word', libraryId, file.raw, copy, changedParts('word', file.normalized ?? copy, copy, file.changed));
        }
      }
      return saved;
    });
  }

  function previous(libraryId: string, docs: DocRecord[]) {
    const file = open(libraryId, docs);
    if (file.resolved || file.invalid || writingDraft('word', libraryId)) return null;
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
  function recovery(libraryId: string, reopen: () => void, wordDocs: DocRecord[]) {
    return {
      key: wordLibraryKey(libraryId),
      wordDocs,
      retry: () => {
        const file = files.get(libraryId);
        return file ? save(libraryId, file.doc) : Promise.resolve(false);
      },
      busy: () => writingInProgress(wordLibraryKey(libraryId)),
      discard: () => {
        files.delete(libraryId);
        releaseWritingDraft('word', libraryId);
        reopen();
      },
    };
  }
  return { open, save, previous, recovery };
}
