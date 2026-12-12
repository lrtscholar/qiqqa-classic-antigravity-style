// A draft is one Office file. It must never enter the full-library restore
// path, including downloads from builds that used a one-entry suite bundle.
import { asRecord, readLocal, removeLocal, saveLocal } from './local_store';
import { isWordDocument, isWorkbook } from './office_documents';
import { OFFICE_WRITERS, type OfficeWriter } from './office_store_lock';
import {
  buildStudioBundle, OFFICE_DRAFT_FORMAT, STUDIO_BUNDLE_FORMAT, validateStudioBundle,
  type StudioSuitesBundle,
} from './studio_vault_core';

export type OfficeDraft = { writer: OfficeWriter; bundle: StudioSuitesBundle };
export type DraftResult = { draft?: OfficeDraft; errors: string[] };

export function draftWriter(entries: Record<string, string> | undefined) {
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return;
  const keys = Object.keys(entries);
  if (keys.length === 1) return Object.values(OFFICE_WRITERS).find((w) => w.key === keys[0]);
}

function validFile(writer: OfficeWriter, raw: string): boolean {
  try {
    const data = JSON.parse(raw);
    if (writer === OFFICE_WRITERS.word) return isWordDocument(data);
    if (writer === OFFICE_WRITERS.workbook) return isWorkbook(data);
    return data?.version === 1 && typeof data.writer?.bodyMarkdown === 'string'
      && !!asRecord(data.calc?.cells) && Array.isArray(data.slides?.slides) && !!asRecord(data.prismaStats);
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
  if (!validFile(writer, checked.bundle.entries[writer.key])) {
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
  if (!saveLocal(key, next, 'the previous Office file')) return;
  // A failed restore should not consume the researcher's last recovery copy.
  return () => {
    if (previousDraft(writer) !== next) return;
    if (old === null) removeLocal(key, 'the unused recovery copy');
    else saveLocal(key, old, 'the previous recovery copy');
  };
}

export const labFiles = [
  ['writer', 'Writer manuscript'], ['calc', 'Calc workbook'],
  ['slides', 'Slides'], ['prismaStats', 'PRISMA and analysis'],
] as const;

export function draftSection(draft: OfficeDraft, saved?: string): string | undefined {
  if (draft.writer !== OFFICE_WRITERS.lab || saved === undefined) return;
  const source = JSON.parse(draft.bundle.entries[draft.writer.key]);
  const active = source.activeSubSuite === 'prisma_stats' ? 'prismaStats' : source.activeSubSuite;
  return labFiles.find(([key]) => key === active)?.[0] ?? 'writer';
}

export function draftEntries(draft: OfficeDraft, current?: string, section?: string): Record<string, string> | null {
  const { writer, bundle } = draft;
  if (writer !== OFFICE_WRITERS.lab || current === undefined || section === 'all') return bundle.entries;
  if (!section || !labFiles.some(([key]) => key === section)) return null;
  try {
    const saved = JSON.parse(current);
    const file = JSON.parse(bundle.entries[writer.key]);
    if (!asRecord(saved) || typeof saved.writer?.bodyMarkdown !== 'string' || (saved.version !== undefined && saved.version !== 1)) return null;
    saved[section] = file[section];
    saved.activeSubSuite = section === 'prismaStats' ? 'prisma_stats' : section;
    // A sample restored into a real file must retain its sample label.
    if (file.sampleContent) saved.sampleContent = true;
    return { [writer.key]: JSON.stringify(saved) };
  } catch { return null; }
}
