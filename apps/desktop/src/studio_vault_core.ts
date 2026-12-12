// v1.1.0 Unified Studio Vault (pure core, no DOM / Tauri imports so it is unit-testable in Node).
//
// Every studio suite (Obsidian vault + Dataview + JSONCanvas, Notion databases, Anki/FSRS decks,
// Academic Writer Pro manuscripts, Calc sheets, PRISMA protocols, Synthesis Matrix, Discourse
// ledger, 3D shelf, CPU AI lab, journal pool, appearance, keymaps, ...) persists under a `folio_*`
// key. This module turns that scattered state into ONE versioned, integrity-checked bundle that
// the desktop shell mirrors into the vault's SQLite + `studio-suites.json`, and that users can
// export/restore as a single file.

export const STUDIO_BUNDLE_FORMAT = 'folio-studio-suites';
export const OFFICE_DRAFT_FORMAT = 'folio-office-draft';
export const STUDIO_BUNDLE_VERSION = 1;
export const SUITE_KEY_PREFIX = 'folio_';

/** Keys that are machine-local caches and must never travel between devices. */
const DEVICE_LOCAL_KEYS = new Set<string>([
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

export function isSyncableSuiteKey(key: string): boolean {
  return key.startsWith(SUITE_KEY_PREFIX) && !DEVICE_LOCAL_KEYS.has(key) && /^[A-Za-z0-9_.:-]{1,96}$/.test(key);
}

/** Captures every syncable `folio_*` payload from a Storage-like object (sorted for stable digests). */
export function collectSuiteEntries(store: KeyValueStore): Record<string, string> {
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

export function canonicalEntriesJson(entries: Record<string, string>): string {
  const sorted = Object.keys(entries)
    .sort()
    .map((k) => [k, entries[k]]);
  return JSON.stringify(sorted);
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
  return {
    format: STUDIO_BUNDLE_FORMAT,
    version: STUDIO_BUNDLE_VERSION,
    device_id: meta.deviceId ?? 'browser',
    hlc: meta.hlc ?? '',
    saved_at_ms: meta.nowMs ?? Date.now(),
    entries,
    sha256: await sha256Hex(canonicalEntriesJson(entries)),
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
  if (!b.entries || typeof b.entries !== 'object') {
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
  const before = collectSuiteEntries(store);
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
export function restoreSuiteEntries(store: KeyValueStore, snapshot: Record<string, string>, applied?: Record<string, string>): boolean {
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

export function sameSuiteEntries(left: Record<string, string>, right: Record<string, string>): boolean {
  return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every((key) => left[key] === right[key]);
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
      const reg = SUITE_REGISTRY.find((r) => r.key === key);
      return {
        key,
        label: reg?.label ?? key,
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
