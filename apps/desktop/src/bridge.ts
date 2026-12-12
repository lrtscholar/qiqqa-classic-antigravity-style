import { nativeCitationKeys, type CitationKeyRecord } from './citation_keys';
import { runDesktopStep, type DesktopStepResult } from './desktop_step';
import { rememberNativeDocument } from './native_document_writes';
// Dual-mode bridge: calls native Tauri v2 Rust commands, native OS file dialogs, and
// Tauri background daemon events when inside the desktop binary, and degrades cleanly to
// local browser preview helpers when opened outside Tauri.

import { listen } from '@tauri-apps/api/event';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import type { EpubChapterPayload } from './epub_reader';
import type { ModelPackRow } from './settings';

export interface DocRecord extends CitationKeyRecord {
  doc_kind: 'pdf' | 'epub_reflow' | 'epub_fixed' | 'vanilla';
  title: string;
  authors_display: string;
  year: number | null;
  venue: string;
  reading_stage: string;
  rating: number;
  is_favourite: boolean;
  page_or_spine_cnt: number;
  doi: string | null;
  tags: string[];
  auto_tags: string[];
  abstract_text: string;
  excerpt_html: string;
  portals: { id: string; label: string; target: string; page?: number; caption: string; formula?: string; sourcePage?: number; pdfId?: string }[];
  /** Browser-only archive. Only the current PDF's portals are projected into the Reader. */
  browserPortalFiles?: Record<string, DocRecord['portals']>;
  content_blake3?: string | null;
  ocr_status?: 'none' | 'embedded' | 'ocr_done' | 'failed';
  localPdfBytes?: Uint8Array;
  /** Browser build: this record's PDF is kept in the browser's own storage (see browser_library_store.ts). */
  browserStoredPdf?: boolean;
  /** Changes in the same transaction as the browser's primary PDF, even for equal-length files. */
  browserPdfRevision?: string;
  /** Identity of these PDF bytes. Unlike the write revision, it survives a round trip through attachments. */
  browserPdfId?: string;
  /** Original local file name, retained when the primary is moved to attachments. */
  browserPdfName?: string;
  epubChapters?: EpubChapterPayload[];
  /** Locator for a reference-only record imported without its original book. */
  referenceUnit?: 'chapter';
  /** Structured item data (CSL-JSON: type, creators with roles, full date, type fields); see csl_item.ts. */
  csl?: import('./csl_item').CslItem;
  /** Last change to the record (ms since the epoch), when known. */
  modified_at_ms?: number;
  /** Browser build: when the record went to the trash (ms); trashed records are kept apart from state.docs. */
  trashed_at_ms?: number;
}

export interface SrsCardItem {
  id: string;
  deck_id?: string;
  source_anchor_id?: string | null;
  card_kind: 'basic' | 'cloze' | 'image_occlusion' | 'math_formula';
  source_label: string;
  front: string;
  back: string;
  stability: number;
  difficulty: number;
  reps: number;
  lapses?: number;
  state?: number;
  due_at_ms?: number;
  occlusion_labels?: string[];
}

export interface ScreeningDoc {
  id: string;
  title: string;
  authors: string;
  year: number;
  venue: string;
  abstract_text: string;
  score: number;
  /** 1 include, -1 exclude, 2 maybe, 0 not screened. */
  decision: -1 | 0 | 1 | 2;
  /** Exclusion reason, when one was chosen. */
  reason?: string;
}

export interface InkSample {
  x: number;
  y: number;
  pressure: number;
  tilt_x: number;
  tilt_y: number;
  dt_ms: number;
}

export interface InkStrokeItem {
  id: string;
  layerId?: string;
  tool: 'pen' | 'fountain' | 'highlighter' | 'shape';
  color: string;
  width: number;
  points: InkSample[];
  audioOffsetMs: number;
  snappedLabel?: string;
}

export interface CanvasBoardNode {
  id: string;
  type: 'text' | 'link' | 'group';
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  kindTag: string;
  color?: string;
  file?: string;
}

export interface CanvasBoardEdge {
  id: string;
  fromNode: string;
  toNode: string;
  label?: string;
}

export interface WatchFolderItem {
  path: string;
  auto_tags: string[];
  recursive: boolean;
}

export interface AudioRecordingItem {
  id: string;
  library_id: string;
  blob_blake3: string;
  duration_ms: number;
  created_at_ms: number;
}

export interface StylusTelemetrySnapshot {
  total_samples: number;
  buffered_samples: number;
  estimated_hz: number;
  avg_pressure: number;
  max_tilt_deg: number;
  palm_rejections: number;
}

export interface CompiledTypstResult {
  page_count: number;
  svg_pages: string[];
  pdf_base64: string;
  warnings: string[];
}

export interface SynthesizedAudioResult {
  wav_base64: string;
  ipa_phonemes: string;
  word_cues: { word: string; start_ms: number; end_ms: number; char_offset: number }[];
}

export interface NativeDocumentDto {
  id: string;
  library_id: string;
  deleted_hlc?: string | null;
  doc_kind: 'pdf' | 'epub_reflow' | 'epub_fixed' | 'vanilla' | 'vanilla_reference';
  content_blake3: string | null;
  page_or_spine_cnt: number;
  title: string;
  authors_display: string;
  year: number | null;
  venue: string;
  doi: string | null;
  arxiv_id: string | null;
  citekey: string | null;
  abstract_text: string;
  reading_stage: string;
  rating: number;
  is_favourite: boolean;
  ocr_status?: 'none' | 'embedded' | 'ocr_done' | 'failed';
  csl_json?: unknown;
  modified_at_ms?: number;
}

export interface LibraryRecord {
  id: string;
  title: string;
  description: string;
  watch_folders: WatchFolderItem[];
  created_at_ms: number;
}

export interface CapturedPaper {
  libraryId?: string;
  docId: string | null;
  citekey: string;
}

export interface NoteRecord {
  id: string;
  title: string;
  markdown_cache: string;
  modified_at_ms?: number;
  /** The library record the note is about (vault notes with a `docId` in their frontmatter). */
  doc_id?: string;
  /** Local identity retained when projecting a vault note into library search. */
  source_library_id?: string;
  source_citekey?: string;
  source_kind?: 'draft' | 'snapshot' | 'literature';
  captured_papers?: CapturedPaper[];
  bindings?: import('./writing_ranges').CitationBinding[];
  captured?: import('./writing_ranges').TextRange[];
  generated_prefix?: string;
}

export interface CanvasBoardRecord {
  id: string;
  title: string;
  jsoncanvas_blob: string;
}

export interface InkNotebookRecord {
  id: string;
  title: string;
  attached_doc_id: string | null;
}

export interface DuplicateClusterDto {
  reason: string;
  primary_id: string;
  primary_title: string;
  duplicate_id: string;
  duplicate_title: string;
  hamming_distance: number;
}

export interface SearchHitDto {
  chunk_id?: string;
  doc_id: string;
  title: string;
  location: string;
  snippet_html: string;
  score: number;
}

export interface GroundedExcerptDto {
  doc_id: string;
  title?: string;
  location: string;
  sentence: string;
  score: number;
}

export interface SmartJumpDto {
  label: string;
  kind: string;
  source_page: number;
  target_page: number;
  target_snippet: string;
}

export interface SchedulePreviewDto {
  again_days: number;
  hard_days: number;
  good_days: number;
  easy_days: number;
}

export interface GraphEdgeDto {
  id: string;
  src_kind: string;
  src_id: string;
  dst_kind: string;
  dst_id: string;
  relation: string;
}

export interface ScreeningQueueDto {
  project_id: string;
  model_preset: string;
  included_count: number;
  excluded_count: number;
  consecutive_irrelevant: number;
  stopping_suggested: boolean;
  items: {
    doc_id: string;
    title: string;
    authors: string;
    year: number;
    venue: string;
    abstract_text: string;
    score: number;
    /** 1 include, -1 exclude, 2 maybe, 0 not screened. */
    decision: -1 | 0 | 1 | 2;
    /** Exclusion reason recorded with the decision (older desktop builds omit it). */
    reason?: string;
  }[];
}

export interface CitationNetworkDto {
  analysis: {
    nodes: {
      work_key: string;
      in_degree: number;
      out_degree: number;
      pagerank: number;
      community_id: number;
      x: number;
      y: number;
    }[];
    top_cocitations: { work_a: string; work_b: string; shared_count: number }[];
    top_bib_coupling: { work_a: string; work_b: string; shared_count: number }[];
    community_count: number;
  };
  edges: { citing_work_key: string; cited_work_key: string; source_api: string }[];
  labels: Record<string, string>;
}

export interface ExpeditionThemeDto {
  theme_id: number;
  label: string;
  top_terms: [string, number][];
  doc_indices: number[];
}

export interface ExpeditionDto {
  themes: ExpeditionThemeDto[];
  doc_order: string[];
  doc_lookup: Record<string, [string, string]>;
  tags_updated: number;
}

export interface SpreadsheetCellDto {
  /** Exact evidence text, even when it starts with an equals sign. */
  literal?: boolean;
  row: number;
  col: number;
  input: string;
  display: string;
}

export interface SpreadsheetSheetDto {
  name: string;
  rows: number;
  cols: number;
  cells: SpreadsheetCellDto[];
}

export interface SpreadsheetWorkbookDto {
  title: string;
  sheets: SpreadsheetSheetDto[];
}

export type WordBlockDto = import('./writing_ranges').WritingOrigins & {
  /** Only this exact group of generated blocks may be refreshed as a bibliography. */
  generatedList?: { text: string; index: number; count: number };
  /** An optional writing prompt shown only while an outline paragraph is blank. */
  prompt?: string;
} & (
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string; bold?: boolean; italic?: boolean }
  | { kind: 'bullet'; text: string }
  | { kind: 'quote'; text: string }
  | { kind: 'table'; rows: string[][] });

export interface WordDocumentModelDto {
  title: string;
  blocks: WordBlockDto[];
  /** The draft's last explicit choice in Quick Word or InCite. */
  numeric?: boolean;
}

export interface InkNoteHitDto {
  notebook_id: string;
  notebook_title: string;
  page_index: number;
  snippet: string;
  stroke_count: number;
  score: number;
}

export interface NativeBootstrapPayload {
  libraries: LibraryRecord[];
  active_library_id: string;
  default_notebook_id: string;
  document_count?: number;
  documents: { document: NativeDocumentDto; tags: [string, string, number][] }[];
  notes: NoteRecord[];
  canvases: CanvasBoardRecord[];
  notebooks: InkNotebookRecord[];
  due_cards: {
    id: string;
    deck_id: string;
    source_anchor_id: string | null;
    card_kind: 'basic' | 'cloze' | 'image_occlusion' | 'math_formula';
    front_md: string;
    back_md: string;
    state: number;
    stability: number;
    difficulty: number;
    due_at_ms: number;
    reps: number;
    lapses: number;
  }[];
  ink_strokes: {
    id: string;
    layer_id: string;
    tool_kind: string;
    color_argb: number;
    base_width: number;
    audio_offset_ms: number | null;
    points: InkSample[];
  }[];
  watch_folders: WatchFolderItem[];
  model_packs: ModelPackRow[];
  audio_recordings: AudioRecordingItem[];
}

export interface NativeDocDetailPayload {
  document: NativeDocumentDto;
  tags: [string, string, number][];
  annotations: [
    { id: string; body_md: string; color_argb: number; library_id?: string; anchor_id?: string;
      ann_kind?: string; tags?: string[]; suppress_in_report?: boolean; deleted_hlc?: string | null;
      created_at_ms?: number; modified_at_ms?: number },
    { id: string; quote: { exact: string } | null; locator: Record<string, unknown>;
      library_id?: string; target_id?: string; deleted_hlc?: string | null }
  ][];
  portals: { id: string; label: string; target_anchor_id: string }[];
  portal_targets?: { id: string; library_id: string; target_id: string; quote: { exact: string } | null;
    locator: { kind: string; page?: number; content_blake3?: string | null } }[];
  epub_chapters: EpubChapterPayload[];
  smart_jumps?: SmartJumpDto[];
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && typeof window.__TAURI_INTERNALS__?.invoke === 'function';
}

export async function invokeDesktop<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  try {
    return await window.__TAURI_INTERNALS__!.invoke<T>(cmd, args);
  } catch (err) {
    console.warn(`[Folio IPC] ${cmd} failed:`, err);
    return null;
  }
}

export async function invokeDesktopOrThrow<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error('Not running inside native Tauri v2 shell');
  }
  return await window.__TAURI_INTERNALS__!.invoke<T>(cmd, args);
}

export async function listenDesktopEvent<T>(
  eventName: string,
  handler: (payload: T) => void
): Promise<(() => void) | null> {
  if (!isTauriRuntime()) return null;
  try {
    const unlisten = await listen<T>(eventName, (ev) => handler(ev.payload));
    return unlisten;
  } catch {
    return null;
  }
}

export async function pickNativeFiles(opts: {
  title: string;
  multiple?: boolean;
  extensions: string[];
  onError?: (message: string) => void;
}): Promise<string[] | null> {
  if (!isTauriRuntime()) return null;
  try {
    const res = await openDialog({
      title: opts.title,
      multiple: opts.multiple ?? false,
      directory: false,
      filters: [{ name: opts.title, extensions: opts.extensions }],
    });
    if (!res) return null;
    return Array.isArray(res) ? res : [res];
  } catch (error) {
    opts.onError?.(`Could not open the file picker. ${String(error)}`);
    return null;
  }
}

export async function pickNativeFolder(title: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    const res = await openDialog({ title, directory: true, multiple: false });
    if (!res) return null;
    return Array.isArray(res) ? (res[0] ?? null) : res;
  } catch {
    return null;
  }
}

export async function pickNativeSavePath(opts: {
  title: string;
  defaultPath: string;
  extensions: string[];
  onError?: (message: string) => void;
}): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    const res = await saveDialog({
      title: opts.title,
      defaultPath: opts.defaultPath,
      filters: [{ name: opts.title, extensions: opts.extensions }],
    });
    return res ?? null;
  } catch (error) {
    opts.onError?.(`Could not open the save dialog. ${String(error)}`);
    return null;
  }
}

/// Converts a browser `Uint8Array` to base64 safely (chunked to avoid call-stack limits).
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/// Triggers an offline file download in browser preview mode (or when user exports outside dialog).
export function triggerBrowserDownload(filename: string, bytes: Uint8Array, mime: string) {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function hexToArgb(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0xff1b1917;
  return (0xff000000 | parseInt(clean, 16)) >>> 0;
}

export function argbToHex(argb: number): string {
  const rgb = (argb & 0x00ffffff) >>> 0;
  return `#${rgb.toString(16).padStart(6, '0')}`;
}

/** Stored CSL item data worth carrying: an object with a non-empty type. */
function nativeCsl(v: unknown): boolean {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v) && typeof (v as { type?: unknown }).type === 'string' && (v as { type: string }).type);
}

export function mapNativeDocToRecord(
  dto: NativeDocumentDto,
  tags: [string, string, number][],
  completeLibrary = false,
): DocRecord {
  const userTags = tags.filter(([, k]) => k !== 'auto').map(([n]) => n);
  const autoTags = tags.filter(([, k]) => k === 'auto').map(([n]) => n);
  const kind: DocRecord['doc_kind'] =
    dto.doc_kind === 'vanilla_reference' ? 'vanilla' : dto.doc_kind;
  const record: DocRecord = {
    id: dto.id,
    doc_kind: kind,
    title: dto.title || 'Untitled Document',
    authors_display: dto.authors_display || 'Unknown Author',
    year: dto.year,
    venue: dto.venue || 'Local Vault',
    reading_stage: dto.reading_stage || 'Unread',
    rating: dto.rating ?? 0,
    is_favourite: dto.is_favourite ?? false,
    page_or_spine_cnt: dto.page_or_spine_cnt || 1,
    ...nativeCitationKeys(dto.id, dto.citekey, completeLibrary),
    doi: dto.doi,
    tags: userTags,
    auto_tags: autoTags,
    abstract_text: dto.abstract_text || '',
    excerpt_html: `<p>${(dto.abstract_text || 'Open in the Reader to inspect full pages, create highlights, or pin Sioyek Portals.').replaceAll('<', '&lt;')}</p>`,
    // A catalog row has no targets. Only a matching detail response can
    // supply a saved pin or a detected jump for this file.
    portals: [],
    content_blake3: dto.content_blake3,
    ocr_status: dto.ocr_status,
    ...(nativeCsl(dto.csl_json) ? { csl: dto.csl_json as DocRecord['csl'] } : {}),
    ...(typeof dto.modified_at_ms === 'number' ? { modified_at_ms: dto.modified_at_ms } : {}),
  };
  rememberNativeDocument(record);
  return record;
}

/// Builds the custom `studio-pdf://` URL for zero-copy streaming of verified CAS blobs in Tauri v2.
export function studioCasUrl(blake3: string, ext: string): string {
  const isWin = typeof navigator !== 'undefined' && navigator.userAgent.includes('Windows');
  return isWin ? `http://studio-pdf.localhost/${blake3}.${ext}` : `studio-pdf://localhost/${blake3}.${ext}`;
}

/// Pure-TypeScript mirror of `folio-ink::smart_invert_argb_for_dark_mode` (Saber-inspired HSL).
export function smartInvertHexForDarkMode(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  // Invert luminance smoothly while preserving chroma & hue
  const invL = Math.min(0.93, Math.max(0.18, 1.0 - l));
  const q = invL < 0.5 ? invL * (1 + s) : invL + s - invL * s;
  const p = 2 * invL - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const nr = Math.round(hue2rgb(h + 1 / 3) * 255);
  const ng = Math.round(hue2rgb(h) * 255);
  const nb = Math.round(hue2rgb(h - 1 / 3) * 255);
  return `#${nr.toString(16).padStart(2, '0')}${ng.toString(16).padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`;
}

/** A desktop command run for a user action: failures are reported through `report`, never hidden. */
export function desktopStep<T>(
  cmd: string,
  args: Record<string, unknown> | undefined,
  what: string,
  report: (message: string) => void
): Promise<DesktopStepResult<T>> {
  return runDesktopStep<T>(invokeDesktopOrThrow, cmd, args, what, report);
}

const SAVE_WHAT: Record<string, string> = {
  save_note_markdown: 'save the note',
  save_canvas_json: 'save the brainstorm board',
  save_ink_stroke_points: 'save the ink stroke',
  delete_ink_stroke: 'delete the ink stroke',
  push_stylus_batch: 'record stylus input',
  mark_document_ocr_complete: 'save the OCR text',
  create_library: 'create the library',
  generate_annotation_report_md: 'build the annotation report',
  synthesize_read_aloud_audio: 'generate the read-aloud audio',
  open_workspace_pane_window: 'open the window',
  open_portal_window: 'open the portal window',
  capture_browser_json: 'run the connector test',
  read_text_file: 'read the file',
  run_expedition_and_autotags: 'run Expedition',
};
const lastFailureMsByCmd = new Map<string, number>();

/**
 * Like invokeDesktop (returns null on failure), but tells the user when a save or other change
 * failed. Repeated failures of the same command (for example ink autosave) are reported at most
 * every 20 s; a failure of a different command is always reported.
 */
export async function invokeDesktopReporting<T>(
  cmd: string,
  args: Record<string, unknown> | undefined,
  report: (message: string) => void
): Promise<T | null> {
  if (!isTauriRuntime()) return null;
  const res = await runDesktopStep<T>(invokeDesktopOrThrow, cmd, args, SAVE_WHAT[cmd] ?? cmd.replace(/_/g, ' '), (msg) => {
    const now = Date.now();
    if (now - (lastFailureMsByCmd.get(cmd) ?? 0) < 20_000) return;
    lastFailureMsByCmd.set(cmd, now);
    report(msg);
  });
  return res.ok ? res.value : null;
}

export type ReferencesPageLookup =
  | { found: true; page: number }
  | { found: false; page: number; reason: string };

/**
 * Finds the References page of a document for a "jump to References" action. When the desktop
 * engine finds no heading, or fails, the caller gets the fallback page and the reason, so it can
 * say that it opened the last page instead of claiming it found the References section.
 */
export async function findReferencesPage(docId: string, fallbackPage: number): Promise<ReferencesPageLookup> {
  const page = Math.max(1, fallbackPage);
  if (!isTauriRuntime()) {
    return { found: false, page, reason: 'finding the References heading needs the desktop app' };
  }
  const res = await desktopStep<number | null>('detect_references_page', { docId }, 'search for the References page', () => {});
  if (!res.ok) return { found: false, page, reason: `the search failed (${res.error})` };
  if (res.value && res.value >= 1) return { found: true, page: res.value };
  return { found: false, page, reason: 'no References heading was found' };
}

/** Toast text for a References jump: says plainly when the last page was used instead. */
export function describeReferencesJump(lookup: ReferencesPageLookup, where: string): string {
  return lookup.found
    ? `${where} jumped to References (p.${lookup.page})`
    : `${where} opened the last page (p.${lookup.page}): ${lookup.reason}`;
}
