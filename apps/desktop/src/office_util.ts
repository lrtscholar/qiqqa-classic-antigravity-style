// Small helpers shared by the Academic Office & Stats Lab: ids and HTML/XML escaping.
import { escapeHtml } from './html_util';

export function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export { escapeHtml };

export function escapeXml(s: string): string {
  return escapeHtml(s).replace(/'/g, '&apos;');
}
