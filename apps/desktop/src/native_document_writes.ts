import type { DocRecord } from './bridge';

export const readingWriteFields = ['reading_stage', 'rating', 'is_favourite'] as const;
export const bibliographyWriteFields = ['title', 'authors_display', 'year', 'venue', 'doi', 'citekey', 'abstract_text'] as const;
export const itemWriteFields = ['csl', 'modified_at_ms'] as const;

const writeFields = [...readingWriteFields, ...bibliographyWriteFields, ...itemWriteFields];
type WriteField = typeof writeFields[number];
type Fields = Pick<DocRecord, WriteField>;
type KnownDocument = { fields: Fields; tags: Set<string> };

interface DocumentWrite {
  values: Fields;
  changed: Set<WriteField>;
  confirmed: Set<WriteField>;
  confirmedValues: Fields;
  addTags: string[];
  removeTags: string[];
  tagsConfirmed: boolean;
  settled: boolean;
}

type WriteOptions = { fields: readonly WriteField[]; addTags?: string[]; removeTags?: string[] };
type WriteStep = {
  values(): Fields;
  changed(field: WriteField): boolean;
  confirm(fields: readonly WriteField[], tags?: boolean, native?: DocRecord): boolean;
};
export type CatalogWrites = Map<string, DocumentWrite[]>;
type CatalogWriteOwnership = { fields: ReadonlySet<keyof DocRecord>; tags: ReadonlySet<string> };

const known = new WeakMap<DocRecord, KnownDocument>();
const pending: CatalogWrites = new Map();
const reads = new Set<CatalogWrites>();
const tails = new Map<string, Promise<void>>();
const rawBibtexEdits = new WeakSet<DocRecord>();
const noOwnership: CatalogWriteOwnership = { fields: new Set(), tags: new Set() };

function fieldsOf(doc: DocRecord): Fields {
  return {
    reading_stage: doc.reading_stage, rating: doc.rating, is_favourite: doc.is_favourite,
    title: doc.title, authors_display: doc.authors_display, year: doc.year, venue: doc.venue,
    doi: doc.doi, citekey: doc.citekey, abstract_text: doc.abstract_text,
    csl: doc.csl, modified_at_ms: doc.modified_at_ms,
  };
}

function copyField<K extends WriteField>(to: Fields, from: Fields, key: K): void {
  to[key] = from[key];
}

export function rememberNativeDocument(doc: DocRecord): void {
  known.set(doc, { fields: fieldsOf(doc), tags: new Set(doc.tags) });
}

export function markRawBibtexEdit(doc: DocRecord): void {
  rawBibtexEdits.add(doc);
}

export function takeRawBibtexEdit(doc: DocRecord): boolean {
  return rawBibtexEdits.delete(doc);
}

function restoreRejectedEdit(doc: DocRecord, edit: DocumentWrite, newer: DocumentWrite[]): void {
  const saved = known.get(doc);
  if (!saved) return;
  for (const key of edit.changed) {
    if (!edit.confirmed.has(key) && doc[key] === edit.values[key] && !newer.some((next) => next.changed.has(key))) {
      copyField(doc, saved.fields, key);
    }
  }
  if (edit.tagsConfirmed) return;
  for (const [edits, added] of [[edit.addTags, true], [edit.removeTags, false]] as const) {
    for (const tag of edits) {
      if (doc.tags.includes(tag) !== added || newer.some((next) => next.addTags.includes(tag) || next.removeTags.includes(tag))) continue;
      if (!saved.tags.has(tag)) doc.tags = doc.tags.filter((t) => t !== tag);
      else if (!added) doc.tags = [...doc.tags, tag];
    }
  }
}

/** A read owns its overlapping writes until it settles, even after those writes leave the queue. */
export async function withNativeCatalogRead<T>(run: (writes: CatalogWrites) => Promise<T>): Promise<T> {
  const writes = new Map([...pending].map(([id, entries]) => [id, [...entries]]));
  reads.add(writes);
  try {
    return await run(writes);
  } finally {
    reads.delete(writes);
  }
}

/** Shares intent with overlapping catalog reads and orders native writes to the same document. */
export function writeNativeDocument<T>(doc: DocRecord, options: WriteOptions, run: (step: WriteStep) => Promise<T>): Promise<T> {
  const values = fieldsOf(doc);
  const previous = pending.get(doc.id) ?? [];
  const lastKnown = known.get(doc);
  const expected = { ...(lastKnown?.fields ?? values) };
  for (const edit of previous) {
    for (const key of edit.changed) copyField(expected, edit.confirmed.has(key) ? edit.confirmedValues : edit.values, key);
  }
  const edit: DocumentWrite = {
    values,
    changed: new Set(options.fields.filter((key) => !lastKnown || expected[key] !== values[key])),
    confirmed: new Set(),
    confirmedValues: { ...values },
    addTags: [...options.addTags ?? []],
    removeTags: [...options.removeTags ?? []],
    tagsConfirmed: false,
    settled: false,
  };
  pending.set(doc.id, [...previous, edit]);
  for (const read of reads) read.set(doc.id, [...read.get(doc.id) ?? [], edit]);

  const result = (tails.get(doc.id) ?? Promise.resolve()).then(() => run({
    values: () => {
      const current = { ...(known.get(doc)?.fields ?? values) };
      for (const key of edit.changed) copyField(current, edit.confirmed.has(key) ? edit.confirmedValues : values, key);
      return current;
    },
    changed: (key) => edit.changed.has(key) && !edit.confirmed.has(key),
    confirm: (fields, tags = false, native) => {
      const before = known.get(doc);
      const current = native ? fieldsOf(native) : { ...(before?.fields ?? values) };
      const queue = pending.get(doc.id) ?? [];
      const newer = queue.slice(queue.indexOf(edit) + 1);
      let visibleChanged = false;
      const reflect = (key: WriteField) => {
        if (doc[key] === current[key]) return;
        const sameCsl = key === 'csl' && JSON.stringify(doc.csl) === JSON.stringify(current.csl);
        copyField(doc, current, key);
        if (key === 'abstract_text' && native) doc.excerpt_html = native.excerpt_html;
        if (key !== 'modified_at_ms' && !sameCsl) visibleChanged = true;
      };
      if (native && before) {
        for (const key of writeFields) {
          if (doc[key] === before.fields[key] && !queue.some((entry) => entry.changed.has(key))) reflect(key);
        }
      }
      for (const key of fields) {
        if (!edit.changed.has(key)) continue;
        if (!native) copyField(current, values, key);
        copyField(edit.confirmedValues, current, key);
        edit.confirmed.add(key);
        if (native && doc[key] === values[key] && !newer.some((entry) => entry.changed.has(key))) reflect(key);
      }
      const confirmedTags = new Set(before?.tags ?? doc.tags);
      if (tags) {
        for (const tag of edit.addTags) confirmedTags.add(tag);
        for (const tag of edit.removeTags) confirmedTags.delete(tag);
      }
      known.set(doc, { fields: current, tags: confirmedTags });
      if (tags) edit.tagsConfirmed = true;
      return visibleChanged;
    },
  })).finally(() => {
    edit.settled = true;
    const remaining = (pending.get(doc.id) ?? []).filter((entry) => entry !== edit);
    restoreRejectedEdit(doc, edit, remaining);
    if (remaining.length) pending.set(doc.id, remaining);
    else pending.delete(doc.id);
    if (tails.get(doc.id) === tail) tails.delete(doc.id);
  });
  const tail = result.then(() => undefined, () => undefined);
  tails.set(doc.id, tail);
  return result;
}

/** Applies the write intent and retains the raw native values for later saves of unrelated fields. */
export function reconcileNativeDocumentWrites(fresh: DocRecord, live: DocRecord | undefined, writes: CatalogWrites): CatalogWriteOwnership {
  const latest = known.get(fresh) ?? { fields: fieldsOf(fresh), tags: new Set(fresh.tags) };
  const entries = writes.get(fresh.id);
  if (!entries?.length) {
    known.set(live ?? fresh, latest);
    return noOwnership;
  }
  const confirmed = { ...latest.fields };
  const confirmedTags = new Set(latest.tags);
  const ownedFields = new Set<keyof DocRecord>();
  const ownedTags = new Set<string>();
  // Intent for a newer edit replaces older intent to the same field.
  const protectedFields = new Map<WriteField, DocumentWrite>();
  for (const edit of entries) {
    for (const key of edit.changed) {
      ownedFields.add(key);
      if (edit.confirmed.has(key)) copyField(confirmed, edit.confirmedValues, key);
      if (!edit.settled || edit.confirmed.has(key)) protectedFields.set(key, edit);
    }
    for (const tag of edit.removeTags) {
      ownedTags.add(tag);
      if (edit.tagsConfirmed) confirmedTags.delete(tag);
    }
    for (const tag of edit.addTags) {
      ownedTags.add(tag);
      if (edit.tagsConfirmed) confirmedTags.add(tag);
    }
    if (!edit.settled || edit.tagsConfirmed) {
      for (const tag of edit.removeTags) {
        if (!live?.tags.includes(tag)) fresh.tags = fresh.tags.filter((entry) => entry !== tag);
      }
      for (const tag of edit.addTags) {
        if ((!live || live.tags.includes(tag)) && !fresh.tags.includes(tag)) fresh.tags.push(tag);
      }
    }
  }
  known.set(live ?? fresh, { fields: confirmed, tags: confirmedTags });
  for (const [key, edit] of protectedFields) {
    const values = edit.confirmed.has(key) ? edit.confirmedValues : edit.values;
    if (!live || live[key] === edit.values[key] || live[key] === values[key]) copyField(fresh, values, key);
  }
  return { fields: ownedFields, tags: ownedTags };
}
