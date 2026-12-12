import type { NativeDocDetailPayload } from './bridge';
import type { DesktopStepResult } from './desktop_step';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';

type NativeHighlight = { id: string; library_id?: string };
const pending = new Map<string, Set<Promise<void>>>();
const scope = (libraryId: string, docId: string) => JSON.stringify([libraryId, docId]);

/** The database allocates its own ID. A Reader mark may already be erased when the write completes. */
export async function trackNativeHighlight(
  libraryId: string,
  docId: string,
  write: Promise<DesktopStepResult<NativeHighlight>>,
  getExtra: () => DocExtraUserMeta,
  save: () => void,
): Promise<void> {
  const key = scope(libraryId, docId);
  const writes = pending.get(key) ?? new Set<Promise<void>>();
  pending.set(key, writes);
  const recorded = write.then((result) => {
    if (!result.ok || !result.value?.id) return;
    const { id, library_id } = result.value;
    if (library_id !== undefined && library_id !== libraryId) return;
    const extra = getExtra();
    const mirrors = extra.nativeHighlightMirrors ??= [];
    if (mirrors.some((row) => row?.libraryId === libraryId && row.id === id)) return;
    mirrors.push({ libraryId, id });
    save();
  });
  writes.add(recorded);
  try {
    await recorded;
  } finally {
    writes.delete(recorded);
    if (!writes.size) pending.delete(key);
  }
}

/** Keep independent annotations intact, even when two rows quote exactly the same passage. */
export async function nativeMarginNotes(
  libraryId: string,
  docId: string,
  rows: NativeDocDetailPayload['annotations'],
  getExtra: () => DocExtraUserMeta,
) {
  // A detail read can observe the native row before the save response reaches this window.
  await Promise.all(pending.get(scope(libraryId, docId)) ?? []);
  const mirrors = new Set((getExtra().nativeHighlightMirrors ?? [])
    .filter((row) => row?.libraryId === libraryId).map((row) => row.id));
  const visible: string[] = [];
  const exportable: string[] = [];
  for (const [ann, anchor] of rows) {
    if (mirrors.has(ann.id) || ann.deleted_hlc != null || anchor.deleted_hlc != null) continue;
    if (ann.library_id !== undefined && ann.library_id !== libraryId) continue;
    if (anchor.library_id !== undefined && anchor.library_id !== libraryId) continue;
    if (anchor.target_id !== undefined && anchor.target_id !== docId) continue;
    const text = anchor.quote?.exact
      ? `"${anchor.quote.exact}"${ann.body_md ? ` — ${ann.body_md}` : ''}`
      : ann.body_md;
    if (!text) continue;
    visible.push(text);
    if (!ann.suppress_in_report) exportable.push(text);
  }
  return { visible, exportable };
}
