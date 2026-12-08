// Live Obsidian-style Dataview query engine for vault notes.

import type { DocRecord } from './bridge';
import type { VaultNote } from './knowledge_types';
import { escapeHtml } from './knowledge_util';
import { findDocByCitekeyOrId } from './knowledge_md_frontmatter';

// --- Live Obsidian Dataview Query Engine ---

export interface DataviewRowObj {
  kind: 'note' | 'paper';
  id: string;
  title: string;
  fields: Record<string, string | number | boolean | string[]>;
}

export function evaluateDataviewWhere(
  row: DataviewRowObj,
  whereClause: string
): boolean {
  const clauses = whereClause
    .split(/\s+AND\s+/i)
    .map((c) => c.trim())
    .filter(Boolean);
  for (const cond of clauses) {
    // Support contains(field, "val")
    const containsMatch = /^contains\(\s*([a-zA-Z0-9_.-]+)\s*,\s*["']([^"']*)["']\s*\)$/i.exec(cond);
    if (containsMatch) {
      const fVal = row.fields[containsMatch[1].toLowerCase()];
      const needle = containsMatch[2].toLowerCase();
      if (Array.isArray(fVal)) {
        if (!fVal.some((item) => item.toLowerCase().includes(needle))) return false;
      } else if (!String(fVal ?? '').toLowerCase().includes(needle)) {
        return false;
      }
      continue;
    }
    const opMatch = /^([a-zA-Z0-9_.-]+)\s*(!=|>=|<=|=|>|<)\s*(.+)$/.exec(cond);
    if (!opMatch) continue;
    const key = opMatch[1].toLowerCase();
    const op = opMatch[2];
    const rhsRaw = opMatch[3].trim().replace(/^["']|["']$/g, '');
    const lhsRaw = row.fields[key];
    const lhsNum = Number(lhsRaw);
    const rhsNum = Number(rhsRaw);
    const bothNumeric =
      lhsRaw !== undefined &&
      lhsRaw !== '' &&
      rhsRaw !== '' &&
      !Number.isNaN(lhsNum) &&
      !Number.isNaN(rhsNum);

    if (op === '=') {
      if (Array.isArray(lhsRaw)) {
        if (!lhsRaw.some((t) => t.toLowerCase() === rhsRaw.toLowerCase())) return false;
      } else if (String(lhsRaw ?? '').toLowerCase() !== rhsRaw.toLowerCase()) {
        return false;
      }
    } else if (op === '!=') {
      if (String(lhsRaw ?? '').toLowerCase() === rhsRaw.toLowerCase()) return false;
    } else if (op === '>') {
      if (!(bothNumeric ? lhsNum > rhsNum : String(lhsRaw ?? '') > rhsRaw)) return false;
    } else if (op === '>=') {
      if (!(bothNumeric ? lhsNum >= rhsNum : String(lhsRaw ?? '') >= rhsRaw)) return false;
    } else if (op === '<') {
      if (!(bothNumeric ? lhsNum < rhsNum : String(lhsRaw ?? '') < rhsRaw)) return false;
    } else if (op === '<=') {
      if (!(bothNumeric ? lhsNum <= rhsNum : String(lhsRaw ?? '') <= rhsRaw)) return false;
    }
  }
  return true;
}

export function executeDataviewQueryHtml(
  queryText: string,
  vaultNotes: VaultNote[],
  docs: DocRecord[]
): string {
  const normalized = queryText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('//'))
    .join(' ');

  const modeMatch = /^(TABLE|LIST|TASK)\b\s*([\s\S]*)$/i.exec(normalized);
  if (!modeMatch) {
    return `<div class="fks-callout fks-callout-warning"><div class="fks-callout-title">Dataview Syntax Notice</div>Expected <code>TABLE ...</code>, <code>LIST ...</code>, or <code>TASK ...</code>.</div>`;
  }
  const mode = modeMatch[1].toUpperCase() as 'TABLE' | 'LIST' | 'TASK';
  let rest = modeMatch[2].trim();

  let limitCount = 50;
  const limitMatch = /\bLIMIT\s+(\d+)\s*$/i.exec(rest);
  if (limitMatch) {
    limitCount = Math.max(1, parseInt(limitMatch[1], 10));
    rest = rest.slice(0, limitMatch.index).trim();
  }

  let sortField = '';
  let sortDir: 'ASC' | 'DESC' = 'ASC';
  const sortMatch = /\bSORT\s+([a-zA-Z0-9_.-]+)(?:\s+(ASC|DESC))?\s*$/i.exec(rest);
  if (sortMatch) {
    sortField = sortMatch[1].toLowerCase();
    sortDir = (sortMatch[2]?.toUpperCase() as 'ASC' | 'DESC') || 'ASC';
    rest = rest.slice(0, sortMatch.index).trim();
  }

  let whereClause = '';
  const whereMatch = /\bWHERE\s+([\s\S]+)$/i.exec(rest);
  if (whereMatch) {
    whereClause = whereMatch[1].trim();
    rest = rest.slice(0, whereMatch.index).trim();
  }

  let fromSource = '';
  const fromMatch = /\bFROM\s+([^\s]+|"[^"]*")\s*$/i.exec(rest);
  if (fromMatch) {
    fromSource = fromMatch[1].trim();
    rest = rest.slice(0, fromMatch.index).trim();
  }

  const colSpecsRaw = rest;
  const columns: { expr: string; label: string }[] = [];
  if (mode === 'TABLE' && colSpecsRaw.length > 0) {
    for (const part of colSpecsRaw.split(',')) {
      const asMatch = /^([a-zA-Z0-9_.-]+)(?:\s+AS\s+["']([^"']+)["'])?$/i.exec(part.trim());
      if (asMatch) {
        columns.push({
          expr: asMatch[1].toLowerCase(),
          label: asMatch[2] || asMatch[1],
        });
      }
    }
  }

  // Build candidate pool from vault notes, library papers, or both
  const fromClean = fromSource.replace(/^["']|["']$/g, '');
  const queryPapersOnly =
    fromClean.toLowerCase() === '@papers' ||
    fromClean.toLowerCase() === 'papers' ||
    fromClean.toLowerCase() === '#library';

  const includePapersInTagSearch = fromClean.startsWith('#') && !queryPapersOnly;

  const pool: DataviewRowObj[] = [];

  if (!queryPapersOnly) {
    for (const n of vaultNotes) {
      if (fromClean.startsWith('#')) {
        const tagNeedle = fromClean.slice(1).toLowerCase();
        const inlineTags = (n.body.match(/#[a-zA-Z0-9_-]+/g) || []).map((t) => t.slice(1).toLowerCase());
        const hasTag =
          n.frontmatter.tags.some((t) => t.toLowerCase() === tagNeedle) ||
          inlineTags.includes(tagNeedle);
        if (!hasTag) continue;
      } else if (fromClean.length > 0) {
        if (!n.folder.toLowerCase().includes(fromClean.toLowerCase())) continue;
      }
      const words = n.body.trim().split(/\s+/).filter(Boolean).length;
      const outlinks = (n.body.match(/\[\[[^\]]+\]\]/g) || []).length;
      pool.push({
        kind: 'note',
        id: n.id,
        title: n.title,
        fields: {
          title: n.title,
          folder: n.folder,
          status: n.frontmatter.status,
          citekey:
            n.frontmatter.citekey && !findDocByCitekeyOrId(docs, n.frontmatter.citekey)
              ? `${n.frontmatter.citekey} (not in library)`
              : n.frontmatter.citekey,
          tags: n.frontmatter.tags,
          updatedat: n.updatedAt.slice(0, 10),
          createdat: n.createdAt.slice(0, 10),
          words,
          links: outlinks,
          'file.mtime': n.updatedAt.slice(0, 10),
          'file.folder': n.folder,
          ...Object.fromEntries(Object.entries(n.frontmatter.props ?? {}).map(([k, v]) => [k.toLowerCase(), v])),
        },
      });
    }
  }

  if (queryPapersOnly || includePapersInTagSearch) {
    for (const d of docs) {
      const allTags = [...(d.tags || []), ...(d.auto_tags || [])];
      if (includePapersInTagSearch) {
        const tagNeedle = fromClean.slice(1).toLowerCase();
        if (!allTags.some((t) => t.toLowerCase() === tagNeedle)) continue;
      }
      pool.push({
        kind: 'paper',
        id: d.id,
        title: d.title,
        fields: {
          title: d.title,
          authors: d.authors_display,
          authors_display: d.authors_display,
          year: d.year ?? 0,
          venue: d.venue,
          stage: d.reading_stage,
          reading_stage: d.reading_stage,
          rating: d.rating ?? 0,
          pages: d.page_or_spine_cnt ?? 1,
          citekey: d.citekey,
          doi: d.doi ?? '',
          tags: allTags,
          favourite: d.is_favourite,
          status: d.reading_stage,
          folder: '@papers',
        },
      });
    }
  }

  let filtered = whereClause ? pool.filter((r) => evaluateDataviewWhere(r, whereClause)) : pool;

  if (sortField) {
    filtered = [...filtered].sort((a, b) => {
      const va = a.fields[sortField] ?? '';
      const vb = b.fields[sortField] ?? '';
      const na = Number(va);
      const nb = Number(vb);
      let cmp = 0;
      if (!Number.isNaN(na) && !Number.isNaN(nb) && va !== '' && vb !== '') {
        cmp = na - nb;
      } else {
        cmp = String(va).localeCompare(String(vb));
      }
      return sortDir === 'DESC' ? -cmp : cmp;
    });
  }

  filtered = filtered.slice(0, limitCount);

  if (mode === 'TASK') {
    const taskItems: string[] = [];
    for (const row of filtered) {
      if (row.kind !== 'note') continue;
      const note = vaultNotes.find((n) => n.id === row.id);
      if (!note) continue;
      const lines = note.body.split(/\r?\n/);
      for (const line of lines) {
        const tm = /^-\s*\[( |x|X)\]\s+(.+)$/.exec(line.trim());
        if (tm) {
          const checked = tm[1].toLowerCase() === 'x';
          taskItems.push(
            `<li style="margin:3px 0;"><span style="opacity:0.8;">[${checked ? '✓' : ' '}]</span> ${escapeHtml(tm[2])} <a class="fks-wikilink" data-fks-open-note="${escapeHtml(note.id)}">${escapeHtml(note.title)}</a></li>`
          );
        }
      }
    }
    return `<div class="fks-callout" style="border-left-color:var(--q-link,#2c4f9e);">
      <div class="fks-callout-title">📊 Live Dataview TASK (${taskItems.length} tasks)</div>
      ${taskItems.length ? `<ul style="margin:4px 0 0 18px;padding:0;">${taskItems.join('')}</ul>` : '<div style="color:var(--q-muted);">No matching tasks found.</div>'}
    </div>`;
  }

  if (mode === 'LIST') {
    const itemsHtml = filtered
      .map((r) =>
        r.kind === 'note'
          ? `<li><a class="fks-wikilink" data-fks-open-note="${escapeHtml(r.id)}">${escapeHtml(r.title)}</a> <span style="color:var(--q-muted);font-size:max(11px, calc(11px * var(--q-fs, 1)));">(${escapeHtml(String(r.fields.folder ?? ''))})</span></li>`
          : `<li><a class="fks-citekey-link" data-fks-open-doc="${escapeHtml(r.id)}">@${escapeHtml(String(r.fields.citekey || r.id.slice(0, 8)))} — ${escapeHtml(r.title)}</a> <span style="color:var(--q-muted);font-size:max(11px, calc(11px * var(--q-fs, 1)));">(${escapeHtml(String(r.fields.year || 'n.d.'))})</span></li>`
      )
      .join('');
    return `<div class="fks-callout">
      <div class="fks-callout-title">📊 Live Dataview LIST (${filtered.length} results)</div>
      ${itemsHtml ? `<ul style="margin:4px 0 0 18px;padding:0;">${itemsHtml}</ul>` : '<div style="color:var(--q-muted);">0 matching records.</div>'}
    </div>`;
  }

  // TABLE mode
  const effectiveCols =
    columns.length > 0
      ? columns
      : queryPapersOnly
        ? [
            { expr: 'authors', label: 'Authors' },
            { expr: 'year', label: 'Year' },
            { expr: 'venue', label: 'Venue' },
            { expr: 'rating', label: 'Rating' },
          ]
        : [
            { expr: 'folder', label: 'Folder' },
            { expr: 'status', label: 'Status' },
            { expr: 'tags', label: 'Tags' },
          ];

  const ths = [
    `<th>${queryPapersOnly ? 'Library Paper (@citekey)' : 'Note / Entry'}</th>`,
    ...effectiveCols.map((c) => `<th>${escapeHtml(c.label)}</th>`),
  ].join('');

  const trs = filtered
    .map((r) => {
      const primaryLink =
        r.kind === 'note'
          ? `<a class="fks-wikilink" data-fks-open-note="${escapeHtml(r.id)}">${escapeHtml(r.title)}</a>`
          : `<a class="fks-citekey-link" data-fks-open-doc="${escapeHtml(r.id)}">@${escapeHtml(String(r.fields.citekey || r.id.slice(0, 8)))}</a> <span style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">${escapeHtml(r.title)}</span>`;

      const tds = effectiveCols
        .map((c) => {
          const val = r.fields[c.expr];
          if (Array.isArray(val)) {
            return `<td>${val.map((t) => `<span class="fks-badge">#${escapeHtml(t)}</span>`).join(' ')}</td>`;
          }
          if (c.expr === 'rating' && typeof val === 'number') {
            return `<td>${'★'.repeat(Math.max(0, Math.min(5, Math.round(val)))) || '—'}</td>`;
          }
          return `<td>${escapeHtml(val !== undefined && val !== '' ? String(val) : '—')}</td>`;
        })
        .join('');
      return `<tr><td>${primaryLink}</td>${tds}</tr>`;
    })
    .join('');

  return `<div style="margin:10px 0;">
    <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);margin-bottom:3px;">📊 Live Dataview TABLE (${filtered.length} rows)</div>
    <table class="fks-table">
      <thead><tr>${ths}</tr></thead>
      <tbody>${trs || `<tr><td colspan="${effectiveCols.length + 1}" style="color:var(--q-muted);">No matching items for query.</td></tr>`}</tbody>
    </table>
  </div>`;
}
