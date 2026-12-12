// One resolver for Notes, the vault graph, local search and the HTTP read API.
// A library ID and document ID together identify a paper. A title never does.
import type { DocRecord, NoteRecord } from './bridge';
import type { VaultNote } from './knowledge_types';
import { writingLines } from './writing_citations';

type Identity = Pick<VaultNote, 'citationLibraryId'> & { frontmatter?: { docId?: string; citekey?: string } };
export interface NoteScope {
  libraryId?: string;
  note?: Identity;
  index?: ReturnType<typeof notePaperIndex>;
}

export function inNoteLibrary(note: Identity | undefined, libraryId?: string): boolean {
  return !note?.citationLibraryId || note.citationLibraryId === libraryId;
}

function keyOf(token: string) {
  return token.split(/[|#]/, 1)[0].trim().replace(/^@/, '').trim().toLowerCase();
}

export function notePaperIndex(docs: DocRecord[], libraryId?: string) {
  const ids = new Map<string, DocRecord | null>();
  const keys = new Map<string, DocRecord | null>();
  const aliases = new Map<string, DocRecord | null>();
  function add(index: Map<string, DocRecord | null>, key: string, doc: DocRecord) {
    if (!key) return;
    const found = index.get(key);
    index.set(key, found === undefined || found === doc ? doc : null);
  }
  for (const doc of docs) {
    if (doc.id) ids.set(doc.id, ids.has(doc.id) ? null : doc);
    add(keys, doc.citekey?.trim().toLowerCase(), doc);
    add(keys, doc.id?.toLowerCase(), doc);
    if (doc.legacyNativeCitekey) add(aliases, doc.legacyNativeCitekey.toLowerCase(), doc);
  }
  const byId = (id: string) => ids.get(id) || undefined;
  function resolve(note?: Identity, target?: string) {
    if (!inNoteLibrary(note, libraryId)) return;
    const fm = note?.frontmatter;
    const key = keyOf(target ?? fm?.citekey ?? '');
    // The note's primary reference is stable even across a rename or when
    // the old key is now attached to a different document in this library.
    if (fm?.docId && (target === undefined || key === keyOf(fm.citekey ?? '') || key === fm.docId.toLowerCase())) {
      return byId(fm.docId);
    }
    if (!key) return;
    const doc = keys.has(key) ? keys.get(key) : aliases.get(key);
    return doc && byId(doc.id) === doc ? doc : undefined;
  }
  return { byId, resolve };
}

/** Keep source offsets unchanged. Code examples and literal escaped links
 * cannot become backlinks, search matches or one-click link suggestions. */
export function noteProse(body: string): string {
  const hide = (text: string) => ' '.repeat(text.length);
  return writingLines(body).map(({ raw, code, start }) => {
    const line = code ? hide(raw) : raw.replace(
      /\\!?\[\[[^\]\n]*\]\]|\\\(\([^)\n]*\)\)|\\.|(`+)(?!`).*?\1(?!`)|(?<!\[)\[(?!\[)[^\]\n]*\]\([^\n)]*\)/g, hide,
    );
    return line + (body[start + raw.length] === '\r' ? '\r' : '');
  }).join('\n');
}

export function wikiTargets(body: string): string[] {
  return Array.from(noteProse(body).matchAll(/!?\[\[([^\]\n]+)\]\]/g),
    (match) => match[1].split('|', 1)[0].trim()).filter(Boolean);
}

export function linkedNotePapers(
  record: NoteRecord, index: ReturnType<typeof notePaperIndex>, libraryId?: string,
): Set<string> {
  const note = { citationLibraryId: record.source_library_id,
    frontmatter: { docId: record.doc_id, citekey: record.source_citekey } };
  const out = new Set<string>();
  if (!inNoteLibrary(note, libraryId)) return out;
  const add = (doc?: DocRecord) => { if (doc) out.add(doc.id); };
  add(index.resolve(note));
  // A generated literature note already has an exact record. Titles and
  // copied abstracts are source material, not the author's cross-references.
  const body = record.source_kind === 'literature'
    ? record.markdown_cache.split('## Personal Synthesis & Connections').slice(1).join('\n')
    : record.markdown_cache;
  for (const key of wikiTargets(body)) if (key.startsWith('@')) add(index.resolve(note, key));
  const prose = noteProse(body).replace(/!?\[\[[^\]\n]*\]\]|^\s*(?:>|#\s).*$/gm, '');
  for (const m of prose.matchAll(/(?<![\w@./:])@([\w:.-]*[\w])/g)) add(index.resolve(note, m[1]));
  return out;
}
