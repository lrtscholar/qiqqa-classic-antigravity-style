// Receives browser-extension saves that need the app: raw RIS/BibTeX/CSL-JSON/PubMed records
// (parsed with the file-import parsers and added like an import), the save's tags, reading
// stage and note, later changes to them ("retarget"), PDFs attached to saved records, and the
// library proxies the extension learned. Each record made is reported back to the connector
// (`connector_bind_items`) so a PDF that arrived first is attached to it.
//
// Collections: the target's `collectionId` arrives here unchanged. Folio has no collections
// yet; when they exist, applyCaptureTarget is the one place to put the records into it.

import { setToast, state } from './app_state';
import { desktopStep, isTauriRuntime, listenDesktopEvent, type DocRecord } from './bridge';
import { shell } from './app_shell';
import { importParsedRecords } from './library_import';
import { normalizeProxyRules } from './connector_proxies';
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
 * Applies a save's tags, reading stage and note to records it made. With `previous`, tags the
 * session set before and no longer wants are removed, and its earlier note is replaced.
 */
export async function applyCaptureTarget(docIds: string[], target: ConnectorTarget, previous: ConnectorTarget | null = null): Promise<void> {
  const { add, remove } = tagDiff(previous, target);
  const stageChanged = !!target.readingStage && target.readingStage !== previous?.readingStage;
  const noteChanged = (target.note ?? '') !== (previous?.note ?? '');
  if (!add.length && !remove.length && !stageChanged && !noteChanged) return;
  for (const id of docIds) {
    const doc = state.docs.find((d) => d.id === id);
    if (add.length || stageChanged) {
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
  for (const item of ev.items ?? []) {
    const rec = recordFromCapturedItem(item);
    if (!rec) {
      bindings.push({ key: item.key, status: 'failed', message: `Folio Studio could not read the ${item.format.toUpperCase()} record.` });
      continue;
    }
    const dup = findExistingDoc(state.docs, rec);
    if (dup) {
      bindings.push({ key: item.key, docId: dup.id, status: 'duplicate' });
      continue;
    }
    const res = await importParsedRecords([rec]);
    if (res.added && res.lastId) {
      made.push(res.lastId);
      bindings.push({ key: item.key, docId: res.lastId, status: 'saved' });
    } else {
      bindings.push({ key: item.key, status: 'failed', message: 'Folio Studio could not save the record.' });
    }
  }
  if (made.length) await applyCaptureTarget(made, target);
  await desktopStep('connector_bind_items', { sessionId: ev.sessionId, bindings }, 'finish the browser save', setToast);
  const dups = bindings.filter((b) => b.status === 'duplicate').length;
  const failed = bindings.filter((b) => b.status === 'failed').length;
  setToast(describeReceived(made.length, dups, failed));
  if (made.length) state.selectedDocId = made[made.length - 1];
  hydrateSoon();
}

/** Listens for the connector's events (desktop app only). */
export async function setupConnectorReceiver(): Promise<void> {
  if (!isTauriRuntime()) return;
  await listenDesktopEvent<ConnectorItemsEvent>('folio://connector-items', (ev) => enqueue(() => receiveItems(ev)));
  await listenDesktopEvent<ConnectorSessionUpdatedEvent>('folio://connector-session-updated', (ev) =>
    enqueue(async () => {
      await applyCaptureTarget(ev.docIds ?? [], normalizeTarget(ev.target), normalizeTarget(ev.previous));
      setToast(`Updated the tags, stage and note of ${ev.docIds?.length ?? 0} record${ev.docIds?.length === 1 ? '' : 's'} from the browser save.`);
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
