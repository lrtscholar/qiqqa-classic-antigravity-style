// Writer Pro paste destination for the Scholarly Clipboard Manager: appends formatted clips to the
// end of the manuscript body (Markdown with [@citekey] tokens, which Writer Pro renders and cites).

import type { DocRecord } from './bridge';
import { changeOfficeState, previousOfficeFile, writerSnapshot } from './office_state';
import { followUntrackedEdit } from './office_writer_track';
import { verifiedCaptures, type TextRange } from './writing_ranges';

/** Keep both manuscripts byte-for-byte. Only complete the paragraph break between them. */
export function appendWriterMarkdown(body: string, markdown: string): string {
  if (!body || !markdown) return body + markdown;
  const before = /(?:\r?\n){2}$/.test(body) ? 2 : body.endsWith('\n') ? 1 : 0;
  const after = /^(?:\r?\n){2}/.test(markdown) ? 2 : /^\r?\n/.test(markdown) ? 1 : 0;
  const newline = body.includes('\r\n') || markdown.includes('\r\n') ? '\r\n' : '\n';
  return body + newline.repeat(Math.max(0, 2 - before - after)) + markdown;
}

export async function appendToWriterProManuscript(
  docs: DocRecord[], markdown: string, libraryId: string,
  options: { expected?: ReturnType<typeof writerSnapshot>; isCurrent?: () => boolean; captures?: TextRange[] } = {},
): Promise<{ title: string; words: number }> {
  if (previousOfficeFile(libraryId)) throw new Error('Open Writer and choose the Office file for this library before appending.');
  let problem = 'Could not save the Writer manuscript. Your original text is still available.';
  const result = await changeOfficeState<{ title: string; words: number } | null>(docs, libraryId, (st) => {
    if (options.isCurrent && !options.isCurrent()) {
      problem = 'The library changed. Return to your project before appending.';
      return;
    }
    if (options.expected && JSON.stringify(writerSnapshot(st)) !== JSON.stringify(options.expected)) {
      problem = 'The manuscript changed. Cancel and open this dialog again to check the updated ending.';
      return;
    }
    const next = appendWriterMarkdown(st.writer.bodyMarkdown, markdown);
    followUntrackedEdit(st.writer.trackedChanges, st.writer.bodyMarkdown, next);
    if (options.captures?.length) {
      const at = next.length - markdown.length;
      st.writer.captured = [...verifiedCaptures(st.writer.bodyMarkdown, st.writer.captured),
        ...verifiedCaptures(markdown, options.captures).map((span) => ({ ...span, start: span.start + at }))];
    }
    st.writer.bodyMarkdown = next;
    st.activeSubSuite = 'writer';
    return { title: st.writer.title, words: markdown.trim().split(/\s+/).filter(Boolean).length };
  }, null);
  if (!result) throw new Error(problem);
  return result;
}
