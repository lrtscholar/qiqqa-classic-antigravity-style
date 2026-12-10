// Auto-export runner (desktop): keeps .bib / CSL-JSON / RIS files up to date when the library
// changes (debounced) or on demand. The list is device-local because it holds file paths.

import { invokeDesktopOrThrow, isTauriRuntime } from './bridge';
import { describeDesktopError } from './desktop_step';
import { loadLocalJson, saveLocalJson } from './local_store';
import {
  AUTO_EXPORT_DEBOUNCE_MS,
  autoExportPathProblem,
  describeAutoExportScope,
  exportsForChange,
  needsWrite,
  parseAutoExports,
  withRunResult,
  type AutoExport,
  type AutoExportScope,
} from './auto_export_core';
import { exportDocs, type DocWithExtra } from './csl_items_core';

export const AUTO_EXPORTS_KEY = 'folio_auto_exports_v1';

export function loadAutoExports(): AutoExport[] {
  return loadLocalJson(AUTO_EXPORTS_KEY, 'auto-export list', (v) => (Array.isArray(v) ? parseAutoExports(v) : null), () => []);
}

export function saveAutoExports(list: AutoExport[]): boolean {
  return saveLocalJson(AUTO_EXPORTS_KEY, list, 'the auto-export list');
}

type ScopeSource = (scope: AutoExportScope) => DocWithExtra[] | null;
let source: ScopeSource | null = null;
let reporter: (msg: string) => void = () => undefined;
const listeners = new Set<() => void>();

/** The shell provides the records for a scope (null when the scope no longer exists). */
export function setAutoExportSource(fn: ScopeSource, report: (msg: string) => void): void {
  source = fn;
  reporter = report;
}

/** Called after every run so the settings list can refresh. */
export function onAutoExportsChanged(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function update(next: AutoExport): void {
  saveAutoExports(loadAutoExports().map((a) => (a.id === next.id ? next : a)));
  for (const cb of listeners) cb();
}

/** Runs one export. `force` writes even when nothing changed. Returns the updated entry. */
export async function runAutoExport(ae: AutoExport, force: boolean): Promise<AutoExport> {
  const at = Date.now();
  if (!isTauriRuntime()) return ae;
  const problem = autoExportPathProblem(ae.path, ae.format);
  const items = source?.(ae.scope) ?? null;
  let next: AutoExport;
  if (problem) next = withRunResult(ae, { ok: false, error: problem, at });
  else if (!items) next = withRunResult(ae, { ok: false, error: `${describeAutoExportScope(ae.scope)} no longer exists`, at });
  else {
    const text = exportDocs(items, ae.format);
    if (!needsWrite(ae, text, force)) return ae;
    try {
      await invokeDesktopOrThrow<number>('write_text_file', { outputPath: ae.path, content: text });
      next = withRunResult(ae, { ok: true, text, count: items.length, at });
    } catch (e) {
      next = withRunResult(ae, { ok: false, error: describeDesktopError(e), at });
    }
  }
  if (next.lastError && next.lastError !== ae.lastError) reporter(`Auto-export to ${ae.path} failed: ${next.lastError}`);
  update(next);
  return next;
}

let timer: number | null = null;

/** Debounced: re-runs every on-change export a few seconds after the last library change. */
export function scheduleAutoExportsOnChange(): void {
  if (!isTauriRuntime() || typeof window === 'undefined') return;
  if (exportsForChange(loadAutoExports()).length === 0) return;
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = null;
    void (async () => {
      for (const ae of exportsForChange(loadAutoExports())) await runAutoExport(ae, false);
    })();
  }, AUTO_EXPORT_DEBOUNCE_MS);
}
