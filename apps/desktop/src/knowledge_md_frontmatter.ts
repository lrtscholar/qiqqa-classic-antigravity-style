import { notePaperIndex } from './note_sources';
// Vault note YAML frontmatter serialisation and parsing, and note/document lookups for wiki links.

import type { DocRecord } from './bridge';
import type { VaultNote, ZettelStatus } from './knowledge_types';
import { customPropsYaml, readYamlPropLine, RESERVED_PROP_KEYS } from './knowledge_note_props';

export function serializeNoteToMarkdownWithYaml(note: VaultNote): string {
  const fm = note.frontmatter;
  const tagsYaml = `[${fm.tags.map((t) => `"${t}"`).join(', ')}]`;
  const aliasesYaml = `[${fm.aliases.map((a) => `"${a}"`).join(', ')}]`;
  const custom = customPropsYaml(note);
  return `---\ntitle: "${note.title.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"\nstatus: ${fm.status}\ncitekey: "${fm.citekey}"\ntags: ${tagsYaml}\naliases: ${aliasesYaml}\n${custom ? `${custom}\n` : ''}---\n\n${note.body}`;
}

function parseYamlListValue(raw: string): string[] {
  const inner = raw.trim().replace(/^\[/, '').replace(/\]$/, '');
  if (!inner.trim()) return [];
  return inner
    .split(',')
    .map((x) => x.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

export function applyRawYamlFrontmatterToNote(note: VaultNote, rawFullMd: string): void {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n){0,2}([\s\S]*)$/.exec(rawFullMd);
  if (!match) {
    note.body = rawFullMd;
    return;
  }
  const yamlBlock = match[1];
  note.body = match[2];
  // Custom properties are whatever the YAML now lists; types the user chose are kept by key.
  note.frontmatter.props = {};
  for (const line of yamlBlock.split(/\r?\n/)) {
    const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    if (!RESERVED_PROP_KEYS.has(key)) {
      readYamlPropLine(note, kv[1], kv[2]);
      continue;
    }
    const rawVal = kv[2].trim();
    // Double-quoted YAML strings may contain \" and \\ escapes (the serializer writes them).
    const val = /^".*"$/.test(rawVal)
      ? rawVal.slice(1, -1).replace(/\\(["\\])/g, '$1')
      : rawVal.replace(/^['"]|['"]$/g, '');
    if (key === 'title' && val) note.title = val;
    else if (key === 'citekey') note.frontmatter.citekey = val;
    else if (key === 'status') {
      if (['seedling', 'budding', 'evergreen', 'literature', 'log'].includes(val)) {
        note.frontmatter.status = val as ZettelStatus;
      }
    } else if (key === 'tags') {
      note.frontmatter.tags = parseYamlListValue(kv[2]);
    } else if (key === 'aliases') {
      note.frontmatter.aliases = parseYamlListValue(kv[2]);
    }
  }
  const types = note.frontmatter.propTypes ?? {};
  for (const k of Object.keys(types)) if (!(k in note.frontmatter.props)) delete types[k];
  if (Object.keys(note.frontmatter.props).length === 0) {
    delete note.frontmatter.props;
    delete note.frontmatter.propTypes;
  }
}

export function findNoteByTarget(notes: VaultNote[], rawTarget: string): VaultNote | undefined {
  const clean = rawTarget.split('#')[0].split('|')[0].trim().toLowerCase();
  if (!clean) return undefined;
  const byId = notes.filter((note) => note.id.toLowerCase() === clean);
  if (byId.length) return byId.length === 1 ? byId[0] : undefined;
  const matches = notes.filter((note) =>
    note.title.toLowerCase() === clean || note.frontmatter.aliases.some((alias) => alias.toLowerCase() === clean));
  return matches.length === 1 ? matches[0] : undefined;
}

export function findDocByCitekeyOrId(docs: DocRecord[], token: string): DocRecord | undefined {
  return notePaperIndex(docs).resolve(undefined, token);
}
