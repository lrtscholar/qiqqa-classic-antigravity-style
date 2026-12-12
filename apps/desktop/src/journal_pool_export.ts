// Journal Watch pool exports: BibTeX, RIS, CSV and Markdown digest.

import { localYmd } from './date_local';
import type { JournalWorkItemDto } from './journal_catalog';
import { doiUrl } from './doi_url';

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatPoolAsBibtex(items: JournalWorkItemDto[]): string {
  return items.map((it) => it.bibtex).join('\n\n');
}

export function formatPoolAsRis(items: JournalWorkItemDto[]): string {
  return items
    .map((it) => {
      const auLines = it.authors.map((a) => `AU  - ${a}`).join('\n');
      return [
        'TY  - JOUR',
        `TI  - ${it.title}`,
        auLines,
        it.venue ? `JO  - ${it.venue}` : '',
        it.year == null ? '' : `PY  - ${it.year}`,
        `DO  - ${it.doi}`,
        `UR  - ${it.url}`,
        it.abstract_text ? `AB  - ${it.abstract_text}` : '',
        'ER  - ',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');
}

export function formatPoolAsCsv(items: JournalWorkItemDto[]): string {
  const q = (s: string) => `"${(s ?? '').replace(/"/g, '""')}"`;
  const header = 'Rank,Venue,Year,PublishedDate,Title,Authors,Citations,DOI,Citekey';
  const rows = items.map((it) =>
    [
      q(it.rank ?? ''),
      q(it.venue),
      it.year ?? '',
      q(it.published_date),
      q(it.title),
      q(it.authors_display),
      it.cited_by_count ?? 0,
      q(it.doi),
      q(it.citekey),
    ].join(',')
  );
  return [header, ...rows].join('\n');
}

export function formatPoolAsMarkdownDigest(items: JournalWorkItemDto[], label: string): string {
  const lines = [
    `# Journal digest — ${label}`,
    `Generated: ${localYmd()} · Articles Selected: ${items.length}`,
    '',
  ];
  for (const it of items) {
    lines.push(`### [${it.rank ?? 'Unranked'}] ${it.title} (\`@${it.citekey}\`)`);
    lines.push(
      `- **Authors:** ${it.authors_display || 'Not given'} · **Venue:** *${it.venue || 'Not given'}* (${it.published_date || it.year || 'undated'}) · **Citations:** ${it.cited_by_count} · **DOI:** ${doiUrl(it.doi)}`
    );
    if (it.abstract_text) lines.push(`- **Abstract:** ${it.abstract_text}`);
    lines.push('');
  }
  return lines.join('\n');
}
