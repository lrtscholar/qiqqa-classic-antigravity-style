// Auto-export (Better BibTeX "keep updated"): pure model, validation and change detection.
// The desktop runner (auto_export.ts) writes the files; nothing here touches the disk.

import type { ExportFormatId } from './csl_style_core';
import { EXPORT_FORMATS } from './csl_style_core';

export type AutoExportScope =
  | { kind: 'library' }
  | { kind: 'smart'; id: string; name: string }
  | { kind: 'collection'; id: string; name: string; subcollections: boolean }
  | { kind: 'tag'; tag: string };

export interface AutoExportLibrary {
  id: string;
  title: string;
}

export interface AutoExport {
  id: string;
  /** Original library. Rules saved before this field existed are paused. */
  library: AutoExportLibrary | null;
  scope: AutoExportScope;
  format: ExportFormatId;
  /** Absolute path the user chose. */
  path: string;
  /** 'change': re-export a few seconds after the library changes; 'manual': only on demand. */
  trigger: 'change' | 'manual';
  lastExportAt: number | null;
  /** Hash of the last written text, so unchanged exports are not rewritten. */
  lastHash: string | null;
  lastError: string | null;
  lastCount: number | null;
}

export const AUTO_EXPORT_DEBOUNCE_MS = 4000;

const EXT_BY_FORMAT: Record<ExportFormatId, string[]> = {
  bibtex: ['bib', 'bibtex'],
  biblatex: ['bib', 'biblatex'],
  csljson: ['json'],
  ris: ['ris'],
};

/** Plain-language problem with a target path, or null when it can be used. */
export function autoExportPathProblem(path: string, format: ExportFormatId): string | null {
  const p = path.trim();
  if (!p) return 'Choose a file to export to.';
  if (!/^(\/|[A-Za-z]:[\\/]|\\\\)/.test(p)) return 'Use a full path (choose the file with the Browse button).';
  const ext = p.toLowerCase().split('.').pop() ?? '';
  const allowed = EXT_BY_FORMAT[format];
  if (!allowed.includes(ext)) return `A ${EXPORT_FORMATS.find((f) => f.id === format)?.label} export must end in .${allowed.join(' or .')}.`;
  return null;
}

export function describeAutoExportScope(s: AutoExportScope): string {
  if (s.kind === 'library') return 'Whole library';
  if (s.kind === 'smart') return `Smart collection “${s.name}”`;
  if (s.kind === 'collection') return `Collection “${s.name}”${s.subcollections ? ' and its subcollections' : ''}`;
  return `Tag “${s.tag}”`;
}

function parseScope(v: unknown): AutoExportScope | null {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  if (!o) return null;
  if (o.kind === 'library') return { kind: 'library' };
  if (o.kind === 'smart' && typeof o.id === 'string' && o.id) return { kind: 'smart', id: o.id, name: typeof o.name === 'string' ? o.name : o.id };
  if (o.kind === 'collection' && typeof o.id === 'string' && o.id) {
    return { kind: 'collection', id: o.id, name: typeof o.name === 'string' ? o.name : o.id, subcollections: o.subcollections === true };
  }
  if (o.kind === 'tag' && typeof o.tag === 'string' && o.tag.trim()) return { kind: 'tag', tag: o.tag.trim() };
  return null;
}

/** Reads the stored list, dropping entries that are malformed. */
export function parseAutoExports(v: unknown): AutoExport[] {
  if (!Array.isArray(v)) return [];
  const out: AutoExport[] = [];
  for (const raw of v) {
    const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
    if (!o || typeof o.id !== 'string' || typeof o.path !== 'string') continue;
    const scope = parseScope(o.scope);
    const format = EXPORT_FORMATS.some((f) => f.id === o.format) ? (o.format as ExportFormatId) : null;
    if (!scope || !format) continue;
    const savedLibrary = o.library as Partial<AutoExportLibrary> | null | undefined;
    const library = typeof savedLibrary?.id === 'string' && savedLibrary.id
      ? { id: savedLibrary.id, title: typeof savedLibrary.title === 'string' ? savedLibrary.title : savedLibrary.id }
      : null;
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    out.push({
      id: o.id,
      library,
      scope,
      format,
      path: o.path,
      trigger: o.trigger === 'manual' ? 'manual' : 'change',
      lastExportAt: num(o.lastExportAt),
      lastHash: typeof o.lastHash === 'string' ? o.lastHash : null,
      lastError: typeof o.lastError === 'string' ? o.lastError : null,
      lastCount: num(o.lastCount),
    });
  }
  return out;
}

/** 32-bit FNV-1a of the text as 8 hex digits (change detection only, not security). */
export function textHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** The receipt for serialized Focus fields, including an intentional empty string. */
export function textRevision(raw: string | null): string | undefined {
  return raw === null ? undefined : `${raw.length}-${textHash(raw)}`;
}

/** Whether an export must be written: forced runs always, otherwise only when the text changed. */
export function needsWrite(ae: AutoExport, text: string, force: boolean): boolean {
  return force || ae.lastHash !== textHash(text) || ae.lastError !== null;
}

/** The exports a library change should re-run. */
export function exportsForChange(list: AutoExport[], libraryId: string | null): AutoExport[] {
  return list.filter((a) => a.trigger === 'change' && a.library?.id === libraryId);
}

export function autoExportPauseReason(rule: AutoExport, library: AutoExportLibrary | null): string | null {
  if (!rule.library) return 'Paused. Recreate this rule from its library to resume it.';
  if (!library) return 'Paused while the library loads.';
  if (rule.library.id !== library.id) return `Paused. Open “${rule.library.title}” to run this rule.`;
  return null;
}

/** Records the outcome of a run. */
export function withRunResult(ae: AutoExport, res: { ok: true; text: string; count: number; at: number } | { ok: false; error: string; at: number }): AutoExport {
  if (res.ok) return { ...ae, lastExportAt: res.at, lastHash: textHash(res.text), lastError: null, lastCount: res.count };
  return { ...ae, lastError: res.error, lastExportAt: res.at };
}

/** A default file name for a new export. */
export function suggestedExportFileName(scope: AutoExportScope, format: ExportFormatId): string {
  const base = scope.kind === 'library' ? 'library' : scope.kind === 'smart' || scope.kind === 'collection' ? scope.name : scope.tag;
  const slug = base.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'export';
  return `${slug}.${EXT_BY_FORMAT[format][0]}`;
}

/** A collection as the pull route and auto-export see it. */
export interface CollectionRefTarget {
  id: string;
  name: string;
  parent_id: string | null;
  deleted_at_ms: number | null;
}

/**
 * Finds a live collection by id, by name (case-insensitive) or by path ("Thesis/Chapter 2").
 * Returns null when nothing matches or a name matches several collections.
 */
export function findCollectionByRef<T extends CollectionRefTarget>(cols: T[], ref: string): T | null {
  const live = cols.filter((c) => c.deleted_at_ms === null);
  const want = ref.trim();
  if (!want) return null;
  const byId = live.find((c) => c.id === want);
  if (byId) return byId;
  const norm = (s: string) => s.trim().toLowerCase();
  const byIdMap = new Map(live.map((c) => [c.id, c]));
  const pathOf = (c: T): string => {
    const parts = [c.name];
    const seen = new Set([c.id]);
    let p = c.parent_id ? byIdMap.get(c.parent_id) : undefined;
    while (p && !seen.has(p.id)) {
      seen.add(p.id);
      parts.unshift(p.name);
      p = p.parent_id ? byIdMap.get(p.parent_id) : undefined;
    }
    return parts.map(norm).join('/');
  };
  const target = norm(want);
  const hits = target.includes('/') ? live.filter((c) => pathOf(c) === target.split('/').map(norm).join('/')) : live.filter((c) => norm(c.name) === target);
  return hits.length === 1 ? hits[0] : null;
}
