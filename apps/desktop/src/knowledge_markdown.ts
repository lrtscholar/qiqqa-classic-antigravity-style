// Vault Markdown: YAML frontmatter, wiki links, Dataview queries, unlinked mentions, templates and the graph model.
import katex from 'katex';
import type { DocRecord } from './bridge';
import type { ObsidianVaultState, VaultNote, ZettelStatus } from './knowledge_types';
import { escapeHtml, todayIsoDate, uid } from './knowledge_util';

// ============================================================================
// SUB-SUITE 1: OBSIDIAN VAULT, DATAVIEW, FORCE GRAPH & JSONCANVAS 1.0
// ============================================================================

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

function renderKatexSafe(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(latex.trim(), {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
    });
  } catch {
    return `<code>${escapeHtml(latex)}</code>`;
  }
}

// --- Live Obsidian Dataview Query Engine ---

interface DataviewRowObj {
  kind: 'note' | 'paper';
  id: string;
  title: string;
  fields: Record<string, string | number | boolean | string[]>;
}

function evaluateDataviewWhere(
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

function executeDataviewQueryHtml(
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

// --- Full Academic Markdown + Callouts + WikiLinks + Transclusion + KaTeX Renderer ---

function renderInlineAcademicMarkdown(
  rawLine: string,
  vaultNotes: VaultNote[],
  docs: DocRecord[]
): string {
  const stash: string[] = [];
  const putToken = (html: string): string => {
    const idx = stash.length;
    stash.push(html);
    return `\u0000FKS_${idx}_\u0000`;
  };

  // 1. Inline code `...`
  let text = rawLine.replace(/`([^`]+)`/g, (_m, code: string) =>
    putToken(`<code style="background:color-mix(in srgb,var(--q-veryverydark,#2a2420) 10%,transparent);padding:1px 4px;border-radius:3px;">${escapeHtml(code)}</code>`)
  );

  // 2. Inline math $...$
  text = text.replace(/\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g, (_m, expr: string) =>
    putToken(renderKatexSafe(expr, false))
  );

  // 2b. v1.1.0 provenance deep links [label](folio://doc/<id>?page=N&rect=…) back to the PDF
  text = text.replace(/\[([^\]]+)\]\((folio:\/\/doc\/[^)\s]+)\)/g, (_m, label: string, url: string) =>
    putToken(
      `<a class="fks-citekey-link folio-prov-link" href="#" data-folio-prov="${escapeHtml(url)}" title="Open the exact PDF page and highlight">${escapeHtml(label)}</a>`
    )
  );

  // 3. WikiLinks & @Citekey links [[target|alias]]
  text = text.replace(/\[\[([^\]]+)\]\]/g, (_m, inside: string) => {
    const [targetPart, aliasPart] = inside.split('|');
    const cleanTarget = targetPart.trim();
    const displayLabel = (aliasPart || cleanTarget).trim();

    if (cleanTarget.startsWith('@')) {
      const pageMatch = /#p=?(\d+)/i.exec(cleanTarget);
      const pageNum = pageMatch ? parseInt(pageMatch[1], 10) : undefined;
      const matchedDoc = findDocByCitekeyOrId(docs, cleanTarget);
      if (matchedDoc) {
        return putToken(
          `<a class="fks-citekey-link" data-fks-open-doc="${escapeHtml(matchedDoc.id)}"${pageNum ? ` data-fks-doc-page="${pageNum}"` : ''} title="${escapeHtml(matchedDoc.title)}">📄 ${escapeHtml(displayLabel)}</a>`
        );
      }
      return putToken(
        `<span class="fks-citekey-link" title="Citekey ${escapeHtml(cleanTarget)}">📄 ${escapeHtml(displayLabel)}</span>`
      );
    }

    const matchedNote = findNoteByTarget(vaultNotes, cleanTarget);
    if (matchedNote) {
      return putToken(
        `<a class="fks-wikilink" data-fks-open-note="${escapeHtml(matchedNote.id)}">${escapeHtml(displayLabel)}</a>`
      );
    }
    return putToken(
      `<a class="fks-wikilink is-missing" data-fks-create-note="${escapeHtml(cleanTarget)}" title="Click to create note '${escapeHtml(cleanTarget)}'">${escapeHtml(displayLabel)} ✦</a>`
    );
  });

  // Escape remaining plain text
  text = escapeHtml(text);

  // Formatting: ==highlight==, **bold**, *italic*, #tags
  text = text.replace(
    /==([^=]+)==/g,
    '<mark style="background:color-mix(in srgb,#f59e0b 32%,transparent);color:inherit;padding:0 3px;border-radius:3px;">$1</mark>'
  );
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  text = text.replace(
    /(^|\s)#([a-zA-Z0-9_-]+)/g,
    '$1<span class="fks-badge" data-fks-tag-chip="$2" style="cursor:pointer;">#$2</span>'
  );

  // Restore tokens
  return text.replace(/\u0000FKS_(\d+)_\u0000/g, (_m, idxStr: string) => {
    const idx = parseInt(idxStr, 10);
    return stash[idx] ?? '';
  });
}

export function renderObsidianMarkdownToHtml(
  markdown: string,
  vaultNotes: VaultNote[],
  docs: DocRecord[],
  transcludeDepth = 0
): string {
  const blockStash: string[] = [];
  const stashBlock = (html: string): string => {
    const idx = blockStash.length;
    blockStash.push(html);
    return `\n@@FKSBLOCK_${idx}@@\n`;
  };

  // 1. Extract ```dataview ... ``` and standard ```code``` blocks
  let working = markdown.replace(/```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g, (_m, lang: string, body: string) => {
    if (lang.trim().toLowerCase() === 'dataview') {
      return stashBlock(executeDataviewQueryHtml(body, vaultNotes, docs));
    }
    return stashBlock(
      `<pre style="background:color-mix(in srgb,var(--q-veryverydark,#2a2420) 9%,var(--q-surface));padding:10px 12px;border-radius:6px;overflow-x:auto;font-size:12px;"><code>${escapeHtml(body)}</code></pre>`
    );
  });

  // 2. Extract Display Math $$...$$
  working = working.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) =>
    stashBlock(`<div style="margin:10px 0;overflow-x:auto;">${renderKatexSafe(expr, true)}</div>`)
  );

  // 3. Process line-by-line structures (Transclusions, Callouts, Tables, Lists, Headings, Checklists)
  const lines = working.split(/\r?\n/);
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    const blockTokenMatch = /^@@FKSBLOCK_(\d+)@@$/.exec(trimmed);
    if (blockTokenMatch) {
      out.push(blockStash[parseInt(blockTokenMatch[1], 10)] ?? '');
      i++;
      continue;
    }

    // Block Transclusion ![[Target Note]]
    const transcludeMatch = /^!\[\[([^\]]+)\]\]$/.exec(trimmed);
    if (transcludeMatch) {
      const targetName = transcludeMatch[1].trim();
      const targetNote = findNoteByTarget(vaultNotes, targetName);
      if (targetNote && transcludeDepth < 2) {
        const innerHtml = renderObsidianMarkdownToHtml(
          targetNote.body,
          vaultNotes,
          docs,
          transcludeDepth + 1
        );
        out.push(
          `<div class="fks-transclude">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));font-weight:700;color:var(--q-link);">
              <span>⧉ Transcluded: ${escapeHtml(targetNote.title)}</span>
              <button class="fks-btn fks-btn-xs" data-fks-open-note="${escapeHtml(targetNote.id)}">Open Note ↗</button>
            </div>
            <div>${innerHtml}</div>
          </div>`
        );
      } else {
        out.push(
          `<div class="fks-transclude" style="opacity:0.8;">⧉ Transclusion target <code>${escapeHtml(targetName)}</code> ${transcludeDepth >= 2 ? '(max depth reached)' : '(note not found — click to create)'}</div>`
        );
      }
      i++;
      continue;
    }

    // Callouts & Blockquotes (> [!claim] Title ...)
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const first = quoteLines[0] ?? '';
      const calloutHdr = /^\[!([a-zA-Z0-9_-]+)\]\s*(.*)$/.exec(first);
      if (calloutHdr) {
        const kind = calloutHdr[1].toLowerCase();
        const customTitle = calloutHdr[2].trim();
        const iconMap: Record<string, string> = {
          claim: '💎 Claim',
          evidence: '🔬 Evidence',
          warning: '⚠️ Warning',
          question: '❓ Open Question',
          tip: '💡 Tip',
          note: '📌 Note',
        };
        const badgeLabel = iconMap[kind] ?? `📎 ${kind.toUpperCase()}`;
        const cssKind = ['claim', 'evidence', 'warning', 'question'].includes(kind)
          ? `fks-callout-${kind}`
          : '';
        const bodyMd = quoteLines.slice(1).join('\n');
        const renderedInner = renderObsidianMarkdownToHtml(
          bodyMd,
          vaultNotes,
          docs,
          transcludeDepth + 1
        );
        const rawClaimText = quoteLines.slice(1).join(' ').trim();
        out.push(
          `<div class="fks-callout ${cssKind}">
            <div class="fks-callout-title" style="justify-content:space-between;">
              <span>${badgeLabel}${customTitle ? ` — ${escapeHtml(customTitle)}` : ''}</span>
              ${rawClaimText.length > 10 ? `<button class="fks-btn fks-btn-xs" data-fks-promote-anki="${escapeHtml(rawClaimText)}" title="Convert Callout into FSRS Flashcard">+ Anki</button>` : ''}
            </div>
            <div>${renderedInner}</div>
          </div>`
        );
      } else {
        out.push(
          `<blockquote style="margin:8px 0;padding:6px 12px;border-left:3px solid var(--q-muted);color:var(--q-muted);">${quoteLines
            .map((ql) => renderInlineAcademicMarkdown(ql, vaultNotes, docs))
            .join('<br/>')}</blockquote>`
        );
      }
      continue;
    }

    // Markdown Pipe Table
    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|\s*[-:]+/.test(lines[i + 1].trim())) {
      const headerCells = trimmed
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => renderInlineAcademicMarkdown(c.trim(), vaultNotes, docs));
      i += 2; // skip separator row
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        bodyRows.push(
          lines[i]
            .trim()
            .replace(/^\||\|$/g, '')
            .split('|')
            .map((c) => renderInlineAcademicMarkdown(c.trim(), vaultNotes, docs))
        );
        i++;
      }
      out.push(
        `<table class="fks-table"><thead><tr>${headerCells.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${bodyRows
          .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
          .join('')}</tbody></table>`
      );
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const lvl = headingMatch[1].length;
      out.push(`<h${lvl}>${renderInlineAcademicMarkdown(headingMatch[2], vaultNotes, docs)}</h${lvl}>`);
      i++;
      continue;
    }

    // Unordered Lists & Interactive Checklists
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        const lineIndex = i;
        const itemText = lines[i].trim().replace(/^[-*]\s+/, '');
        const chk = /^\[( |x|X)\]\s+([\s\S]+)$/.exec(itemText);
        if (chk) {
          const isChecked = chk[1].toLowerCase() === 'x';
          items.push(
            `<li style="list-style:none;margin-left:-16px;display:flex;align-items:flex-start;gap:6px;">
              <label class="q-chk-hit"><input type="checkbox" data-fks-md-line="${lineIndex}" ${isChecked ? 'checked' : ''} aria-label="${escapeHtml(`Task: ${chk[2].replace(/[[\]*_`#]/g, '').slice(0, 120)}`)}" style="cursor:pointer;" /></label>
              <span style="${isChecked ? 'text-decoration:line-through;opacity:0.72;' : ''}">${renderInlineAcademicMarkdown(chk[2], vaultNotes, docs)}</span>
            </li>`
          );
        } else {
          items.push(`<li>${renderInlineAcademicMarkdown(itemText, vaultNotes, docs)}</li>`);
        }
        i++;
      }
      out.push(`<ul style="margin:6px 0 6px 20px;padding:0;">${items.join('')}</ul>`);
      continue;
    }

    // Ordered Lists
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^\d+\.\s+/, '');
        items.push(`<li>${renderInlineAcademicMarkdown(itemText, vaultNotes, docs)}</li>`);
        i++;
      }
      out.push(`<ol style="margin:6px 0 6px 20px;padding:0;">${items.join('')}</ol>`);
      continue;
    }

    // Standard Paragraph
    out.push(`<p>${renderInlineAcademicMarkdown(trimmed, vaultNotes, docs)}</p>`);
    i++;
  }

  return `<div class="fks-md">${out.join('\n')}</div>`;
}

// --- Backlinks, Outgoing Links & Unlinked Mentions Detector ---

export interface UnlinkedMentionHit {
  kind: 'incoming_note' | 'outgoing_note' | 'outgoing_paper';
  sourceNoteId: string;
  sourceNoteTitle: string;
  matchedTerm: string;
  replacementLink: string;
  snippet: string;
}

function stripWikiLinksForPlainScan(body: string): string {
  return body.replace(/!?\[\[[^\]]+\]\]/g, (m) => ' '.repeat(m.length));
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function computeUnlinkedMentions(
  activeNote: VaultNote,
  allNotes: VaultNote[],
  docs: DocRecord[]
): UnlinkedMentionHit[] {
  const hits: UnlinkedMentionHit[] = [];

  // 1. Scan other notes for unlinked mentions of activeNote's title or aliases (>= 5 chars)
  const activeTerms = [activeNote.title, ...activeNote.frontmatter.aliases]
    .map((t) => t.trim())
    .filter((t) => t.length >= 5);

  for (const other of allNotes) {
    if (other.id === activeNote.id) continue;
    const masked = stripWikiLinksForPlainScan(other.body);
    for (const term of activeTerms) {
      const re = new RegExp(`\\b${escapeRegExp(term)}\\b`, 'i');
      const m = re.exec(masked);
      if (m) {
        const start = Math.max(0, m.index - 28);
        const end = Math.min(other.body.length, m.index + term.length + 32);
        const matchedExact = other.body.slice(m.index, m.index + term.length);
        const replacement =
          matchedExact.toLowerCase() === activeNote.title.toLowerCase()
            ? `[[${activeNote.title}]]`
            : `[[${activeNote.title}|${matchedExact}]]`;
        hits.push({
          kind: 'incoming_note',
          sourceNoteId: other.id,
          sourceNoteTitle: other.title,
          matchedTerm: matchedExact,
          replacementLink: replacement,
          snippet: `…${other.body.slice(start, end).replace(/\s+/g, ' ')}…`,
        });
        break;
      }
    }
  }

  // 2. Scan activeNote's own body for unlinked mentions of other notes or library paper citekeys
  const activeMasked = stripWikiLinksForPlainScan(activeNote.body);
  for (const other of allNotes) {
    if (other.id === activeNote.id) continue;
    const candidateTerms = [other.title, ...other.frontmatter.aliases]
      .map((t) => t.trim())
      .filter((t) => t.length >= 5);
    for (const term of candidateTerms) {
      const re = new RegExp(`\\b${escapeRegExp(term)}\\b`, 'i');
      const m = re.exec(activeMasked);
      if (m) {
        const matchedExact = activeNote.body.slice(m.index, m.index + term.length);
        const replacement =
          matchedExact.toLowerCase() === other.title.toLowerCase()
            ? `[[${other.title}]]`
            : `[[${other.title}|${matchedExact}]]`;
        const start = Math.max(0, m.index - 25);
        const end = Math.min(activeNote.body.length, m.index + term.length + 28);
        hits.push({
          kind: 'outgoing_note',
          sourceNoteId: activeNote.id,
          sourceNoteTitle: `This Note → ${other.title}`,
          matchedTerm: matchedExact,
          replacementLink: replacement,
          snippet: `…${activeNote.body.slice(start, end).replace(/\s+/g, ' ')}…`,
        });
        break;
      }
    }
  }

  for (const doc of docs) {
    const ck = (doc.citekey || '').trim();
    if (ck.length >= 4) {
      const re = new RegExp(`(?<!@)\\b${escapeRegExp(ck)}\\b`, 'i');
      const m = re.exec(activeMasked);
      if (m) {
        const matchedExact = activeNote.body.slice(m.index, m.index + ck.length);
        hits.push({
          kind: 'outgoing_paper',
          sourceNoteId: activeNote.id,
          sourceNoteTitle: `Citekey @${ck}`,
          matchedTerm: matchedExact,
          replacementLink: `[[@${ck}]]`,
          snippet: `${doc.title} (${doc.year ?? 'n.d.'})`,
        });
      }
    }
  }

  return hits.slice(0, 18);
}

export function linkUnlinkedMentionInNote(
  note: VaultNote,
  matchedTerm: string,
  replacementLink: string
): boolean {
  // Replace first occurrence of matchedTerm that is outside [[...]]
  const segments = note.body.split(/(!?\[\[[^\]]+\]\])/g);
  const re = new RegExp(`\\b${escapeRegExp(matchedTerm)}\\b`);
  let replaced = false;
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].startsWith('[[') || segments[i].startsWith('![[')) continue;
    if (!replaced && re.test(segments[i])) {
      segments[i] = segments[i].replace(re, replacementLink);
      replaced = true;
      break;
    }
  }
  if (replaced) {
    note.body = segments.join('');
    note.updatedAt = new Date().toISOString();
  }
  return replaced;
}

// --- Note Templates ---

export function buildObsidianNoteFromTemplate(
  templateKind: 'zettel' | 'lit' | 'moc' | 'protocol' | 'daily',
  docs: DocRecord[],
  dateOverride?: string
): VaultNote {
  const nowIso = new Date().toISOString();
  const dateStr = dateOverride || todayIsoDate();

  if (templateKind === 'daily') {
    const activePapers = docs
      .slice(0, 5)
      .map((d) => `- [[@${d.citekey || d.id.slice(0, 8)}]] — *${d.title}* (${d.reading_stage})`)
      .join('\n');
    return {
      id: `note-daily-${dateStr}`,
      title: `Lab Log ${dateStr}`,
      folder: '40 Daily Lab Logs',
      pinned: false,
      frontmatter: {
        tags: ['daily-log', 'lab-notebook'],
        aliases: [`${dateStr} Lab Log`],
        status: 'log',
        citekey: '',
      },
      body: `# Daily Research Lab Log — ${dateStr}

> [!tip] Research Agenda (${dateStr})
> Capture hypotheses, empirical observations, and synthesis connections.

## 1. Active Reading & Paper Backlinks
${activePapers || '- Open a paper in Library to link `@citekey` reading progress automatically.'}

## 2. Lab Bench & Writing Tasks
- [ ] Formulate 1 permanent atomic claim in \`20 Permanent Zettels\`
- [ ] Review due FSRS-6 flashcards in Anki Studio

## 3. Vault Activity Snapshot
\`\`\`dataview
LIST
FROM ""
WHERE status != "log"
SORT updatedAt DESC
LIMIT 5
\`\`\`
`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  if (templateKind === 'moc') {
    return {
      id: uid('moc'),
      title: `MOC — New Research Topic (${dateStr})`,
      folder: '30 MOCs & Outlines',
      pinned: false,
      frontmatter: {
        tags: ['moc', 'synthesis'],
        aliases: [],
        status: 'budding',
        citekey: '',
      },
      body: `# Map of Content — Topic Synthesis\n\n> [!note] Scope & Core Question\n> Define the structural boundary of this research cluster.\n\n## Core Claims\n- [[Zettel 20a — Identification vs Estimation]]\n\n## Live Topic Table\n\`\`\`dataview\nTABLE status, folder, citekey\nFROM ""\nSORT updatedAt DESC\nLIMIT 10\n\`\`\`\n`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  if (templateKind === 'protocol') {
    return {
      id: uid('proto'),
      title: `Protocol — Empirical Specification (${dateStr})`,
      folder: '20 Permanent Zettels',
      pinned: false,
      frontmatter: {
        tags: ['protocol', 'methodology', 'reproducibility'],
        aliases: [],
        status: 'budding',
        citekey: '',
      },
      body: `# Empirical Specification & Identification Protocol\n\n> [!claim] Target Estimand\n> $$\\theta_0 = \\mathbb{E}[Y(1) - Y(0)]$$\n\n> [!warning] Threats to Validity\n> - Selection on unobservables\n> - Small-cluster finite-sample bias\n\n## Pre-Analysis Checklist\n- [ ] Verify covariate balance table\n- [ ] Lock random seed and archive hash\n`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  if (templateKind === 'lit') {
    return {
      id: uid('lit'),
      title: `LitNote — New Paper Synthesis (${dateStr})`,
      folder: '10 Literature Notes',
      pinned: false,
      frontmatter: {
        tags: ['literature-note'],
        aliases: [],
        status: 'literature',
        citekey: '',
      },
      body: `# Literature Note\n\n> [!evidence] Central Empirical Result\n> Summarize primary quantitative finding with page anchor.\n\n## Methodological Critique\n- Strengths:\n- Limitations:\n`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  return {
    id: uid('zettel'),
    title: `Zettel — Atomic Claim (${new Date().toTimeString().slice(0, 5)})`,
    folder: '20 Permanent Zettels',
    pinned: false,
    frontmatter: {
      tags: ['zettel', 'claim'],
      aliases: [],
      status: 'seedling',
      citekey: '',
    },
    body: `# State One Self-Contained Scholarly Claim\n\n> [!claim] Core Proposition\n> Articulate the mechanism in your own words so it stands independently.\n\nSupporting equation or formal relation:\n$$y_i = \\alpha + \\beta x_i + \\varepsilon_i$$\n\nConnected notes: [[MOC — Scholarly Synthesis & Causal Inference]]\n`,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

// --- Interactive Force-Directed SVG Graph Engine ---

interface GraphVisualNode {
  id: string;
  label: string;
  kind: 'note' | 'paper' | 'tag';
  x: number;
  y: number;
  degree: number;
  isActive: boolean;
  isOrphan: boolean;
}

interface GraphVisualEdge {
  source: string;
  target: string;
  kind: 'wikilink' | 'cite' | 'tag';
}

export function buildVaultGraphModel(
  obs: ObsidianVaultState,
  docs: DocRecord[]
): { nodes: GraphVisualNode[]; edges: GraphVisualEdge[] } {
  const nodeMap = new Map<string, GraphVisualNode>();
  const edges: GraphVisualEdge[] = [];

  for (const n of obs.notes) {
    nodeMap.set(`note:${n.id}`, {
      id: `note:${n.id}`,
      label: n.title.length > 28 ? `${n.title.slice(0, 26)}…` : n.title,
      kind: 'note',
      x: 0,
      y: 0,
      degree: 0,
      isActive: n.id === obs.activeNoteId,
      isOrphan: false,
    });
  }

  if (obs.graphShowPapers) {
    for (const d of docs.slice(0, 24)) {
      const ck = d.citekey || d.id.slice(0, 8);
      nodeMap.set(`paper:${d.id}`, {
        id: `paper:${d.id}`,
        label: `@${ck}`,
        kind: 'paper',
        x: 0,
        y: 0,
        degree: 0,
        isActive: false,
        isOrphan: false,
      });
    }
  }

  for (const n of obs.notes) {
    const srcKey = `note:${n.id}`;
    // Frontmatter doc/citekey link
    if (obs.graphShowPapers && (n.frontmatter.docId || n.frontmatter.citekey)) {
      const doc =
        docs.find((d) => d.id === n.frontmatter.docId) ??
        findDocByCitekeyOrId(docs, n.frontmatter.citekey);
      if (doc && nodeMap.has(`paper:${doc.id}`)) {
        edges.push({ source: srcKey, target: `paper:${doc.id}`, kind: 'cite' });
      }
    }

    // Body [[links]]
    const matches = n.body.matchAll(/!?\[\[([^\]]+)\]\]/g);
    for (const m of matches) {
      const rawTarget = m[1].split('|')[0].split('#')[0].trim();
      if (rawTarget.startsWith('@')) {
        if (obs.graphShowPapers) {
          const doc = findDocByCitekeyOrId(docs, rawTarget);
          if (doc && nodeMap.has(`paper:${doc.id}`)) {
            edges.push({ source: srcKey, target: `paper:${doc.id}`, kind: 'cite' });
          }
        }
      } else {
        const dstNote = findNoteByTarget(obs.notes, rawTarget);
        if (dstNote && dstNote.id !== n.id) {
          edges.push({ source: srcKey, target: `note:${dstNote.id}`, kind: 'wikilink' });
        }
      }
    }

    // Tags
    if (obs.graphShowTags) {
      for (const tag of n.frontmatter.tags.slice(0, 5)) {
        const tagKey = `tag:${tag.toLowerCase()}`;
        if (!nodeMap.has(tagKey)) {
          nodeMap.set(tagKey, {
            id: tagKey,
            label: `#${tag}`,
            kind: 'tag',
            x: 0,
            y: 0,
            degree: 0,
            isActive: obs.activeTagFilter.toLowerCase() === tag.toLowerCase(),
            isOrphan: false,
          });
        }
        edges.push({ source: srcKey, target: tagKey, kind: 'tag' });
      }
    }
  }

  // Compute note-to-note / paper degree for orphan detection (ignoring tags so true unlinked zettels stand out)
  const structuralDeg = new Map<string, number>();
  for (const e of edges) {
    const a = nodeMap.get(e.source);
    const b = nodeMap.get(e.target);
    if (a) a.degree++;
    if (b) b.degree++;
    if (e.kind !== 'tag') {
      structuralDeg.set(e.source, (structuralDeg.get(e.source) ?? 0) + 1);
      structuralDeg.set(e.target, (structuralDeg.get(e.target) ?? 0) + 1);
    }
  }
  for (const node of nodeMap.values()) {
    if (node.kind === 'note' && (structuralDeg.get(node.id) ?? 0) === 0) {
      node.isOrphan = true;
    }
  }

  // Filter by 1-hop / 2-hop neighborhood or Orphans Only
  let allowedIds = new Set<string>(nodeMap.keys());
  if (obs.graphOrphansOnly) {
    allowedIds = new Set(
      Array.from(nodeMap.values())
        .filter((n) => n.kind === 'note' && n.isOrphan)
        .map((n) => n.id)
    );
  } else if (obs.graphHops === '1' || obs.graphHops === '2') {
    const centerId = `note:${obs.activeNoteId}`;
    const reachable = new Set<string>([centerId]);
    const maxDepth = obs.graphHops === '1' ? 1 : 2;
    for (let step = 0; step < maxDepth; step++) {
      const snapshot = new Set(reachable);
      for (const e of edges) {
        if (snapshot.has(e.source)) reachable.add(e.target);
        if (snapshot.has(e.target)) reachable.add(e.source);
      }
    }
    allowedIds = reachable;
  }

  const finalNodes = Array.from(nodeMap.values()).filter((n) => allowedIds.has(n.id));
  const finalEdges = edges.filter((e) => allowedIds.has(e.source) && allowedIds.has(e.target));

  // Deterministic circular seed + 48 iterations of Fruchterman-Reingold force relaxation
  const W = 820;
  const H = 500;
  finalNodes.forEach((n, idx) => {
    const saved = obs.graphPositions[n.id];
    if (saved) {
      n.x = saved.x;
      n.y = saved.y;
    } else {
      const angle = (2 * Math.PI * idx) / Math.max(1, finalNodes.length);
      const radius = n.isActive ? 10 : n.kind === 'note' ? 145 : 205;
      n.x = W / 2 + Math.cos(angle) * radius;
      n.y = H / 2 + Math.sin(angle) * (radius * 0.78);
    }
  });

  // Relax positions for unsaved nodes
  const unsavedExists = finalNodes.some((n) => !obs.graphPositions[n.id]);
  if (unsavedExists && finalNodes.length > 1) {
    const posIndex = new Map(finalNodes.map((n) => [n.id, n]));
    for (let iter = 0; iter < 42; iter++) {
      const disp = new Map<string, { dx: number; dy: number }>();
      for (const n of finalNodes) disp.set(n.id, { dx: 0, dy: 0 });

      for (let i = 0; i < finalNodes.length; i++) {
        for (let j = i + 1; j < finalNodes.length; j++) {
          const u = finalNodes[i];
          const v = finalNodes[j];
          const dx = u.x - v.x;
          const dy = u.y - v.y;
          const distSq = Math.max(120, dx * dx + dy * dy);
          const dist = Math.sqrt(distSq);
          const repulse = 4800 / distSq;
          const fx = (dx / dist) * repulse;
          const fy = (dy / dist) * repulse;
          disp.get(u.id)!.dx += fx;
          disp.get(u.id)!.dy += fy;
          disp.get(v.id)!.dx -= fx;
          disp.get(v.id)!.dy -= fy;
        }
      }

      for (const e of finalEdges) {
        const u = posIndex.get(e.source);
        const v = posIndex.get(e.target);
        if (!u || !v) continue;
        const dx = v.x - u.x;
        const dy = v.y - u.y;
        const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        const attract = (dist - 115) * 0.045;
        const fx = (dx / dist) * attract;
        const fy = (dy / dist) * attract;
        disp.get(u.id)!.dx += fx;
        disp.get(u.id)!.dy += fy;
        disp.get(v.id)!.dx -= fx;
        disp.get(v.id)!.dy -= fy;
      }

      for (const n of finalNodes) {
        if (obs.graphPositions[n.id]) continue;
        const d = disp.get(n.id)!;
        // Center gravity
        d.dx += (W / 2 - n.x) * 0.025;
        d.dy += (H / 2 - n.y) * 0.025;
        n.x = Math.max(55, Math.min(W - 55, n.x + Math.max(-18, Math.min(18, d.dx))));
        n.y = Math.max(40, Math.min(H - 40, n.y + Math.max(-18, Math.min(18, d.dy))));
      }
    }
  }

  return { nodes: finalNodes, edges: finalEdges };
}
