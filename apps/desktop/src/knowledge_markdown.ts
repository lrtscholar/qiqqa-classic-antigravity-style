// Vault Markdown: YAML frontmatter, wiki links, Dataview queries, unlinked mentions, templates and the graph model.
import katex from 'katex';
import type { DocRecord } from './bridge';
import type { VaultNote } from './knowledge_types';
import { escapeHtml } from './knowledge_util';
import { html, rawHtml } from './html_util';
import { executeDataviewQueryHtml } from './knowledge_dataview';
import { findDocByCitekeyOrId, findNoteByTarget } from './knowledge_md_frontmatter';
import { BLOCK_REF_RE, findBlock, stripBlockAnchor } from './knowledge_block_refs';

// ============================================================================
// SUB-SUITE 1: OBSIDIAN VAULT, DATAVIEW, FORCE GRAPH & JSONCANVAS 1.0
// ============================================================================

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

// --- Full Academic Markdown + Callouts + WikiLinks + Transclusion + KaTeX Renderer ---

function renderInlineAcademicMarkdown(
  rawLine: string,
  vaultNotes: VaultNote[],
  docs: DocRecord[],
  refDepth = 0
): string {
  const stash: string[] = [];
  const putToken = (html: string): string => {
    const idx = stash.length;
    stash.push(html);
    return `\u0000FKS_${idx}_\u0000`;
  };

  // 0. Block anchor " ^id" at the end of the line: hidden, but the block becomes addressable.
  const anchored = stripBlockAnchor(rawLine);
  const anchorHtml = anchored.id
    ? `<span class="fks-block-anchor" id="fks-blk-${escapeHtml(anchored.id)}" data-block-anchor="${escapeHtml(anchored.id)}" title="Block ^${escapeHtml(anchored.id)}"></span>`
    : '';
  rawLine = anchored.text;

  // 1. Inline code `...`
  let text = rawLine.replace(/`([^`]+)`/g, (_m, code: string) =>
    putToken(`<code style="background:color-mix(in srgb,var(--q-veryverydark,#2a2420) 10%,transparent);padding:1px 4px;border-radius:3px;">${escapeHtml(code)}</code>`)
  );

  // 1b. Block references ((id)): the referenced block's text, linked back to its note.
  text = text.replace(BLOCK_REF_RE, (_m, id: string) => {
    const blk = findBlock(vaultNotes, id);
    if (!blk) {
      return putToken(`<span class="fks-blockref is-missing" title="No block ^${escapeHtml(id)} in the vault">((${escapeHtml(id)}))</span>`);
    }
    const inner = refDepth < 2 ? renderInlineAcademicMarkdown(blk.text, vaultNotes, docs, refDepth + 1) : escapeHtml(blk.text);
    return putToken(
      html`<a class="fks-blockref" href="#" data-fks-open-note="${blk.noteId}" data-fks-block="${id}" title="Block from ${blk.noteTitle}">${rawHtml(inner)}</a>`.toString()
    );
  });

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
      const blockId = /#\^([A-Za-z0-9-]+)/.exec(cleanTarget)?.[1];
      return putToken(
        `<a class="fks-wikilink" href="#" data-fks-open-note="${escapeHtml(matchedNote.id)}"${blockId ? ` data-fks-block="${escapeHtml(blockId)}"` : ''}>${escapeHtml(displayLabel)}</a>`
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
  return (
    text.replace(/\u0000FKS_(\d+)_\u0000/g, (_m, idxStr: string) => {
      const idx = parseInt(idxStr, 10);
      return stash[idx] ?? '';
    }) + anchorHtml
  );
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
      const embedBlockId = /#\^([A-Za-z0-9-]+)/.exec(targetName)?.[1];
      if (targetNote && embedBlockId && transcludeDepth < 2) {
        const blk = findBlock(vaultNotes, embedBlockId, targetNote);
        out.push(
          blk
            ? html`<div class="fks-transclude fks-transclude-block">
                <div class="fks-transclude-src"><a class="fks-wikilink" href="#" data-fks-open-note="${targetNote.id}" data-fks-block="${embedBlockId}">⧉ ${targetNote.title} › ^${embedBlockId}</a></div>
                <div>${rawHtml(renderInlineAcademicMarkdown(blk.text, vaultNotes, docs, 1))}</div>
              </div>`.toString()
            : `<div class="fks-transclude" style="opacity:0.8;">⧉ No block <code>^${escapeHtml(embedBlockId)}</code> in ${escapeHtml(targetNote.title)}</div>`
        );
        i++;
        continue;
      }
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

export * from './knowledge_md_frontmatter';
export * from './knowledge_dataview';
export * from './knowledge_mentions';
export * from './knowledge_note_templates';
export * from './knowledge_graph_model';
