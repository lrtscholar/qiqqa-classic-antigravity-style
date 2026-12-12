// Settings for attachment files: the file-name template and when it runs (synced), custom
// full-text resolvers (synced), and the linked-attachment base directory (this computer only:
// a folder path means nothing on another device).

import { asRecord, loadLocalJson, saveLocalJson } from './local_store';
import { DEFAULT_RENAME_TEMPLATE, parseRenameTemplate } from './rename_template';

export const FILE_RENAME_KEY = 'folio_file_rename_v1';
export const FULLTEXT_RESOLVERS_KEY = 'folio_fulltext_resolvers_v1';
export const ATTACHMENT_BASE_DIR_KEY = 'folio_attachment_base_dir_v1';

export interface FileRenamePrefs {
  template: string;
  /** Rename files saved from the web (connector, Find Full Text, open-access downloads) and
   * the first file added to an item. Files already in the library are never touched by this. */
  renameNewFiles: boolean;
  /** After an item's details are edited, rename the files that carry the template name of the
   * old details. Stored files are renamed at once; linked files only after the user confirms. */
  renameOnEdit: boolean;
}

export function defaultFileRenamePrefs(): FileRenamePrefs {
  return { template: DEFAULT_RENAME_TEMPLATE, renameNewFiles: true, renameOnEdit: true };
}

export function validateFileRenamePrefs(v: unknown): FileRenamePrefs | null {
  const r = asRecord(v);
  if (!r) return null;
  const d = defaultFileRenamePrefs();
  const t = typeof r.template === 'string' && r.template.trim() && parseRenameTemplate(r.template).ok ? r.template : d.template;
  return {
    template: t,
    renameNewFiles: typeof r.renameNewFiles === 'boolean' ? r.renameNewFiles : d.renameNewFiles,
    renameOnEdit: typeof r.renameOnEdit === 'boolean' ? r.renameOnEdit : d.renameOnEdit,
  };
}

export function loadFileRenamePrefs(): FileRenamePrefs {
  return loadLocalJson(FILE_RENAME_KEY, 'the file renaming settings', validateFileRenamePrefs, defaultFileRenamePrefs);
}

export function saveFileRenamePrefs(p: FileRenamePrefs): boolean {
  return saveLocalJson(FILE_RENAME_KEY, p, 'the file renaming settings');
}

/** A user resolver: a name and an address with {doi} where the DOI goes. */
export interface CustomResolver {
  name: string;
  url: string;
}

export interface FullTextPrefs {
  resolvers: CustomResolver[];
}

export function validateResolverUrl(url: string): string | null {
  const u = url.trim();
  if (!/^https:\/\//i.test(u)) return 'the address must start with https://';
  if (!u.includes('{doi}')) return 'the address must contain {doi} where the DOI goes';
  try {
    new URL(u.replace(/\{doi\}/g, '10.1000/x'));
  } catch {
    return 'the address is not a valid web address';
  }
  return null;
}

export function validateFullTextPrefs(v: unknown): FullTextPrefs | null {
  const r = asRecord(v);
  if (!r) return null;
  const list = Array.isArray(r.resolvers) ? r.resolvers : [];
  const resolvers: CustomResolver[] = [];
  for (const x of list) {
    const o = asRecord(x);
    if (!o || typeof o.url !== 'string' || validateResolverUrl(o.url)) continue;
    resolvers.push({ name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 80) : 'Custom resolver', url: o.url.trim() });
    if (resolvers.length >= 20) break;
  }
  return { resolvers };
}

export function loadFullTextPrefs(): FullTextPrefs {
  return loadLocalJson(FULLTEXT_RESOLVERS_KEY, 'the full-text resolvers', validateFullTextPrefs, () => ({ resolvers: [] }));
}

export function saveFullTextPrefs(p: FullTextPrefs): boolean {
  return saveLocalJson(FULLTEXT_RESOLVERS_KEY, p, 'the full-text resolvers');
}

/** The base directory for linked files on this computer ('' when not set). */
export function loadAttachmentBaseDir(): string {
  return loadLocalJson(
    ATTACHMENT_BASE_DIR_KEY,
    'the linked attachment base directory',
    (v) => {
      const r = asRecord(v);
      return r && typeof r.path === 'string' ? r.path : null;
    },
    () => ''
  );
}

export function saveAttachmentBaseDir(path: string): boolean {
  return saveLocalJson(ATTACHMENT_BASE_DIR_KEY, { path: path.trim() }, 'the linked attachment base directory');
}
