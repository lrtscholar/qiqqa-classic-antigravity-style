// Writer Pro paste destination for the Scholarly Clipboard Manager: appends formatted clips to the
// end of the manuscript body (Markdown with [@citekey] tokens, which Writer Pro renders and cites).

import type { DocRecord } from './bridge';
import { checkedPassages, passage, shiftPassages, type OfficePassage } from './office_citations';
import { createDefaultState, joinManuscript, officeLabFile } from './office_state';

export function appendToWriterProManuscript(docs: DocRecord[], markdown: string, passages?: OfficePassage[]) {
  return officeLabFile.change(() => createDefaultState(docs), (st) => {
    const writer = st.writer;
    const joined = joinManuscript(writer.bodyMarkdown, markdown);
    const origins = passages ?? (markdown.includes('@') ? [passage(markdown)] : undefined);
    if (origins) writer.passages = [
      ...checkedPassages(writer.bodyMarkdown, writer.passages),
      ...shiftPassages(checkedPassages(markdown, origins), joined.length - markdown.length),
    ];
    writer.bodyMarkdown = joined + (markdown.endsWith('\n') ? '' : '\n');
    st.activeSubSuite = 'writer';
    const words = markdown.trim().split(/\s+/).filter(Boolean).length;
    return { title: st.writer.title, words };
  });
}
