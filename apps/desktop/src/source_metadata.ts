// A reference can retain its original citation unit even without a readable file.
import type { DocRecord } from './bridge';

export function isChapterSource(doc?: Pick<DocRecord, 'doc_kind' | 'referenceUnit'>): boolean {
  return Boolean(doc?.doc_kind?.startsWith('epub') || doc?.doc_kind === 'vanilla' && doc.referenceUnit === 'chapter');
}
