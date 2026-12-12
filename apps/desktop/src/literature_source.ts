// Generated text is recorded separately from the author's Markdown. No editable
// heading or occurrence of a citation token can grant permission to overwrite it.
import type { VaultNote } from './knowledge_types';
import { verifiedCaptures, type TextRange } from './writing_ranges';

// Titles and passages can contain example links. Only the source links
// generated independently by Folio should navigate from a captured text.
export function literatureText(text: string): string {
  return text.replace(/\\|\[\[|\(\(|\[(?=[^\]\n]*\]\(folio:\/\/doc\/)/g, (token) => '\\' + token);
}

export function capturedNoteMarkdown(markdown: string, captured?: TextRange[]) {
  if (!captured) return literatureText(markdown);
  let result = '', cursor = 0;
  for (const span of verifiedCaptures(markdown, captured)) {
    result += markdown.slice(cursor, span.start) + literatureText(span.text);
    cursor = span.start + span.text.length;
  }
  return result + markdown.slice(cursor);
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
  const personal = note.body.slice(literaturePrefix(prior).length);
  note.body = literaturePrefix(source) + personal;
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
