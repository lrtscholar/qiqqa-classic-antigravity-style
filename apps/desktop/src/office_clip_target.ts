// Writer Pro paste destination for the Scholarly Clipboard Manager: appends formatted clips to the
// end of the manuscript body (Markdown with [@citekey] tokens, which Writer Pro renders and cites).

import type { DocRecord } from './bridge';
import { loadState, previousOfficeFile, saveState } from './office_state';

/** Keep both manuscripts byte-for-byte. Only complete the paragraph break between them. */
export function appendWriterMarkdown(body: string, markdown: string): string {
  if (!body || !markdown) return body + markdown;
  const before = /(?:\r?\n){2}$/.test(body) ? 2 : body.endsWith('\n') ? 1 : 0;
  const after = /^(?:\r?\n){2}/.test(markdown) ? 2 : /^\r?\n/.test(markdown) ? 1 : 0;
  const newline = body.includes('\r\n') || markdown.includes('\r\n') ? '\r\n' : '\n';
  return body + newline.repeat(Math.max(0, 2 - before - after)) + markdown;
}

export function appendToWriterProManuscript(docs: DocRecord[], markdown: string, libraryId: string): { title: string; words: number } {
  if (previousOfficeFile(libraryId)) throw new Error('Open Writer and choose the Office file for this library before appending.');
  const st = loadState(docs, libraryId);
  st.writer.bodyMarkdown = appendWriterMarkdown(st.writer.bodyMarkdown, markdown);
  st.activeSubSuite = 'writer';
  if (!saveState(st)) throw new Error('The Writer manuscript could not be saved.');
  const words = markdown.trim().split(/\s+/).filter(Boolean).length;
  return { title: st.writer.title, words };
}
