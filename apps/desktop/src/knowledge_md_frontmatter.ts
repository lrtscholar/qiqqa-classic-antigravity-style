// Vault note YAML frontmatter serialisation and parsing, and note/document lookups for wiki links.

import type { DocRecord } from './bridge';
import type { VaultNote, ZettelStatus } from './knowledge_types';

export function serializeNoteToMarkdownWithYaml(note: VaultNote): string {
  const fm = note.frontmatter;
  const tagsYaml = `[${fm.tags.map((t) => `"${t}"`).join(', ')}]`;
  const aliasesYaml = `[${fm.aliases.map((a) => `"${a}"`).join(', ')}]`;
  return `---\ntitle: "${note.title.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"\nstatus: ${fm.status}\ncitekey: "${fm.citekey}"\ntags: ${tagsYaml}\naliases: ${aliasesYaml}\n---\n\n${note.body}`;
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
  for (const line of yamlBlock.split(/\r?\n/)) {
    const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!kv) continue;
    const key = kv[1].toLowerCase();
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
}

export function findNoteByTarget(notes: VaultNote[], rawTarget: string): VaultNote | undefined {
  const clean = rawTarget.split('#')[0].split('|')[0].trim().toLowerCase();
  if (!clean) return undefined;
  return notes.find(
    (n) =>
      n.title.toLowerCase() === clean ||
      n.id.toLowerCase() === clean ||
      n.frontmatter.aliases.some((a) => a.toLowerCase() === clean) ||
      (clean.startsWith('@') &&
        n.frontmatter.citekey.toLowerCase() === clean.slice(1))
  );
}

export function findDocByCitekeyOrId(docs: DocRecord[], token: string): DocRecord | undefined {
  const clean = token.replace(/^@/, '').split('#')[0].split('|')[0].trim().toLowerCase();
  if (!clean) return undefined;
  return docs.find(
    (d) =>
      (d.citekey && d.citekey.toLowerCase() === clean) ||
      d.id.toLowerCase() === clean ||
      d.title.toLowerCase() === clean
  );
}
