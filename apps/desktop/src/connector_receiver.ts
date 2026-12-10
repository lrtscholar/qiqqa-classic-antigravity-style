// Receives browser-extension saves that need the app: raw RIS/BibTeX/CSL-JSON/PubMed records
// (parsed with the file-import parsers and added like an import), the save's tags, reading
// stage and note, later changes to them ("retarget"), PDFs attached to saved records, and the
// library proxies the extension learned. Each record made is reported back to the connector
// (`connector_bind_items`) so a PDF that arrived first is attached to it.
// The desktop connector files items and moves them on retarget before confirming the request.

import { setToast, state } from './app_state';
import { desktopStep, isTauriRuntime, listenDesktopEvent, mapNativeDocToRecord, type DocRecord, type NativeBootstrapPayload, type NativeDocDetailPayload } from './bridge';
import { shell } from './app_shell';
import { importParsedRecords } from './library_import';
import { normalizeProxyRules } from './connector_proxies';
import { MARK_NOT_DUPLICATE, notDuplicateIds } from './library_marks';
import {
  commentsWithNote,
  describeReceived,
  findExistingDoc,
  normalizeTarget,
  recordFromCapturedItem,
  tagDiff,
  type ConnectorBinding,
  type ConnectorItemsEvent,
  type ConnectorSessionUpdatedEvent,
  type ConnectorTarget,
} from './connector_receiver_core';

// Saves arrive one item at a time; handle them in order so duplicate checks see earlier ones.
let queue: Promise<unknown> = Promise.resolve();
function enqueue(task: () => Promise<unknown>): void {
  queue = queue.then(task).catch((err) => setToast(`A browser save could not be finished: ${err instanceof Error ? err.message : String(err)}`));
}

let hydrateTimer: ReturnType<typeof setTimeout> | null = null;
function hydrateSoon(): void {
  if (hydrateTimer) clearTimeout(hydrateTimer);
  hydrateTimer = setTimeout(() => {
    hydrateTimer = null;
    void shell.hydrateFromNativeDesktop(true);
  }, 800);
}

/**
 * Applies a save's tags, reading stage and note to records it made. A retarget removes
 * tags the session no longer wants and replaces its earlier note.
 */
export async function applyCaptureTarget(docIds: string[], target: ConnectorTarget, previous: ConnectorTarget | null = null): Promise<void> {
  const { add, remove } = tagDiff(previous, target);
  const stageChanged = !!target.readingStage && target.readingStage !== previous?.readingStage;
  const noteChanged = (target.note ?? '') !== (previous?.note ?? '');
  if (!add.length && !remove.length && !stageChanged && !noteChanged) return;
  for (const id of docIds) {
    let doc = state.docs.find((d) => d.id === id);
    if ((add.length || stageChanged) && !doc) {
      const detail = await desktopStep<NativeDocDetailPayload | null>('get_document_detail', { docId: id }, 'read the saved item', setToast);
      if (detail.ok && detail.value) doc = mapNativeDocToRecord(detail.value.document, detail.value.tags);
    }
    if ((add.length || stageChanged) && doc) {
      await desktopStep(
        'update_document_meta',
        {
          docId: id,
          readingStage: target.readingStage || doc?.reading_stage || 'Unread',
          rating: doc?.rating ?? 0,
          isFavourite: doc?.is_favourite ?? false,
          addTags: add,
        },
        'tag the saved record',
        setToast
      );
    }
    if (remove.length) await desktopStep('remove_document_tags', { docId: id, tags: remove }, 'update the saved record’s tags', setToast);
    if (noteChanged) {
      const ex = shell.getDocExtra(doc ?? ({ id, venue: '', doc_kind: 'vanilla' } as DocRecord));
      ex.comments = commentsWithNote(ex.comments, target.note, previous?.note);
    }
  }
  if (noteChanged) shell.saveDocExtrasToStorage();
  hydrateSoon();
}

async function receiveItems(ev: ConnectorItemsEvent): Promise<void> {
  const target = normalizeTarget(ev.target);
  const bindings: ConnectorBinding[] = [];
  const made: string[] = [];
  const context = await rawImportContext(ev.libraryId);
  for (const item of ev.items ?? []) {
    if (!context) {
      bindings.push({ key: item.key, status: 'failed', message: 'Folio could not read the library chosen for this save.' });
      continue;
    }
    const rec = recordFromCapturedItem(item);
    if (!rec) {
      bindings.push({ key: item.key, status: 'failed', message: `Folio Studio could not read the ${item.format.toUpperCase()} record.` });
      continue;
    }
    const dup = findExistingDoc(context.documents, rec, context.notDuplicateIds);
    if (dup) {
      bindings.push({ key: item.key, docId: dup.id, status: 'duplicate' });
      continue;
    }
    const res = await importParsedRecords([rec], context);
    if (res.added && res.lastId) {
      made.push(res.lastId);
      bindings.push({ key: item.key, docId: res.lastId, status: 'saved' });
    } else {
      bindings.push({ key: item.key, status: 'failed', message: 'Folio Studio could not save the record.' });
    }
  }
  const bound = await desktopStep<{ target?: ConnectorTarget }>('connector_bind_items', { sessionId: ev.sessionId, bindings }, 'finish the browser save', setToast);
  if (!bound.ok) return;
  if (made.length) await applyCaptureTarget(made, normalizeTarget(bound.value.target ?? target));
  const dups = bindings.filter((b) => b.status === 'duplicate').length;
  const failed = bindings.filter((b) => b.status === 'failed').length;
  setToast(describeReceived(made.length, dups, failed));
  if (made.length && ev.libraryId === state.activeLibraryId) state.selectedDocId = made[made.length - 1];
  hydrateSoon();
}

let visibleLibraryId: string | undefined;

/** Records which library supplied the displayed documents after native hydration. */
export function setConnectorVisibleLibrary(libraryId: string): void {
  visibleLibraryId = libraryId;
}

async function rawImportContext(libraryId: string) {
  if (libraryId === state.activeLibraryId && libraryId === visibleLibraryId) {
    return { libraryId, documents: [...state.docs], notDuplicateIds: notDuplicateIds() };
  }
  const boot = await desktopStep<NativeBootstrapPayload>('bootstrap_library_state', { libraryId }, 'read the browser save’s library', setToast);
  if (!boot.ok || boot.value.active_library_id !== libraryId) return null;
  const model = await desktopStep<{ marks?: [string, string][] }>('get_library_model_state', { libraryId }, 'read the library marks', setToast);
  if (!model.ok) return null;
  return {
    libraryId,
    documents: boot.value.documents.map(({ document, tags }) => mapNativeDocToRecord(document, tags)),
    notDuplicateIds: new Set((model.value.marks ?? [])
      .filter(([mark]) => mark === MARK_NOT_DUPLICATE)
      .flatMap(([, pair]) => pair.split('|'))),
  };
}

/** Listens for the connector's events (desktop app only). */
export async function setupConnectorReceiver(): Promise<void> {
  if (!isTauriRuntime()) return;
  await listenDesktopEvent<ConnectorItemsEvent>('folio://connector-items', (ev) => enqueue(() => receiveItems(ev)));
  await listenDesktopEvent<ConnectorSessionUpdatedEvent>('folio://connector-session-updated', (ev) =>
    enqueue(async () => {
      await applyCaptureTarget(ev.docIds ?? [], normalizeTarget(ev.target), normalizeTarget(ev.previous));
      hydrateSoon();
    })
  );
  await listenDesktopEvent<{ sessionId: string; key: string; docId: string }>('folio://connector-attachment', () => hydrateSoon());
  await listenDesktopEvent<{ proxies: unknown }>('folio://connector-proxies', (ev) => {
    state.connectorProxies = normalizeProxyRules(ev.proxies);
    shell.renderWorkspace();
  });
}

/** Applies a structured capture's target (event `folio://capture-received` with a session). */
export function applyStructuredCaptureTarget(docIds: string[], target: unknown): void {
  if (!target || !docIds.length) return;
  enqueue(() => applyCaptureTarget(docIds, normalizeTarget(target)));
}
