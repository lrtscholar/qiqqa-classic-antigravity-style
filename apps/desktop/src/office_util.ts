// Small helpers shared by the Academic Office & Stats Lab: ids and HTML/XML escaping.
import { newId } from './new_id';
import { escapeHtml } from './html_util';

export function uid(prefix: string): string {
  return newId(prefix, '_');
}

export { escapeHtml };

export function escapeXml(s: string): string {
  return escapeHtml(s).replace(/'/g, '&apos;');
}
