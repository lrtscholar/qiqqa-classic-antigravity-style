// Auto-export (Better BibTeX "keep updated"): pure model, validation and change detection.
// The desktop runner (auto_export.ts) writes the files; nothing here touches the disk.

import type { ExportFormatId } from './csl_style_core';
import { EXPORT_FORMATS } from './csl_style_core';

export type AutoExportScope =
  | { kind: 'library' }
  | { kind: 'smart'; id: string; name: string }
  | { kind: 'tag'; tag: string };

export interface AutoExport {
  id: string;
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
  return `Tag “${s.tag}”`;
}

function parseScope(v: unknown): AutoExportScope | null {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  if (!o) return null;
  if (o.kind === 'library') return { kind: 'library' };
  if (o.kind === 'smart' && typeof o.id === 'string' && o.id) return { kind: 'smart', id: o.id, name: typeof o.name === 'string' ? o.name : o.id };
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
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    out.push({
      id: o.id,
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

/** Whether an export must be written: forced runs always, otherwise only when the text changed. */
export function needsWrite(ae: AutoExport, text: string, force: boolean): boolean {
  return force || ae.lastHash !== textHash(text) || ae.lastError !== null;
}

/** The exports a library change should re-run. */
export function exportsForChange(list: AutoExport[]): AutoExport[] {
  return list.filter((a) => a.trigger === 'change');
}

/** Records the outcome of a run. */
export function withRunResult(ae: AutoExport, res: { ok: true; text: string; count: number; at: number } | { ok: false; error: string; at: number }): AutoExport {
  if (res.ok) return { ...ae, lastExportAt: res.at, lastHash: textHash(res.text), lastError: null, lastCount: res.count };
  return { ...ae, lastError: res.error, lastExportAt: res.at };
}

/** A default file name for a new export. */
export function suggestedExportFileName(scope: AutoExportScope, format: ExportFormatId): string {
  const base = scope.kind === 'library' ? 'library' : scope.kind === 'smart' ? scope.name : scope.tag;
  const slug = base.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'export';
  return `${slug}.${EXT_BY_FORMAT[format][0]}`;
}
