// A clipboard value can outlive its queue, its clips and the originating
// window. Keep only salted fingerprints on this device, outside the Vault.
import { formatClips, MAX_CLIPS, PASTE_FORMATS, queueCurrent, type Clip, type ClipStackState, type PasteFormatId } from './clip_stack_core';
import type { StackOutput } from './clip_stack_output';
import { stableHash } from './import_merge_core';
import { withRestoreRevisions } from './local_revision_lock';
import { isLocalStoreLocked, localKeysWithPrefix, readLocal, removeLocal, saveLocalJson } from './local_store';
import { newId } from './new_id';

export const OUTPUT_PREFIX = 'folio_clip_output/';
const subject = 'the clipboard source check';
// Older profiles can contain ten native events awaiting confirmation.
// Cap new events separately from the evidence a successful button copy
// must carry, including simultaneous reservations from other windows.
const MAX_NATIVE_EVENTS = 10;
const lines = (s: string) => s.replace(/\r\n?/g, '\n');
const digest = (revision: string, text: string) => stableHash([revision, lines(text)]);
const valid = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{16}$/.test(v);

/** Keep the clipboard prompt outside the Stack writer. All asynchronous
 * writers share the same gate, including peers without Web Locks. */
export async function withOutputWriter<T>(run: () => Promise<T>): Promise<T> {
  const gated = () => withRestoreRevisions([{ name: 'folio-stack-output', before: undefined, after: undefined }], run);
  return navigator.locks?.request ? await navigator.locks.request('folio-queue-copy', gated) : gated();
}

interface Receipt {
  revision: string;
  digest: string;
  status: 'pending' | 'event' | 'confirmed' | 'legacy';
  format: PasteFormatId;
  sources: string[];
  alternatives?: { revision: string; digest: string }[];
}

function source(revision: string, clip: Clip) {
  return stableHash([revision, { ...clip, pinned: undefined, recaptures: undefined, tags: undefined, imageDataUrl: undefined }]);
}

/** A failed read is different from an empty device. Never use a partial
 * result to authorize a citation, advance the queue or retire protection. */
function receipts(): Receipt[] | undefined {
  let failed = false;
  const keys = localKeysWithPrefix(OUTPUT_PREFIX, () => { failed = true; });
  if (failed) return;
  const result: Receipt[] = [];
  for (const key of keys) {
    const raw = readLocal(key, undefined, subject);
    if (isLocalStoreLocked(key) || raw === null) return;
    try {
      const r: Receipt = JSON.parse(raw);
      if (!/^(queue|copy)-[a-f0-9-]{32,36}$/.test(r.revision) || key !== OUTPUT_PREFIX + r.revision ||
          !valid(r.digest) || !PASTE_FORMATS.some((f) => f.id === r.format) ||
          !['pending', 'event', 'confirmed', 'legacy'].includes(r.status) ||
          !Array.isArray(r.sources) || r.sources.length > MAX_CLIPS || !r.sources.every(valid) ||
          (r.alternatives !== undefined && (!Array.isArray(r.alternatives) ||
            r.alternatives.length > MAX_CLIPS || !r.alternatives.every((v) =>
              /^(queue|copy)-[a-f0-9-]{32,36}$/.test(v.revision) && valid(v.digest))))) return;
      result.push(r);
    } catch { return; }
  }
  return result;
}

/** Migrate queues created before independent output checks. Do this before
 * the last shared evidence could disappear on Stop, Finish, edit or delete. */
export function protectOlderQueue(before: ClipStackState): boolean {
  if (!before.queue) return true;
  const prior = receipts();
  if (!prior || prior.length) return !!prior;
  const head = queueCurrent(before);
  const old = before.queue.receipt;
  const guards = old ? [old, ...(old.prior ? [old.prior] : [])] : head ? PASTE_FORMATS.map(({ id }) => {
    const revision = newId('copy');
    return { revision, digest: digest(revision, formatClips([head], id, before.separator)) };
  }) : [];
  if (!guards.length) return false;
  // One verified save. A failed migration cannot leave half a prior pair.
  const [{ revision, digest: value }, ...alternatives] = guards;
  return saveLocalJson(OUTPUT_PREFIX + revision, {
    revision, digest: value, status: 'legacy', sources: [], format: 'plain',
    alternatives: alternatives.map(({ revision, digest }) => ({ revision, digest })),
  } satisfies Receipt, subject);
}

/** Async writes serialize through the output lock. A native copy event has
 * to set its data synchronously. Give each operation a unique reservation so
 * neither can erase the other's evidence while permission is outstanding.
 * Retire only the values already settled BEFORE this replacement started. */
export function reserveOutput(output: StackOutput, event = false) {
  const previous = receipts();
  // A partial preview selection deliberately has no owner. Its digest can
  // veto a link in another window but never authorize one.
  const literal = event && !output.queue && output.format === 'plain';
  if (!previous || !output.text || (!output.clips.length && !literal) || output.clips.length > MAX_CLIPS) return;
  const revision = output.queue?.receipt?.revision ?? newId('copy');
  const key = OUTPUT_PREFIX + revision;
  const events = previous.filter((r) => r.status === 'event');
  if (events.length > MAX_CLIPS || (event && events.length >= MAX_NATIVE_EVENTS)) return;
  const receipt: Receipt = {
    revision, digest: digest(revision, output.text), format: output.format,
    sources: output.clips.map((clip) => source(revision, clip)), status: event ? 'event' : 'pending',
    // A native event can race the writer or fail to save its acknowledgement.
    // Carry just its digest through this replacement, without trusting its source.
    ...(events.length && { alternatives: events.map(({ revision, digest }) => ({ revision, digest })) }),
  };
  if (previous.some((r) => r.revision === revision) || !saveLocalJson(key, receipt, subject)) return;
  return {
    reject: () => removeLocal(key, subject),
    confirm() {
      if (!saveLocalJson(key, { ...receipt, status: 'confirmed' }, subject)) return false;
      let ok = true;
      for (const r of previous) {
        // A previous async reservation under the same lock is stranded
        // (interrupted window or failed confirmation). A new write replaces it.
        if (event && r.status === 'pending') continue;
        if (!removeLocal(OUTPUT_PREFIX + r.revision, subject)) ok = false;
      }
      return ok;
    },
  };
}

/** Only one settled output may grant an automatic step. Check this again
 * under the Stack writer in case a peer copied during the paste event. */
export function deviceQueueMatches(state: ClipStackState): boolean {
  const r = state.queue?.receipt;
  if (!r) return false;
  const shared = receipts();
  if (!shared) return false;
  if (!shared.length) return true; // Existing queued copies from earlier versions.
  return shared.length === 1 && shared[0].status === 'confirmed' &&
    shared[0].revision === r.revision && shared[0].digest === r.digest;
}

/** Fingerprints can veto a link. Reconstruct the exact visible text from
 * the saved clips before accepting one, including after a manual selection. */
export function devicePaste(text: string, state: ClipStackState) {
  const shared = receipts();
  if (!shared) return 'unverified';
  if (!shared.length) return;
  if (shared.some((entry) => entry.alternatives?.some((v) => digest(v.revision, text) === v.digest))) return 'unverified';
  const r = shared.find((entry) => digest(entry.revision, text) === entry.digest);
  if (!r) return 'different';
  if (shared.length !== 1 || r.status !== 'confirmed' || !r.sources.length) return 'unverified';
  const bySource = new Map<string, Clip | undefined>();
  for (const clip of state.clips) {
    const id = source(r.revision, clip);
    bySource.set(id, bySource.has(id) ? undefined : clip);
  }
  const clips: Clip[] = [];
  for (const id of r.sources) {
    const clip = bySource.get(id);
    if (!clip) return 'unverified';
    clips.push(clip);
  }
  if (lines(formatClips(clips, r.format, state.separator)) !== lines(text)) return 'unverified';
  return { clips, format: r.format, revision: r.revision };
}
