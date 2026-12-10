import type { DocRecord } from './bridge';

export const readingWriteFields = ['reading_stage', 'rating', 'is_favourite'] as const;
export const bibliographyWriteFields = ['title', 'authors_display', 'year', 'venue', 'doi', 'citekey', 'abstract_text'] as const;
export const itemWriteFields = ['csl', 'modified_at_ms'] as const;

const writeFields = [...readingWriteFields, ...bibliographyWriteFields, ...itemWriteFields];
type WriteField = typeof writeFields[number];
type Fields = Pick<DocRecord, WriteField>;

interface DocumentWrite {
  values: Fields;
  changed: Set<WriteField>;
  confirmed: Set<WriteField>;
  addTags: string[];
  removeTags: string[];
  tagsConfirmed: boolean;
  settled: boolean;
}

type WriteOptions = { fields: readonly WriteField[]; addTags?: string[]; removeTags?: string[] };
type WriteStep = {
  values(): Fields;
  confirm(fields: readonly WriteField[], tags?: boolean): void;
};
export type CatalogWrites = Map<string, DocumentWrite[]>;

const known = new WeakMap<DocRecord, Fields>();
const pending: CatalogWrites = new Map();
const reads = new Set<CatalogWrites>();
const tails = new Map<string, Promise<void>>();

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
  known.set(doc, fieldsOf(doc));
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
  const expected = { ...lastKnown ?? values };
  for (const edit of previous) {
    for (const key of edit.changed) copyField(expected, edit.values, key);
  }
  const edit: DocumentWrite = {
    values,
    changed: new Set(options.fields.filter((key) => !lastKnown || expected[key] !== values[key])),
    confirmed: new Set(),
    addTags: [...options.addTags ?? []],
    removeTags: [...options.removeTags ?? []],
    tagsConfirmed: false,
    settled: false,
  };
  pending.set(doc.id, [...previous, edit]);
  for (const read of reads) read.set(doc.id, [...read.get(doc.id) ?? [], edit]);

  const result = (tails.get(doc.id) ?? Promise.resolve()).then(() => run({
    values: () => {
      const current = { ...known.get(doc) ?? values };
      for (const key of edit.changed) copyField(current, values, key);
      return current;
    },
    confirm: (fields, tags = false) => {
      const current = { ...known.get(doc) ?? values };
      for (const key of fields) {
        if (!edit.changed.has(key)) continue;
        copyField(current, values, key);
        edit.confirmed.add(key);
      }
      known.set(doc, current);
      if (tags) edit.tagsConfirmed = true;
    },
  })).finally(() => {
    edit.settled = true;
    const remaining = (pending.get(doc.id) ?? []).filter((entry) => entry !== edit);
    if (remaining.length) pending.set(doc.id, remaining);
    else pending.delete(doc.id);
    if (tails.get(doc.id) === tail) tails.delete(doc.id);
  });
  const tail = result.then(() => undefined, () => undefined);
  tails.set(doc.id, tail);
  return result;
}

/** Applies the write intent and retains the raw native values for later saves of unrelated fields. */
export function reconcileNativeDocumentWrites(fresh: DocRecord, live: DocRecord | undefined, writes: CatalogWrites): void {
  const confirmed = fieldsOf(fresh);
  const entries = writes.get(fresh.id) ?? [];
  // Intent for a newer edit replaces older intent to the same field.
  const protectedFields = new Map<WriteField, DocumentWrite>();
  for (const edit of entries) {
    for (const key of edit.changed) {
      if (edit.confirmed.has(key)) copyField(confirmed, edit.values, key);
      if (!edit.settled || edit.confirmed.has(key)) protectedFields.set(key, edit);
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
  known.set(live ?? fresh, confirmed);
  for (const [key, edit] of protectedFields) {
    if (!live || live[key] === edit.values[key]) copyField(fresh, edit.values, key);
  }
}
