// Writer Pro paste destination for the Scholarly Clipboard Manager: appends formatted clips to the
// end of the manuscript body (Markdown with [@citekey] tokens, which Writer Pro renders and cites).

import type { DocRecord } from './bridge';
import { changeOfficeState, previousOfficeFile, writerSnapshot } from './office_state';
import { followUntrackedEdit } from './office_writer_track';
import { bindWriter, citationScope, matchesBinding } from './writing_bindings';
import { writingLiterals } from './writing_citations';
import { overlaps, replaceWriterBody, type CitationBinding, type TextRange } from './writing_ranges';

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
  options: { expected?: ReturnType<typeof writerSnapshot>; isCurrent?: () => boolean; captures?: TextRange[];
    bindings?: CitationBinding[]; verify?: (commit: () => boolean) => Promise<boolean> } = {},
): Promise<{ title: string; words: number }> {
  if (previousOfficeFile(libraryId)) throw new Error('Open Writer and choose the Office file for this library before appending.');
  let problem = 'Could not save the Writer manuscript. Your original text is still available.';
  if (options.verify) problem = 'The project or its sources changed. Cancel and reopen Writing to confirm the latest draft.';
  const result = await changeOfficeState<{ title: string; words: number } | null>(docs, libraryId, (st) => {
    if (options.isCurrent && !options.isCurrent()) {
      problem = 'The library changed. Return to your project before appending.';
      return;
    }
    if (options.expected && JSON.stringify(writerSnapshot(st)) !== JSON.stringify(options.expected)) {
      problem = 'The manuscript changed. Cancel and open this dialog again to check the updated ending.';
      return;
    }
    const scope = citationScope(docs, libraryId);
    const quotes = writingLiterals(markdown, options.captures);
    if (options.bindings?.some((b) => b.docId && !overlaps(quotes, b.start, b.start + b.text.length) &&
        !matchesBinding(b, b.text.slice(1), scope.resolve(b.text.slice(1)), libraryId))) {
      problem = 'A citation changed papers. Check the project keys and confirm the draft again.';
      return;
    }
    problem = 'Could not save the Writer manuscript. Your original text is still available.';
    const prior = st.writer.bodyMarkdown;
    const next = appendWriterMarkdown(prior, markdown);
    const padding = next.length - markdown.length - prior.length;
    const edit = { start: prior.length, end: prior.length, replacement: next.slice(prior.length) };
    followUntrackedEdit(st.writer.trackedChanges, prior, next, edit);
    replaceWriterBody(st.writer, next, undefined, {
      edit, captured: (options.captures ?? []).map((b) => ({ ...b, start: b.start + padding })),
      bindings: options.bindings?.map((b) => ({ ...b, start: b.start + padding })),
    });
    bindWriter(st.writer, scope);
    st.activeSubSuite = 'writer';
    return { title: st.writer.title, words: markdown.trim().split(/\s+/).filter(Boolean).length };
  }, null, options.verify);
  if (!result) throw new Error(problem);
  return result;
}
