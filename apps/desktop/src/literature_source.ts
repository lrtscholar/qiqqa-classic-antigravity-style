// Generated text is recorded separately from the author's Markdown. No editable
// heading or occurrence of a citation token can grant permission to overwrite it.
import type { VaultNote } from './knowledge_types';
import { moveCaptures, verifiedCaptures, type TextRange } from './writing_ranges';
import { noteSourceUrl } from './reader_clip_events';

/** Treat user-entered and imported material as literal text. Link destinations
 * are made by Folio from source identities, never taken from note content. */
export function literalNoteText(text: string): string {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .split(/\r\n?|\n/g).map((line) => line.trim()
      .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      .replace(/([\\`*_{}\[\]()#!|~$^@])/g, '\\$1')
      .replace(/={2,}/g, (run) => '\\='.repeat(run.length))
      .replace(/^([+=-])/, '\\$1').replace(/^(\d+)\./, '$1\\.')).join('  \n');
}

// Titles and passages can contain example links. Only the source links
// generated independently by Folio should navigate from a captured text.
export function literatureText(text: string): string {
  // Escape each opening delimiter. A single backslash before a run of
  // three brackets still leaves a wiki link. Preserve literal "&lt;" too.
  return text.replace(/\\|\[{2,}|\({2,}|&(?=(?:lt|gt|amp);)|\[(?=(?:\\.|[^\]\\\n])*\]\(folio:\/\/doc\/)/g,
    (sequence) => sequence.replace(/./g, '\\$&'));
}

/** A wiki alias displays the key the author copied. Its target remains the
 * original library and document, even after another paper takes that key. */
export function attribution(docId: string, libraryId: string, key: string) {
  return `[[@${noteSourceUrl(docId, undefined, libraryId)}|@${key}]]`;
}

export function capturedNoteMarkdown(markdown: string, captured?: TextRange[],
  paper?: { docId: string; libraryId: string; citekey: string }, emitted?: TextRange[]) {
  if (!captured) return literatureText(markdown);
  const generated = (text: string) => paper && text === `[[@${paper.citekey}]]`
    ? attribution(paper.docId, paper.libraryId, paper.citekey) : text;
  let result = '', cursor = 0;
  for (const span of verifiedCaptures(markdown, captured)) {
    const literal = span.markdownEscaped ? span.text : literatureText(span.text).replace(/[\x60*~$<>=#^]/g, (c) => '\\' + c)
      .replace(/(^|\n)([ \t]*)([-+])(?=[ \t])/g, '$1$2\\$3');
    result += generated(markdown.slice(cursor, span.start));
    emitted?.push({ ...span, start: result.length, text: literal, markdownEscaped: true });
    result += literal;
    cursor = span.start + span.text.length;
  }
  return result + generated(markdown.slice(cursor));
}

export interface LiteratureSource {
  title: string;
  beforeKey: string;
  citekey: string;
  afterKey: string;
  aliases: string[];
  tags: string[];
}

export function literaturePrefix(source: LiteratureSource) {
  return source.beforeKey + source.citekey + source.afterKey;
}

function recorded(source?: LiteratureSource): source is LiteratureSource {
  return !!source && typeof source.beforeKey === 'string' && source.beforeKey.length > 0 &&
    typeof source.afterKey === 'string' && typeof source.citekey === 'string' &&
    typeof source.title === 'string' && Array.isArray(source.aliases) && Array.isArray(source.tags);
}

export function refreshLiteratureSource(note: VaultNote, source: LiteratureSource): boolean {
  const prior = note.literatureSource;
  if (!recorded(prior) || !note.body.startsWith(literaturePrefix(prior))) {
    note.proposedSource = literaturePrefix(source);
    return false;
  }
  // Preserve spacing, even an empty personal section, and any appended clips.
  const end = literaturePrefix(prior).length;
  const replacement = literaturePrefix(source);
  const body = replacement + note.body.slice(end);
  if (note.captured) note.captured = moveCaptures(note.body, body, note.captured, [{ start: 0, end, replacement }]);
  note.body = body;
  if (note.title === prior.title) note.title = source.title;
  const fields = note.frontmatter;
  if (fields.citekey === prior.citekey) fields.citekey = source.citekey;
  for (const key of ['tags', 'aliases'] as const) {
    if (JSON.stringify(fields[key]) === JSON.stringify(prior[key])) fields[key] = [...source[key]];
  }
  note.literatureSource = source;
  delete note.proposedSource;
  return true;
}

/** Called only after matching both the library and the primary document ID. */
export function renameLiteratureKey(note: VaultNote, next: string) {
  const old = note.frontmatter.citekey;
  const prior = note.literatureSource;
  if (recorded(prior) && prior.citekey === old) {
    const prefix = 'LitNote — @' + old + ': ';
    const updated = {
      ...prior, citekey: next,
      title: prior.title.startsWith(prefix) ? 'LitNote — @' + next + ': ' + prior.title.slice(prefix.length) : prior.title,
      aliases: prior.aliases.map((alias) => alias === old ? next : alias === '@' + old ? '@' + next : alias),
    };
    refreshLiteratureSource(note, updated);
  }
  note.frontmatter.citekey = next;
}
