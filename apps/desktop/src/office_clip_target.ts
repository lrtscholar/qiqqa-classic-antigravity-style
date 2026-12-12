// Writer Pro paste destination for the Scholarly Clipboard Manager: appends formatted clips to the
// end of the manuscript body (Markdown with [@citekey] tokens, which Writer Pro renders and cites).

import type { DocRecord } from './bridge';
import { createDefaultState, joinManuscript, officeLabFile } from './office_state';

export function appendToWriterProManuscript(docs: DocRecord[], markdown: string) {
  return officeLabFile.change(() => createDefaultState(docs), (st) => {
    st.writer.bodyMarkdown = joinManuscript(st.writer.bodyMarkdown, markdown) + (markdown.endsWith('\n') ? '' : '\n');
    st.activeSubSuite = 'writer';
    const words = markdown.trim().split(/\s+/).filter(Boolean).length;
    return { title: st.writer.title, words };
  });
}
