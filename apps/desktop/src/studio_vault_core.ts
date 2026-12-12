// v1.1.0 Unified Studio Vault (pure core, no DOM / Tauri imports so it is unit-testable in Node).
//
// Every studio suite (Obsidian vault + Dataview + JSONCanvas, Notion databases, Anki/FSRS decks,
// Academic Writer Pro manuscripts, Calc sheets, PRISMA protocols, Synthesis Matrix, Discourse
// ledger, 3D shelf, CPU AI lab, journal pool, appearance, keymaps, ...) persists under a `folio_*`
// key. This module turns that scattered state into ONE versioned, integrity-checked bundle that
// the desktop shell mirrors into the vault's SQLite + `studio-suites.json`, and that users can
// export/restore as a single file.

import { readableDocExtra } from './doc_extra_store';
import { asRecord } from './local_store';
import { stableHash } from './import_merge_core';
import { FOCUS_PREFERENCES_KEY, FOCUS_RUN_KEY, FOCUS_SESSIONS_KEY, FOCUS_TIMER_LOCK, focusTimerRevision } from './focus_revision';
import { homeKnowledgeRevision, KNOWLEDGE_KEY } from './knowledge_store_lock';
import { recordRevision, withRestoreRevisions, type RestoreRevision } from './local_revision_lock';
import { textRevision } from './auto_export_core';
import { restorePdfDetails, stripPdfPasswords } from './pdf_file_details';

export const STUDIO_BUNDLE_FORMAT = 'folio-studio-suites';
export { OFFICE_DRAFT_FORMAT } from './office_store_lock';
export const STUDIO_BUNDLE_VERSION = 1;
export const SUITE_KEY_PREFIX = 'folio_';
export const LEGACY_OFFICE_KEY = 'folio_office_stats_lab_v1';
export const LEGACY_WORD_KEY = 'folio_word_doc_v8';
export const BASE_MATRIX_KEY = 'folio_synthesis_matrix_v7';

/** Keep the original browser default. Named browser libraries and native
 * UUID libraries each have their own file, including the first native one. */
export function matrixLibraryKey(libraryId: string): string {
  return libraryId === 'default' ? BASE_MATRIX_KEY : ownedOfficeKey(BASE_MATRIX_KEY, libraryId);
}

/** Always qualify the default library too. The unsuffixed Office file predates
 * ownership and may only be copied after the user chooses its destination. */
export function officeLibraryKey(libraryId: string): string {
  return ownedOfficeKey(LEGACY_OFFICE_KEY, libraryId);
}

export function wordLibraryKey(libraryId: string): string {
  return ownedOfficeKey(LEGACY_WORD_KEY, libraryId);
}

function ownedOfficeKey(base: string, libraryId: string): string {
  const key = `${base}:${libraryId}`;
  if (!libraryId || libraryId.includes('__unreadable_') || !isSyncableSuiteKey(key)) {
    throw new Error('Cannot identify this library for Office. Reopen the library before saving.');
  }
  return key;
}

/** Keys that are machine-local caches and must never travel between devices. */
const DEVICE_LOCAL_KEYS = new Set<string>([
  // A running clock has a single device owner. Completed daily totals travel with the vault.
  'folio_focus_run_v1',
  // A Knowledge restore must not overwrite this device's own recovery copy.
  'folio_knowledge_before_restore_v1',
  // A local destination preference is meaningful only for this device's current draft.
  'folio_focus_scratchpad_board_v1',
  // This is a directory of IndexedDB catalogs available only on this device.
  'folio_browser_catalogs_v1',
  'folio_palette_mru_v7',
  'folio_studio_vault_meta_v1',
  'folio_pending_bundle_mount_v1',
  // "New since your last visit" in the journal pool is about this device's visits.
  'folio_journal_seen_v1',
  // The journal search box's text: this device's UI state (saved apart from the ~2.7 MB pool).
  'folio_journal_query_v1',
  // Holds a contact email and an OpenAlex API key: stays on this device, never in vault bundles.
  'folio_scholarly_api_v1',
  // Auto-exports hold file paths on this computer.
  'folio_auto_exports_v1',
  // The linked attachment base directory is a folder on this computer.
  'folio_attachment_base_dir_v1',
  // The quick-search mode picker is this device's UI state.
  'folio_quick_search_v1',
]);

export interface SuiteRegistryEntry {
  key: string;
  label: string;
  group: 'Library & Reader' | 'Knowledge Suites' | 'Writing & Office' | 'Discovery' | 'Workspace & UI';
}

/** Human-readable map of known suite payloads (unknown `folio_*` keys are still captured). */
export const SUITE_REGISTRY: SuiteRegistryEntry[] = [
  { key: 'folio_qiqqa_doc_extra_v5', label: 'Highlights, ink, box notes, OCR & per-paper metadata', group: 'Library & Reader' },
  { key: 'folio_smart_collections_v10', label: 'Smart Collections', group: 'Library & Reader' },
  { key: 'folio_qiqqa_search_history_v6', label: 'Library search history', group: 'Library & Reader' },
  { key: 'folio_qiqqa_intranet_cfg_v6', label: 'Intranet & bundle library sync settings', group: 'Library & Reader' },
  { key: 'folio_dm_preview_cols_v1', label: 'Document Preview columns (1-Up / 2-Up / 4-Up)', group: 'Library & Reader' },
  { key: 'folio_deep_ocr_v1', label: 'Deep OCR (local PaddleOCR-VL) settings', group: 'Library & Reader' },
  { key: 'folio_reader_palette_v1', label: 'Reader highlight palette (Folio or Zotero colours)', group: 'Library & Reader' },
  { key: 'folio_reader_prefs_v1', label: 'Reader preferences (translation language)', group: 'Library & Reader' },
  { key: 'folio_library_view_v1', label: 'Library view: cards or table, density & columns', group: 'Library & Reader' },
  { key: 'folio_library_collections_v1', label: 'Collections, filed papers and related items (browser library)', group: 'Library & Reader' },
  { key: 'folio_library_model_prefs_v1', label: 'Collections pane, trash auto-empty and retraction check settings', group: 'Library & Reader' },
  { key: 'folio_library_layout_v1', label: 'Library layout (Folio or Zotero-familiar), item pane sections and open child rows', group: 'Library & Reader' },
  { key: 'folio_tag_colors_v1', label: 'Tag colours (keys 1–9)', group: 'Library & Reader' },
  { key: 'folio_file_rename_v1', label: 'File-name template for attachments', group: 'Library & Reader' },
  { key: 'folio_fulltext_resolvers_v1', label: 'Find full text: custom resolvers', group: 'Library & Reader' },
  { key: 'folio_not_duplicates_v1', label: 'Records marked "not duplicates"', group: 'Library & Reader' },
  { key: 'folio_my_publications_v1', label: 'My publications (records you authored)', group: 'Library & Reader' },
  { key: 'folio_retractions_v1', label: 'Retraction check results (Crossref / Retraction Watch)', group: 'Library & Reader' },
  { key: 'folio_knowledge_suites_v1', label: 'Obsidian vault, Dataview, JSONCanvas, Notion DBs & Anki decks', group: 'Knowledge Suites' },
  { key: 'folio_synthesis_matrix_v7', label: 'Literature Synthesis Matrix', group: 'Knowledge Suites' },
  { key: 'folio_discourse_qce_v7', label: 'Discourse QCE / CiTO ledger', group: 'Knowledge Suites' },
  { key: 'folio_office_stats_lab_v1', label: 'Writer Pro manuscripts, Calc sheets, Slides, PRISMA & meta-analysis', group: 'Writing & Office' },
  { key: 'folio_word_doc_v8', label: 'Quick Word (.docx) document', group: 'Writing & Office' },
  { key: 'folio_workbook_v8', label: 'Quick Sheet (.xlsx) workbook', group: 'Writing & Office' },
  { key: 'folio_review_workflow_v1', label: 'Systematic review: dual-screening votes, full-text decisions & extraction forms', group: 'Writing & Office' },
  { key: 'folio_submission_desk_v1', label: 'Submission Desk: milestones, writing log & compliance profiles', group: 'Writing & Office' },
  { key: 'folio_cite_prefs_v1', label: 'Citation style, language and Quick Copy settings', group: 'Writing & Office' },
  { key: 'folio_csl_styles_v1', label: 'Installed CSL citation styles and locales (browser build)', group: 'Writing & Office' },
  { key: 'folio_openurl_v1', label: 'OpenURL library resolver and proxy setting', group: 'Writing & Office' },
  { key: 'folio_journal_abbrev_v1', label: 'Journal abbreviation list', group: 'Writing & Office' },
  { key: 'folio_citation_refs_v1', label: 'Reference lists fetched from OpenAlex for citation maps', group: 'Discovery' },
  { key: 'folio_journal_alerts_v10', label: 'ABDC A*/A + Nature/Science local pool & watch lists', group: 'Discovery' },
  { key: 'folio_journal_alerts_v7', label: 'Journal pool from builds before v1.0 (read once to upgrade)', group: 'Discovery' },
  { key: 'folio_feeds_v1', label: 'RSS and Atom feed subscriptions and read state', group: 'Discovery' },
  { key: 'folio_open_discovery_v1', label: 'OpenAlex / Semantic Scholar / arXiv / PubMed enrichment cache', group: 'Discovery' },
  { key: 'folio_shelf3d_galaxy_v1', label: '3D Shelf & Citation Galaxy', group: 'Discovery' },
  { key: 'folio_cpu_ai_lab_v1', label: 'CPU semantic lab & copilot sessions', group: 'Discovery' },
  { key: 'folio_home_hub_v10', label: 'Home (F1) hub: card layout, to-dos & Notion board sync, quotes, focus sprints', group: 'Workspace & UI' },
  { key: 'folio_home_hub_v7', label: 'Home (F1) hub from builds before v1.0 (read once to upgrade)', group: 'Workspace & UI' },
  { key: 'folio_focus_productivity_v10', label: 'Focus log: 365-day activity, sprint goal & Distraction Parking Lot', group: 'Workspace & UI' },
  { key: 'folio_focus_sessions_v1', label: 'Focus session history and earlier settings', group: 'Workspace & UI' },
  { key: 'folio_focus_preferences_v1', label: 'Focus timer and audio preferences', group: 'Workspace & UI' },
  { key: 'folio_focus_goal_v1', label: 'Focus sprint goal', group: 'Workspace & UI' },
  { key: 'folio_focus_scratchpad_v1', label: 'Quick research scratchpad', group: 'Workspace & UI' },
  { key: 'folio_research_projects_v1', label: 'Research Studio projects, evidence, drafts and practice', group: 'Knowledge Suites' },
  { key: 'folio_research_layout_v1', label: 'Research Studio layout and colors', group: 'Workspace & UI' },
  { key: 'folio_qiqqa_config_v1', label: 'Configuration (Shift+F1) settings', group: 'Workspace & UI' },
  { key: 'folio_appearance_v7', label: 'Theme, paper & typography', group: 'Workspace & UI' },
  { key: 'folio_looseleaf_default_v090', label: 'Looseleaf default-theme setting', group: 'Workspace & UI' },
  { key: 'folio_sidebar_layouts_v7', label: 'Sidebar layouts', group: 'Workspace & UI' },
  { key: 'folio_split_workspace_v1', label: 'Split workspace', group: 'Workspace & UI' },
  { key: 'folio_split_layouts_v1', label: 'Split Studio saved layouts', group: 'Workspace & UI' },
  { key: 'folio_ui_customization_v1', label: 'Toolbar mode, pinned tools, hidden suites & keymap', group: 'Workspace & UI' },
  { key: 'folio_named_layouts_v1', label: 'Saved named split layouts', group: 'Workspace & UI' },
  { key: 'folio_clip_stack_v1', label: 'Clipboard Stack: collected clips with provenance', group: 'Knowledge Suites' },
  { key: 'folio_research_bus_v1', label: 'Cross-suite sync rules & provenance journal', group: 'Workspace & UI' },
];

export interface StudioSuitesBundle {
  format: string;
  version: number;
  device_id: string;
  hlc: string;
  saved_at_ms: number;
  entries: Record<string, string>;
  /** SHA-256 over the canonical entries (present in exported files, optional from native). */
  sha256?: string;
}

export interface KeyValueStore {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

// Pre-upgrade pools and the Home card can hold a transient journal search.
// Strip only this top-level UI field. Saved views and keyword watches travel.
const JOURNAL_TEXT = new Map([
  ['folio_journal_alerts_v10', 'searchQuery'], ['folio_journal_alerts_v7', 'searchQuery'],
  ['folio_home_hub_v10', 'homeJournalQuery'], ['folio_home_hub_v7', 'homeJournalQuery'],
]);

function withoutJournalText(entries: Entries, restoring = false): Entries {
  const result = { ...entries };
  for (const [key, field] of JOURNAL_TEXT) {
    const raw = result[key];
    if (!raw || (!raw.includes(field) && !raw.includes('\\u'))) continue;
    try {
      const data = asRecord(JSON.parse(raw));
      if (!data) throw new Error('Invalid suite payload');
      if (Object.hasOwn(data, field)) {
        delete data[field];
        result[key] = JSON.stringify(data);
      }
    } catch {
      // An unreadable incoming record must never act as a deletion on restore.
      if (restoring) throw new Error('Cannot read the saved journal filters. Check the backup and try again.');
      // Never export an uninspectable search. The original remains on this device.
      delete result[key];
    }
  }
  return result;
}

export function isSyncableSuiteKey(key: string): boolean {
  // Unreadable journal and Home copies can also hold private search text.
  const source = key.split('__unreadable_', 1)[0];
  if (source !== key && JOURNAL_TEXT.has(source)) return false;
  return key.startsWith(SUITE_KEY_PREFIX) && !DEVICE_LOCAL_KEYS.has(source) && /^[A-Za-z0-9_.:-]{1,96}$/.test(key);
}

/** Only local restore and rollback may use the original unredacted bytes. */
export function rawSuiteEntries(store: KeyValueStore): Entries {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && isSyncableSuiteKey(k)) keys.push(k);
  }
  keys.sort();
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = store.getItem(k);
    if (v !== null) out[k] = v;
  }
  return out;
}

/** Public snapshots for sync and export. */
export function collectSuiteEntries(store: KeyValueStore): Entries {
  return withoutJournalText(rawSuiteEntries(store));
}

export function canonicalEntriesJson(entries: Record<string, string>): string {
  const sorted = Object.keys(entries)
    .sort()
    .map((k) => [k, entries[k]]);
  return JSON.stringify(sorted);
}

const DETAILS_KEY = 'folio_qiqqa_doc_extra_v5';
const scopedKeys = [DETAILS_KEY, 'folio_library_collections_v1', 'folio_smart_collections_v10'];
const ownedKey = (key: string, base: string) => key === base || key.startsWith(base + ':');
type Entries = Record<string, string>;

/** Match the same ownership and revision rules as ordinary writers. A removed
 * file also needs a receipt or an older window could recreate it on the next edit. */
export function restoredRevisions(before: Entries, after: Entries, activeTimer: string | null = null): RestoreRevision[] {
  const changes: RestoreRevision[] = [];
  const home = 'folio_home_hub_v10';
  if (before[home] !== after[home] || before[KNOWLEDGE_KEY] !== after[KNOWLEDGE_KEY]) {
    const read = (entries: Entries) => homeKnowledgeRevision(entries[home] ?? null, entries[KNOWLEDGE_KEY] ?? null);
    changes.push({ name: 'folio-home-knowledge-writes', before: read(before), after: read(after), hash: true });
  }
  if (before[FOCUS_SESSIONS_KEY] !== after[FOCUS_SESSIONS_KEY]
    || before[FOCUS_PREFERENCES_KEY] !== after[FOCUS_PREFERENCES_KEY]) {
    const timer = (values: Entries) => focusTimerRevision(
      activeTimer, values[FOCUS_SESSIONS_KEY] ?? null, values[FOCUS_PREFERENCES_KEY] ?? null,
    );
    changes.push({ name: FOCUS_TIMER_LOCK, before: timer(before), after: timer(after) });
  }
  const focus = new Map([
    ['folio_focus_productivity_v10', 'folio-focus-activity'],
    ['folio_focus_goal_v1', 'folio-focus-sprintIntention'],
    ['folio_focus_scratchpad_v1', 'folio-focus-quickScratchpad'],
  ]);
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[key] === after[key] || !isSyncableSuiteKey(key) || key.includes('__unreadable_')) continue;
    const previous = before[key] ?? null;
    const next = after[key] ?? null;
    const textLock = focus.get(key);
    if (textLock) {
      changes.push({ name: textLock, before: textRevision(previous), after: textRevision(next) });
    } else if (key === 'folio_workbook_v8') {
      changes.push({ name: 'folio-workbook', before: stableHash(previous), after: stableHash(next) });
    } else if (key === 'folio_discourse_qce_v7') {
      changes.push({ name: 'folio-discourse-ledger', before: stableHash(previous), after: stableHash(next) });
    } else if (key === 'folio_clip_stack_v1') {
      changes.push({ name: 'folio-clip-stack', before: stableHash(previous), after: stableHash(next) });
    } else if (key === 'folio_journal_alerts_v10') {
      changes.push({ name: 'folio-journal-pool', before: recordRevision(previous), after: recordRevision(next), hash: true });
    } else if (ownedKey(key, DETAILS_KEY)) {
      changes.push({
        name: 'folio-document-details' + key.slice(DETAILS_KEY.length),
        before: stableHash(previous), after: stableHash(next),
      });
    } else if (key === 'folio_research_projects_v1' || [LEGACY_OFFICE_KEY, LEGACY_WORD_KEY, BASE_MATRIX_KEY].some((base) => ownedKey(key, base))) {
      const name = key === 'folio_research_projects_v1' ? 'folio-research-projects' : 'folio-writing-' + key;
      changes.push({ name, before: recordRevision(previous), after: recordRevision(next), hash: true });
    }
  }
  return changes;
}

/** A backup may be older than a privacy choice. Prepare the exact bytes
 * before taking receipts, writing storage or notifying peers. In particular,
 * replacing a stack with no stack would otherwise turn on default capture.
 * A restore may turn a switch off but never enables it on this device. */
export function respectCaptureOptOut(
  before: Record<string, string>, incoming: Record<string, string>,
): Record<string, string> | undefined {
  const key = 'folio_clip_stack_v1';
  if (before[key] === incoming[key]) return incoming;
  function options(raw: string | undefined) {
    if (raw === undefined) return { version: 1, clips: [], captureAll: true, collectionMode: false };
    try {
      const record: Record<string, unknown> = JSON.parse(raw);
      if (!record || !Array.isArray(record.clips)
        || (record.captureAll !== undefined && typeof record.captureAll !== 'boolean')
        || (record.collectionMode !== undefined && typeof record.collectionMode !== 'boolean')) return undefined;
      return record;
    } catch {
      // Leave malformed stacks untouched. Parsing must not reset a privacy preference.
      return undefined;
    }
  }
  const previous = options(before[key]);
  const next = options(incoming[key]);
  if (!next) return;
  const captureAll = !!previous && previous.captureAll !== false && next.captureAll !== false;
  const collectionMode = previous?.collectionMode === true && next.collectionMode === true;
  if (captureAll === (next.captureAll !== false) && collectionMode === (next.collectionMode === true)) return incoming;
  return { ...incoming, [key]: JSON.stringify({ ...next, captureAll, collectionMode }) };
}

export function sameSuiteEntries(left: Entries, right: Entries): boolean {
  return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every((key) => left[key] === right[key]);
}

/** Both a full backup and a desktop suite recovery must participate in the
 * existing writers. The caller chooses the point in its catalog transaction
 * at which to apply the snapshot, then confirms any required desktop save. */
export async function commitSuiteRestore<T>(
  store: KeyValueStore, before: Entries, entries: Entries, commit: (write: () => void, target: Entries) => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; message: string }> {
  let rollback: (() => boolean) | undefined;
  let undone = true;
  let written = false;
  try {
    const localBefore = rawSuiteEntries(store);
    if (!sameSuiteEntries(before, withoutJournalText(localBefore))) throw new Error('Saved work changed while preparing the restore.');
    const target = respectCaptureOptOut(before, entries);
    if (!target) throw new Error('Cannot read the clipboard in this backup. Nothing was restored.');
    entries = withoutJournalText(target, true);
    // Restoring an unrelated suite must not overwrite an unchanged local search.
    for (const key of JOURNAL_TEXT.keys()) {
      if (localBefore[key] !== undefined && before[key] === entries[key]) entries[key] = localBefore[key];
    }
    // A dry-run store has no other windows and must never publish real receipts.
    const revisions = store instanceof MemoryKeyValueStore ? [] : restoredRevisions(localBefore, entries, store.getItem(FOCUS_RUN_KEY));
    const value = await withRestoreRevisions(revisions, async (check) => {
      const write = () => {
        check();
        if (!sameSuiteEntries(localBefore, rawSuiteEntries(store))) {
          throw new Error('Saved work changed while preparing the restore. Review the latest work and try again.');
        }
        const applied = applyBundleToStore(store, { entries }, 'replace');
        if (applied.error) {
          undone = !applied.rollbackIncomplete;
          throw new Error(applied.error);
        }
        written = true;
        rollback = () => restoreSuiteEntries(store, localBefore, entries);
        if (!sameSuiteEntries(entries, rawSuiteEntries(store))) {
          throw new Error('The browser could not verify the restored values.');
        }
      };
      try {
        const result = await commit(write, entries);
        check();
        if (!rollback) throw new Error('The restore stopped before saving any suites.');
        return result;
      } catch (error) {
        // Undo while writers are still excluded, before aborting the staged receipts.
        if (rollback) undone = rollback();
        rollback = undefined;
        throw error;
      }
    });
    return { ok: true, value };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (rollback) undone = rollback();
    const status = written && undone ? 'Restore undone.' : 'Restore stopped.';
    const result = undone ? 'Current suites are unchanged.' : 'Some suites could not be put back. Export a backup now and restart the app.';
    return { ok: false, message: `${status} ${reason} ${result}` };
  }
}

function backupDetails(text?: string): Record<string, Record<string, unknown>> {
  const rows = text === undefined ? {} : asRecord(JSON.parse(text));
  if (!rows || !Object.values(rows).every(readableDocExtra)) throw new Error('Unreadable document details. Check the backup and try again.');
  return rows as Record<string, Record<string, unknown>>;
}

/** A private backup retains complete annotations, ink, OCR and custom fields.
 * A saved PDF password belongs to the device, even in an older imported file. */
export function privateBackupEntries(entries: Entries): Entries {
  const result = withoutJournalText(entries);
  for (const [key, raw] of Object.entries(entries)) {
    if (key.startsWith('folio_journal_query_v1') ||
        (key.includes('__unreadable_') && JOURNAL_TEXT.has(key.split('__unreadable_', 1)[0]))) {
      delete result[key];
      continue;
    }
    if (!ownedKey(key.split('__unreadable_', 1)[0], DETAILS_KEY)) continue;
    if (key.includes('__unreadable_')) {
      // A damaged document copy cannot be inspected for passwords.
      delete result[key];
      continue;
    }
    const rows = backupDetails(raw);
    for (const extra of Object.values(rows)) stripPdfPasswords(extra);
    result[key] = JSON.stringify(rows);
  }
  return result;
}

export interface BackupScope {
  /** The native vault uses one details table shared by its libraries. */
  native: boolean;
  libraryId: string;
  ids: ReadonlySet<string>;
  fallback: Record<string, unknown>;
  /** Unbound archives can only add portable references to a fresh catalog. */
  isolated: boolean;
}

/** Ordinary suite files are restored in full. A library snapshot has authority
 * only over the records it actually contains in the selected catalog. */
export function libraryRestoreEntries(before: Entries, incoming: Entries, scope: BackupScope): Entries {
  const keyFor = (base: string) => scope.native || scope.libraryId === 'default' ? base : base + ':' + scope.libraryId;
  const result = scope.isolated ? { ...before } : { ...incoming };
  for (const key of new Set([...Object.keys(before), ...Object.keys(result)])) {
    const base = scopedKeys.find((prefix) => ownedKey(key.split('__unreadable_', 1)[0], prefix));
    if (!base || (base !== DETAILS_KEY && key === keyFor(base))) continue;
    if (Object.hasOwn(before, key)) result[key] = before[key];
    else delete result[key];
  }
  const key = keyFor(DETAILS_KEY);
  const existing = backupDetails(before[key]);
  const source = backupDetails(scope.isolated ? undefined : incoming[key]);
  for (const id of scope.ids) {
    if (Object.hasOwn(Object.prototype, id)) throw new Error('The backup contains an invalid paper identifier.');
    const extra = source[id] ?? scope.fallback[id];
    if (extra === undefined) continue;
    if (!readableDocExtra(extra)) throw new Error('The backup contains invalid paper annotations.');
    existing[id] = restorePdfDetails(existing[id], asRecord(extra)!);
  }
  if (Object.keys(existing).length) result[key] = JSON.stringify(existing);
  return result;
}

export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function buildStudioBundle(
  entries: Record<string, string>,
  meta: { deviceId?: string; hlc?: string; nowMs?: number } = {}
): Promise<StudioSuitesBundle> {
  const syncable = withoutJournalText(Object.fromEntries(Object.entries(entries).filter(([key]) => isSyncableSuiteKey(key))));
  return {
    format: STUDIO_BUNDLE_FORMAT,
    version: STUDIO_BUNDLE_VERSION,
    device_id: meta.deviceId ?? 'browser',
    hlc: meta.hlc ?? '',
    saved_at_ms: meta.nowMs ?? Date.now(),
    entries: syncable,
    sha256: await sha256Hex(canonicalEntriesJson(syncable)),
  };
}

export interface BundleValidation {
  ok: boolean;
  errors: string[];
  bundle?: StudioSuitesBundle;
}

export async function validateStudioBundle(raw: unknown): Promise<BundleValidation> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['Not a JSON object'] };
  const b = raw as Partial<StudioSuitesBundle>;
  if (b.format !== STUDIO_BUNDLE_FORMAT) errors.push(`Unexpected format "${String(b.format)}"`);
  if (typeof b.version !== 'number' || b.version > STUDIO_BUNDLE_VERSION) {
    errors.push(`Unsupported bundle version ${String(b.version)}`);
  }
  if (!b.entries || typeof b.entries !== 'object' || Array.isArray(b.entries)) {
    errors.push('Missing entries');
  } else {
    for (const [k, v] of Object.entries(b.entries)) {
      if (!isSyncableSuiteKey(k)) errors.push(`Invalid suite key "${k}"`);
      if (typeof v !== 'string') errors.push(`Payload for ${k} is not a string`);
    }
  }
  if (errors.length === 0 && b.sha256) {
    const actual = await sha256Hex(canonicalEntriesJson(b.entries as Record<string, string>));
    if (actual !== b.sha256) errors.push('Integrity check failed (SHA-256 mismatch)');
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, errors, bundle: b as StudioSuitesBundle };
}

/** Result of `applyBundleToStore`. `error` is set when a write failed and the store was rolled back. */
export interface ApplyBundleResult {
  written: number;
  removed: number;
  error?: string;
  /** True when a failed apply could not put every earlier value back. */
  rollbackIncomplete?: boolean;
}

/**
 * Writes bundle entries into storage. `replace` also removes syncable keys absent from the bundle
 * (full restore); `merge` keeps them. Returns the number of keys written / removed.
 *
 * The apply is all-or-nothing: the syncable entries are snapshotted first, and if any write or
 * remove throws (for example a full storage area) every syncable key is put back as it was and the
 * result carries `error`, so a restore never leaves suites half old and half new.
 */
export function applyBundleToStore(
  store: KeyValueStore,
  bundle: Pick<StudioSuitesBundle, 'entries'>,
  mode: 'merge' | 'replace'
): ApplyBundleResult {
  const before = rawSuiteEntries(store);
  const applied = { ...before };
  let written = 0;
  let removed = 0;
  try {
    if (mode === 'replace') {
      for (const k of Object.keys(before)) {
        if (!(k in bundle.entries)) {
          store.removeItem(k);
          delete applied[k];
          if (store.getItem(k) !== null) throw new Error('A suite could not be removed.');
          removed++;
        }
      }
    }
    for (const [k, v] of Object.entries(bundle.entries)) {
      if (!isSyncableSuiteKey(k)) continue;
      if (store.getItem(k) !== v) {
        store.setItem(k, v);
        applied[k] = v;
        if (store.getItem(k) !== v) throw new Error('A restored suite could not be verified.');
        written++;
      }
    }
    return { written, removed };
  } catch (err) {
    const error = err instanceof Error && err.name === 'QuotaExceededError' ? 'the storage area is full' : String((err as Error)?.message ?? err);
    return { written: 0, removed: 0, error, rollbackIncomplete: !restoreSuiteEntries(store, before, applied) };
  }
}

/**
 * Restore only values this operation wrote if an expected state is supplied.
 * A later edit from another window always wins over a delayed rollback.
 */
export function restoreSuiteEntries(store: KeyValueStore, snapshot: Entries, applied?: Entries): boolean {
  let ok = true;
  for (const k of Object.keys(applied ?? collectSuiteEntries(store))) {
    if (k in snapshot) continue;
    try {
      if (applied && store.getItem(k) !== applied[k]) continue;
      store.removeItem(k);
      if (store.getItem(k) !== null) ok = false;
    } catch {
      ok = false;
    }
  }
  for (const [k, v] of Object.entries(snapshot)) {
    if (!isSyncableSuiteKey(k)) continue;
    try {
      const current = store.getItem(k);
      if (applied && current !== (applied[k] ?? null)) continue;
      if (current !== v) {
        store.setItem(k, v);
        if (store.getItem(k) !== v) ok = false;
      }
    } catch {
      ok = false;
    }
  }
  return ok;
}

export interface SuiteInventoryRow {
  key: string;
  label: string;
  group: SuiteRegistryEntry['group'] | 'Other';
  bytes: number;
}

export function summarizeSuiteEntries(entries: Record<string, string>): SuiteInventoryRow[] {
  return Object.entries(entries)
    .map(([key, value]) => {
      const base = [LEGACY_OFFICE_KEY, LEGACY_WORD_KEY, BASE_MATRIX_KEY].find((prefix) => key.startsWith(prefix + ':'));
      const reg = SUITE_REGISTRY.find((r) => r.key === (base ?? key));
      return {
        key,
        label: base ? `${reg?.label} · ${key.slice(base.length + 1)}` : reg?.label ?? key,
        group: reg?.group ?? ('Other' as const),
        bytes: new TextEncoder().encode(value).length,
      };
    })
    .sort((a, b) => a.group.localeCompare(b.group) || a.key.localeCompare(b.key));
}

/** In-memory Storage implementation used by tests and by the dry-run restore preview. */
export class MemoryKeyValueStore implements KeyValueStore {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}
