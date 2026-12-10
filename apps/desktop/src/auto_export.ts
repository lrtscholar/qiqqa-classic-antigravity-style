// Auto-export runner (desktop): writes update-on-change and on-demand bibliographies.
// Rule paths and their source libraries stay on this device.

import { invokeDesktopOrThrow, isTauriRuntime, mapNativeDocToRecord, type DocRecord, type NativeBootstrapPayload } from './bridge';
import { describeDesktopError } from './desktop_step';
import { loadLocalJson, saveLocalJson } from './local_store';
import {
  AUTO_EXPORT_DEBOUNCE_MS,
  autoExportPathProblem,
  autoExportPauseReason,
  describeAutoExportScope,
  exportsForChange,
  needsWrite,
  parseAutoExports,
  withRunResult,
  type AutoExport,
  type AutoExportLibrary,
  type AutoExportScope,
} from './auto_export_core';
import { exportDocs, type DocWithExtra } from './csl_items_core';
import { descendantIds, fromNativeCollection, type LibraryCollection, type NativeCollection } from './library_collections';

export const AUTO_EXPORTS_KEY = 'folio_auto_exports_v1';

export function loadAutoExports(): AutoExport[] {
  return loadLocalJson(AUTO_EXPORTS_KEY, 'auto-export list', (v) => (Array.isArray(v) ? parseAutoExports(v) : null), () => []);
}

export function saveAutoExports(list: AutoExport[]): boolean {
  return saveLocalJson(AUTO_EXPORTS_KEY, list, 'the auto-export list');
}

export interface CitationExportSource {
  docs: DocRecord[];
  collections: LibraryCollection[];
  collectionDocs: (id: string, subcollections: boolean) => Set<string>;
  collectionIds: (docId: string) => string[];
}

interface NativeCitationExportSnapshot {
  library_id: string;
  documents: NativeBootstrapPayload['documents'];
  collections: NativeCollection[];
  memberships: [string, string][];
}

export async function readNativeCitationExportSource(libraryId: string): Promise<CitationExportSource> {
  const snapshot = await invokeDesktopOrThrow<NativeCitationExportSnapshot>('read_citation_export_snapshot', { libraryId });
  if (snapshot.library_id !== libraryId || snapshot.documents.some((r) => r.document.library_id !== libraryId) ||
    snapshot.collections.some((c) => c.library_id !== libraryId)) {
    throw new Error('The desktop returned records for a different library.');
  }
  const docs = snapshot.documents.map(({ document, tags }) => ({
    ...mapNativeDocToRecord(document, tags),
    // Bibliographies use the recorded fields instead of the reader's display placeholders.
    title: document.title,
    authors_display: document.authors_display,
    citekey: document.citekey ?? '',
    venue: document.venue,
    abstract_text: document.abstract_text,
  }));
  return citationSourceFromCollections(docs, snapshot.collections.map(fromNativeCollection), snapshot.memberships);
}

/** Captures the document and collection view that a connector request can use later. */
export function citationSourceFromCollections(
  docs: DocRecord[], allCollections: LibraryCollection[], memberships: [string, string][],
): CitationExportSource {
  const collections = allCollections.filter((c) => c.deleted_at_ms === null);
  const live = new Set(collections.map((c) => c.id));
  const members = new Map<string, string[]>();
  const docCollections = new Map<string, string[]>();
  for (const [collectionId, docId] of memberships) {
    if (!live.has(collectionId)) continue;
    (members.get(collectionId) ?? members.set(collectionId, []).get(collectionId)!).push(docId);
    (docCollections.get(docId) ?? docCollections.set(docId, []).get(docId)!).push(collectionId);
  }
  return {
    docs,
    collections,
    collectionDocs: (id, subcollections) => new Set(
      (subcollections ? descendantIds(collections, id) : [id]).flatMap((child) => members.get(child) ?? []),
    ),
    collectionIds: (docId) => docCollections.get(docId) ?? [],
  };
}

/** An explicitly identified native vault stays usable when another library is on screen. */
export async function readConnectorCitationSource(
  library: string, localSource: (library: string) => CitationExportSource | null,
): Promise<CitationExportSource> {
  if (library.startsWith('vault:')) return readNativeCitationExportSource(library.slice('vault:'.length));
  const source = localSource(library);
  if (!source) throw new Error('Open the named library in Folio Studio and try again.');
  return source;
}

interface AutoExportSource {
  current: () => AutoExportLibrary | null;
  items: (library: AutoExportLibrary, scope: AutoExportScope) => Promise<DocWithExtra[] | null>;
}

let source: AutoExportSource | null = null;
let reporter: (msg: string) => void = () => undefined;
const listeners = new Set<() => void>();

export function setAutoExportSource(next: AutoExportSource, report: (msg: string) => void): void {
  source = next;
  reporter = report;
}

export function currentAutoExportLibrary(): AutoExportLibrary | null {
  return source?.current() ?? null;
}

/** Called after every completed write or error so Configuration can refresh. */
export function onAutoExportsChanged(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function update(next: AutoExport): void {
  saveAutoExports(loadAutoExports().map((a) => (a.id === next.id ? next : a)));
  for (const cb of listeners) cb();
}

type RunResult = { ok: true; count: number } | { ok: false; error: string };

async function runAutoExportNow(id: string, force: boolean): Promise<RunResult> {
  const library = currentAutoExportLibrary();
  const ae = loadAutoExports().find((a) => a.id === id);
  if (!ae) return { ok: false, error: 'This auto-export was removed.' };
  const pause = autoExportPauseReason(ae, library);
  if (!source || !library || pause || !isTauriRuntime()) {
    return { ok: false, error: pause ?? 'Auto-export needs the desktop app.' };
  }
  const at = Date.now();
  try {
    const problem = autoExportPathProblem(ae.path, ae.format);
    if (problem) throw new Error(problem);
    const items = await source.items(library, ae.scope);
    const now = currentAutoExportLibrary();
    if (now?.id !== library.id) return { ok: false, error: autoExportPauseReason(ae, now)! };
    if (!loadAutoExports().some((a) => a.id === id)) return { ok: false, error: 'This auto-export was removed.' };
    if (items === null) throw new Error(`${describeAutoExportScope(ae.scope)} no longer exists.`);
    const text = exportDocs(items, ae.format);
    if (needsWrite(ae, text, force)) {
      await invokeDesktopOrThrow<number>('write_text_file', { outputPath: ae.path, content: text });
      update(withRunResult(ae, { ok: true, text, count: items.length, at }));
    }
    return { ok: true, count: items.length };
  } catch (e) {
    const error = describeDesktopError(e);
    if (currentAutoExportLibrary()?.id === library.id) {
      update(withRunResult(ae, { ok: false, error, at }));
      if (!force && error !== ae.lastError) reporter(`Auto-export to ${ae.path} failed: ${error}`);
    }
    return { ok: false, error };
  }
}

let runQueue = Promise.resolve();

/** Runs a rule by id in order with any writes already in progress. */
export function runAutoExport(ae: AutoExport, force: boolean): Promise<RunResult> {
  const result = runQueue.then(() => runAutoExportNow(ae.id, force));
  // An unexpected exception in one run still leaves later rules able to run.
  runQueue = result.then(() => undefined, () => undefined);
  return result;
}

let timer: number | null = null;

/** Debounced: re-runs on-change rules for the same still-current library. */
export function scheduleAutoExportsOnChange(): void {
  if (!isTauriRuntime() || typeof window === 'undefined') return;
  const libraryId = currentAutoExportLibrary()?.id ?? null;
  if (exportsForChange(loadAutoExports(), libraryId).length === 0) return;
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = null;
    if (currentAutoExportLibrary()?.id !== libraryId) return;
    void (async () => {
      for (const ae of exportsForChange(loadAutoExports(), libraryId)) await runAutoExport(ae, false);
    })();
  }, AUTO_EXPORT_DEBOUNCE_MS);
}
