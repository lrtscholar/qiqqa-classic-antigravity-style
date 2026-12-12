// A draft is one Office file. It must never enter the full-library restore
// path, including downloads from builds that used a one-entry suite bundle.
import { isLocalStoreLocked, readLocal, removeLocal, saveLocal } from './local_store';
import { isWorkbook } from './office_documents';
import { OFFICE_DRAFT_FORMAT, OFFICE_WRITERS, type OfficeWriter } from './office_store_lock';
import {
  buildStudioBundle, STUDIO_BUNDLE_FORMAT, validateStudioBundle,
  type StudioSuitesBundle,
} from './studio_vault_core';

export type OfficeDraft = { writer: OfficeWriter; bundle: StudioSuitesBundle };
export type DraftResult = { draft?: OfficeDraft; errors: string[] };

export function draftWriter(entries: Record<string, string> | undefined) {
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return;
  const keys = Object.keys(entries);
  if (keys.length === 1) return Object.values(OFFICE_WRITERS).find((w) => w.key === keys[0]);
}

function validFile(raw: string): boolean {
  try {
    return isWorkbook(JSON.parse(raw));
  } catch {
    return false;
  }
}

export async function parseOfficeDraft(value: unknown): Promise<DraftResult | undefined> {
  const data = value as Partial<StudioSuitesBundle> | null;
  const writer = draftWriter(data?.entries);
  const marked = data?.format === OFFICE_DRAFT_FORMAT;
  if (!marked && !(data?.format === STUDIO_BUNDLE_FORMAT && writer)) return;
  if (!writer || !data || data.version !== 1 || (marked && !data.sha256)) {
    return { errors: ['This Office draft needs exactly one supported file and its original checksum.'] };
  }
  const checked = await validateStudioBundle({ ...data, format: STUDIO_BUNDLE_FORMAT });
  if (!checked.bundle) return { errors: checked.errors };
  if (!validFile(checked.bundle.entries[writer.key])) {
    return { errors: [`Could not verify ${writer.subject} in this draft. No changes made.`] };
  }
  return { draft: { writer, bundle: { ...checked.bundle, format: OFFICE_DRAFT_FORMAT } }, errors: [] };
}

// A slash excludes these recovery copies from suite sync, replacement and
// backups. A browser keeps one previous file per destination.
const recoveryKey = (writer: OfficeWriter) => 'folio_office_previous/' + writer.name;

export function previousDraft(writer: OfficeWriter): string | null {
  return readLocal(recoveryKey(writer)) ?? null;
}

export function previousDraftFiles(): OfficeWriter[] {
  return Object.values(OFFICE_WRITERS).filter((writer) => !!previousDraft(writer));
}

export async function keepPreviousDraft(
  writer: OfficeWriter, raw: string,
): Promise<(() => void) | undefined> {
  const key = recoveryKey(writer);
  const bundle = await buildStudioBundle({ [writer.key]: raw });
  const next = JSON.stringify({ ...bundle, format: OFFICE_DRAFT_FORMAT });
  const old = previousDraft(writer);
  if (isLocalStoreLocked(key) || !saveLocal(key, next, 'the previous Office file') || previousDraft(writer) !== next) return;
  // A failed restore should not consume the researcher's last recovery copy.
  return () => {
    if (previousDraft(writer) !== next) return;
    if (old === null) removeLocal(key, 'the unused recovery copy');
    else saveLocal(key, old, 'the previous recovery copy');
  };
}
