// Vault Markdown: YAML frontmatter, wiki links, Dataview queries, unlinked mentions, templates and the graph model.
import katex from 'katex';
import type { DocRecord } from './bridge';
import type { VaultNote } from './knowledge_types';
import { escapeHtml } from './knowledge_util';
import { html, rawHtml } from './html_util';
import { executeDataviewQueryHtml } from './knowledge_dataview';
import { findNoteByTarget } from './knowledge_md_frontmatter';
import { inNoteLibrary, notePaperIndex, type NoteScope } from './note_sources';
import { capturedNoteMarkdown } from './literature_source';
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

// Decode one layer only. The result is still plain text and must pass
// through the HTML escaper, including in a generated source-link label.
function entityText(name: string): string {
  return name === 'amp' ? '&' : name === 'lt' ? '<' : '>';
}

function sourceLabel(text: string): string {
  return text.replace(/\\([\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e])|&(lt|gt|amp);/g,
    (_match, escaped: string, entity: string) => escaped || entityText(entity));
}

function renderInlineAcademicMarkdown(
  rawLine: string,
  vaultNotes: VaultNote[],
  docs: DocRecord[],
  refDepth = 0,
  noteLibraryId?: string,
  scope: NoteScope = {},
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

  // Read escapes, code, source links and math in source order. An escaped
  // price or a price in prose cannot swallow an intervening source link.
  let text = rawLine.replace(/\u0000/g, '').replace(
    /\\([\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e])|``([^`\n]+)``|`([^`]+)`|\[((?:\\.|[^\]\\])+)\]\((folio:\/\/doc\/[^)\s]+)\)|\$(?!\s)((?:\\\$|[^$\n])+?)(?<![\s\\])\$(?!\d)|&(lt|gt|amp);/g,
    (_m, literal: string, doubleCode: string, code: string, label: string, url: string, math: string, entity: string) => {
      if (literal || entity) return putToken(escapeHtml(literal || entityText(entity)));
      if (code || doubleCode) return putToken(`<code class="is-5d465b2">${escapeHtml(doubleCode || code)}</code>`);
      if (url && scope.note?.capturedPapers !== undefined && !scope.index?.resolve(scope.note, '@' + url)) {
        return putToken(escapeHtml(sourceLabel(label)));
      }
      if (url) return putToken(html`<a class="fks-citekey-link folio-prov-link" href="#"
        data-folio-prov="${url}" data-folio-owner="${noteLibraryId ?? ''}" title="Open the source at this location">${sourceLabel(label)}</a>`.toString());
      return putToken(renderKatexSafe(math, false));
    }
  );

  // 1b. Block references ((id)): the referenced block's text, linked back to its note.
  text = text.replace(BLOCK_REF_RE, (_m, id: string) => {
    const blk = findBlock(vaultNotes, id);
    if (!blk) {
      return putToken(`<span class="fks-blockref is-missing" title="No block ^${escapeHtml(id)} in the vault">((${escapeHtml(id)}))</span>`);
    }
    const note = vaultNotes.find((candidate) => candidate.id === blk.noteId);
    const inner = refDepth < 2
      ? renderInlineAcademicMarkdown(blk.text, vaultNotes, docs, refDepth + 1, note?.citationLibraryId, { ...scope, note })
      : escapeHtml(blk.text);
    return putToken(
      html`<a class="fks-blockref" href="#" data-fks-open-note="${blk.noteId}" data-fks-block="${id}" title="Block from ${blk.noteTitle}">${rawHtml(inner)}</a>`.toString()
    );
  });

  // 3. WikiLinks & @Citekey links [[target|alias]]
  text = text.replace(/\[\[([^\]]+)\]\]/g, (_m, inside: string) => {
    const [targetPart, aliasPart] = inside.split('|');
    const cleanTarget = targetPart.trim();
    const displayLabel = (aliasPart || cleanTarget).trim();

    if (cleanTarget.startsWith('@')) {
      const pageMatch = /#p=?(\d+)/i.exec(cleanTarget);
      const pageNum = pageMatch ? parseInt(pageMatch[1], 10) : undefined;
      const matchedDoc = scope.index?.resolve(scope.note, cleanTarget);
      if (matchedDoc) {
        return putToken(
          html`<a href="#" class="fks-citekey-link" data-fks-open-doc="${matchedDoc.id}" data-fks-owner="${noteLibraryId ?? ''}"
            data-fks-doc-page="${pageNum ?? ''}" title="${matchedDoc.title}">📄 ${displayLabel}</a>`.toString()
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
    '<mark class="is-af7eac2">$1</mark>'
  );
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  text = text.replace(
    /(^|\s)#([a-zA-Z0-9_-]+)/g,
    '$1<span class="is-3b6a3a6 fks-badge" data-fks-tag-chip="$2">#$2</span>'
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
  transcludeDepth = 0,
  noteLibraryId?: string,
  source: NoteScope = {},
): string {
  const scope: NoteScope = { ...source, note: source.note ?? { citationLibraryId: noteLibraryId },
    index: source.index ?? notePaperIndex(docs, source.libraryId) };
  if (scope.note?.captured?.length) {
    markdown = capturedNoteMarkdown(markdown, scope.note.captured);
    // A nested callout receives a substring of this already escaped body.
    // Its offsets no longer refer to the full note. Transclusions supply
    // their own note and therefore use that note's original ranges.
    scope.note = { ...scope.note, captured: undefined };
  }
  const inline = (text: string) => renderInlineAcademicMarkdown(text, vaultNotes, docs, 0, noteLibraryId, scope);
  const blockStash: string[] = [];
  const stashBlock = (html: string): string => {
    const idx = blockStash.length;
    blockStash.push(html);
    return `\n@@FKSBLOCK_${idx}@@\n`;
  };

  // Recognize both fence styles and unclosed examples before rendering links.
  const sourceLines = markdown.split(/\r?\n/);
  const prepared: string[] = [];
  const codeBlock = (text: string) => stashBlock(html`<pre class="is-24dc89e"><code>${text}</code></pre>`.toString());
  for (let line = 0; line < sourceLines.length; line++) {
    const raw = sourceLines[line];
    const opener = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(raw);
    if (!opener) {
      prepared.push(/^(?: {4}| *\t)/.test(raw) ? codeBlock(raw) : raw);
      continue;
    }
    const content: string[] = [];
    const close = new RegExp(`^ {0,3}${opener[1][0]}{${opener[1].length},}\\s*$`);
    while (++line < sourceLines.length && !close.test(sourceLines[line])) content.push(sourceLines[line]);
    const body = content.join('\n');
    if (line < sourceLines.length && opener[2].trim().toLowerCase() === 'dataview') {
      const current = inNoteLibrary(scope.note, scope.libraryId);
      prepared.push(stashBlock(executeDataviewQueryHtml(body, vaultNotes, current ? docs : [], scope.libraryId)));
    } else prepared.push(codeBlock(body));
  }
  let working = prepared.join('\n');

  // 2. Extract Display Math $$...$$
  working = working.replace(/(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$/g, (_m, expr: string) =>
    stashBlock(`<div class="is-16a86a4">${renderKatexSafe(expr, true)}</div>`)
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
                <div>${rawHtml(renderInlineAcademicMarkdown(blk.text, vaultNotes, docs, 1, targetNote.citationLibraryId,
                  { ...scope, note: targetNote }))}</div>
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
          transcludeDepth + 1,
          targetNote.citationLibraryId, { ...scope, note: targetNote }
        );
        out.push(
          `<div class="fks-transclude">
            <div class="is-c665b5e">
              <span>⧉ Transcluded: ${escapeHtml(targetNote.title)}</span>
              <button class="fks-btn fks-btn-xs" data-fks-open-note="${escapeHtml(targetNote.id)}">Open Note ↗</button>
            </div>
            <div>${innerHtml}</div>
          </div>`
        );
      } else {
        out.push(
          `<div class="is-51faa61 fks-transclude">⧉ Transclusion target <code>${escapeHtml(targetName)}</code> ${transcludeDepth >= 2 ? '(max depth reached)' : '(note not found — click to create)'}</div>`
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
          transcludeDepth + 1,
          noteLibraryId, scope
        );
        const rawClaimText = quoteLines.slice(1).join(' ').trim();
        out.push(
          html`<div class="fks-callout ${cssKind}">
            <div class="is-a562f4f fks-callout-title">
              <span>${badgeLabel}${customTitle && html` — ${rawHtml(inline(customTitle))}`}</span>
              ${rawClaimText.length > 10 && html`<button class="fks-btn fks-btn-xs" data-fks-promote-anki="${rawClaimText}" title="Convert Callout into FSRS Flashcard">+ Anki</button>`}
            </div>
            <div>${rawHtml(renderedInner)}</div>
          </div>`.toString()
        );
      } else {
        out.push(
          `<blockquote class="is-52dfe07">${quoteLines
            .map((ql) => inline(ql))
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
        .map((c) => inline(c.trim()));
      i += 2; // skip separator row
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        bodyRows.push(
          lines[i]
            .trim()
            .replace(/^\||\|$/g, '')
            .split('|')
            .map((c) => inline(c.trim()))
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
      out.push(`<h${lvl}>${inline(headingMatch[2])}</h${lvl}>`);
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
            `<li class="is-f202953">
              <label class="q-chk-hit"><input type="checkbox" data-fks-md-line="${lineIndex}" ${isChecked ? 'checked' : ''} aria-label="${escapeHtml(`Task: ${chk[2].replace(/[[\]*_`#]/g, '').slice(0, 120)}`)}" class="is-3b6a3a6" /></label>
              <span style="${isChecked ? 'text-decoration:line-through;opacity:0.72;' : ''}">${inline(chk[2])}</span>
            </li>`
          );
        } else {
          items.push(`<li>${inline(itemText)}</li>`);
        }
        i++;
      }
      out.push(`<ul class="is-a4fc140">${items.join('')}</ul>`);
      continue;
    }

    // Ordered Lists
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^\d+\.\s+/, '');
        items.push(`<li>${inline(itemText)}</li>`);
        i++;
      }
      out.push(`<ol class="is-a4fc140">${items.join('')}</ol>`);
      continue;
    }

    // Standard Paragraph
    out.push(`<p>${inline(trimmed)}</p>`);
    i++;
  }

  return `<div class="fks-md">${out.join('\n')}</div>`;
}

export * from './knowledge_md_frontmatter';
export * from './knowledge_dataview';
export * from './knowledge_mentions';
export * from './knowledge_note_templates';
export * from './knowledge_graph_model';
