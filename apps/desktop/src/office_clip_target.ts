// Writer Pro paste destination for the Scholarly Clipboard Manager: appends formatted clips to the
// end of the manuscript body (Markdown with [@citekey] tokens, which Writer Pro renders and cites).

import type { DocRecord } from './bridge';
import { loadState, saveState } from './office_state';

export function appendToWriterProManuscript(docs: DocRecord[], markdown: string): { title: string; words: number } {
  const st = loadState(docs);
  const body = st.writer.bodyMarkdown.replace(/\s+$/, '');
  st.writer.bodyMarkdown = body ? `${body}\n\n${markdown.trim()}\n` : `${markdown.trim()}\n`;
  st.activeSubSuite = 'writer';
  if (!saveState(st)) throw new Error('The Writer manuscript could not be saved.');
  const words = markdown.trim().split(/\s+/).filter(Boolean).length;
  return { title: st.writer.title, words };
}
