// Small helpers shared by the Academic Office & Stats Lab: ids and HTML/XML escaping.

export function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function escapeXml(s: string): string {
  return escapeHtml(s).replace(/'/g, '&apos;');
}
